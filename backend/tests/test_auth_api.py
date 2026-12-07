import json
import re
from datetime import datetime, timedelta, timezone
from unittest.mock import patch
from uuid import uuid4

import httpx
import pytest
from fastapi import BackgroundTasks, HTTPException
from fastapi import Response
from fastapi.responses import JSONResponse
from pydantic import SecretStr
from starlette.requests import Request
from sqlalchemy import select

from app import models as m
from app.api.dependencies import require_owned_learner_request
from app.api.routes.auth import login, logout, me, register, verify_signup
from app.core.config import settings
from app.schemas.auth import CredentialsRequest, EmailSignupResponse, RegisterRequest, TERMS_VERSION, VerifyEmailSignupRequest
from app.services.auth import get_current_auth_session, verify_password
from app.api.middleware import protect_cookie_writes
import asyncio


def _request(path="/", method="POST", headers=()):
    return Request({
        "type": "http", "method": method, "path": path, "query_string": b"",
        "headers": list(headers), "path_params": {},
    })


def register_verified(db, email, password, display_name, response=None):
    def capture_code(address, name, code):
        captured.append(code)
        return EmailSignupResponse(email=address, expires_in_seconds=600, resend_after_seconds=60)

    captured = []
    begin_response = Response()
    form = RegisterRequest(email=email, password=password, display_name=display_name,
                           accepted_terms=True, terms_version=TERMS_VERSION)
    with patch("app.services.email_signup._send_code", side_effect=capture_code):
        pending = register(form, _request("/api/v1/auth/signup"), begin_response, db)
    assert db.scalar(select(m.CloudpathUser.id).where(m.CloudpathUser.email == form.email)) is None
    assert "cloudpath_session=" not in begin_response.headers["set-cookie"]
    cookie = begin_response.headers["set-cookie"].split(";", 1)[0].encode()
    return verify_signup(
        VerifyEmailSignupRequest(email=pending.email, code=captured[0]),
        _request("/api/v1/auth/signup/verify", headers=[(b"cookie", cookie)]),
        response if response is not None else Response(),
        BackgroundTasks(),
        db,
    )


def test_register_login_me_and_logout_create_owned_persistent_learner(db_factory):
    with db_factory() as db:
        signup_response = Response()
        created = register_verified(db, "  Learner@Example.com ", "correct horse battery", "Sam Learner", signup_response)
        assert created.user.email == "learner@example.com"
        assert created.user.display_name == "Sam Learner"
        cookie = signup_response.headers["set-cookie"]
        assert "cloudpath_session=" in cookie
        assert "httponly" in cookie.lower()
        assert "access_token" not in created.model_dump()
        signup_token = cookie.split(";", 1)[0].split("=", 1)[1]

        user = db.get(m.CloudpathUser, created.user.id)
        assert user.password_hash != "correct horse battery"
        assert verify_password("correct horse battery", user.password_hash)
        learner = db.get(m.Learner, created.user.learner_id)
        assert learner.user_id == user.id

        session = db.scalar(select(m.AuthSession).where(m.AuthSession.user_id == user.id))
        assert session.token_hash != signup_token
        assert len(session.token_hash) == 64

        login_response = Response()
        logged_in = login(CredentialsRequest(
            email="LEARNER@example.com", password="correct horse battery",
        ), _request("/api/v1/auth/login"), login_response, db)
        assert logged_in.user.id == created.user.id
        session_token = login_response.headers["set-cookie"].split(";", 1)[0].split("=", 1)[1]
        current_session = get_current_auth_session(
            _request(headers=[(b"cookie", f"cloudpath_session={session_token}".encode())]),
            None, db,
        )
        assert me(current_session.user, db).learner_id == learner.id
        assert logout(_request(), Response(), current_session, db).logged_out
        with pytest.raises(HTTPException) as invalidated:
            get_current_auth_session(
                _request(headers=[(b"cookie", f"cloudpath_session={session_token}".encode())]),
                None, db,
            )
        assert invalidated.value.status_code == 401


def test_register_rejects_duplicate_email_and_login_is_generic(db_factory):
    with db_factory() as db:
        register_verified(db, "same@example.com", "first password", "Same")
        with pytest.raises(HTTPException) as duplicate:
            register(RegisterRequest(email="SAME@example.com", password="another password", display_name="Same",
                                     accepted_terms=True, terms_version=TERMS_VERSION),
                     _request(), Response(), db)
        assert duplicate.value.status_code == 409
        with pytest.raises(HTTPException) as wrong_password:
            login(CredentialsRequest(email="same@example.com", password="incorrect password"),
                  _request(), Response(), db)
        assert wrong_password.value.status_code == 401
        with pytest.raises(HTTPException) as unknown_email:
            login(CredentialsRequest(email="unknown@example.com", password="incorrect password"),
                  _request(), Response(), db)
        assert unknown_email.value.status_code == 401
        assert wrong_password.value.detail == unknown_email.value.detail


@pytest.mark.parametrize("provider_status", [201, 429])
def test_brevo_delivers_signup_code_before_account_creation(db_factory, monkeypatch, provider_status):
    monkeypatch.setattr(settings, "brevo_api_key", SecretStr("test-api-key"))
    monkeypatch.setattr(settings, "brevo_from_email", "sender@example.com")
    form = RegisterRequest(email="learner@example.com", password="long test password",
                           display_name="Test Learner", accepted_terms=True, terms_version=TERMS_VERSION)
    codes = []

    def handle_email(request):
        assert request.method == "POST"
        assert str(request.url) == "https://api.brevo.com/v3/smtp/email"
        assert request.headers["api-key"] == "test-api-key"
        payload = json.loads(request.content)
        assert payload["sender"] == {"name": "Cloud Learning", "email": "sender@example.com"}
        assert payload["to"] == [{"email": form.email}]
        assert payload["subject"] == "Confirm your Cloud Learning email address"
        code = re.search(r"Your verification code is (\d{6})", payload["htmlContent"])
        assert code is not None
        codes.append(code.group(1))
        return httpx.Response(provider_status)

    with httpx.Client(transport=httpx.MockTransport(handle_email)) as client, db_factory() as db:
        monkeypatch.setattr(httpx, "post", client.post)
        response = Response()
        if provider_status == 429:
            with pytest.raises(HTTPException) as error:
                register(form, _request(), response, db)
            assert error.value.status_code == 503
        else:
            register(form, _request(), response, db)
        assert len(codes) == 1
        assert db.scalar(select(m.CloudpathUser.id).where(m.CloudpathUser.email == form.email)) is None

        if provider_status == 201:
            cookie = response.headers["set-cookie"].split(";", 1)[0].encode()
            account = verify_signup(
                VerifyEmailSignupRequest(email=form.email, code=codes[0]),
                _request("/api/v1/auth/signup/verify", headers=[(b"cookie", cookie)]),
                Response(), BackgroundTasks(), db,
            )
            assert account.user.email == form.email
        else:
            assert "set-cookie" not in response.headers


def test_expired_cookie_session_is_rejected(db_factory):
    with db_factory() as db:
        response = Response()
        result = register_verified(db, "expired@example.com", "long enough password", "Expired", response)
        session = db.scalar(select(m.AuthSession).where(m.AuthSession.user_id == result.user.id))
        session.expires_at = datetime.now(timezone.utc) - timedelta(seconds=1)
        db.flush()
        token = response.headers["set-cookie"].split(";", 1)[0].split("=", 1)[1]
        with pytest.raises(HTTPException) as error:
            get_current_auth_session(
                _request(headers=[(b"cookie", f"cloudpath_session={token}".encode())]), None, db
            )
        assert error.value.status_code == 401


def test_learner_uuid_does_not_authorize_another_user(db_factory):
    with db_factory() as db:
        first = register_verified(db, "first@example.com", "first password", "First")
        second = register_verified(db, "second@example.com", "second password", "Second")
        first_user = db.get(m.CloudpathUser, first.user.id)
        request = Request({
            "type": "http",
            "method": "GET",
            "path": f"/api/v1/learners/{first.user.learner_id}",
            "query_string": b"",
            "headers": [],
            "path_params": {"learner_id": str(first.user.learner_id)},
        })
        assert require_owned_learner_request(request, db, first_user) is None
        second_user = db.get(m.CloudpathUser, second.user.id)
        with pytest.raises(HTTPException) as error:
            require_owned_learner_request(request, db, second_user)
        assert error.value.status_code == 404


def test_cookie_writes_require_an_allowed_origin():
    async def call_next(_request):
        return JSONResponse({"ok": True})

    blocked = asyncio.run(protect_cookie_writes(
        _request("/api/v1/learners/example/progress", "PUT", [
            (b"cookie", b"cloudpath_session=secret"),
            (b"origin", b"https://attacker.example"),
        ]), call_next,
    ))
    assert blocked.status_code == 403

    allowed = asyncio.run(protect_cookie_writes(
        _request("/api/v1/learners/example/progress", "PUT", [
            (b"cookie", b"cloudpath_session=secret"),
            (b"origin", b"http://localhost:5173"),
        ]), call_next,
    ))
    assert allowed.status_code == 200


