"""OAuth boundary checks without contacting real providers or PostgreSQL."""
import time
from datetime import datetime, timedelta, timezone
from urllib.parse import parse_qs, urlsplit

import pytest
import httpx
from authlib.jose import JsonWebKey, JsonWebToken
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import select

from app import models as m
from app.api.middleware import protect_cookie_writes
from app.api.routes.social_auth import router
from app.core.config import settings
from app.database.session import get_db
from app.schemas.auth import TERMS_VERSION
from app.services import social_auth as social
from app.services.auth import get_current_auth_session
from starlette.requests import Request


@pytest.fixture
def oauth_client(db_factory, monkeypatch):
    monkeypatch.setattr(settings, "google_oauth_client_id", "google-client")
    monkeypatch.setattr(settings, "google_oauth_client_secret", "google-secret")
    monkeypatch.setattr(settings, "oauth_frontend_url", "http://testserver")
    monkeypatch.setattr(settings, "oauth_callback_base_url", "http://testserver")
    app = FastAPI()
    app.include_router(router)
    app.middleware("http")(protect_cookie_writes)
    def database():
        with db_factory() as db:
            yield db
    app.dependency_overrides[get_db] = database
    with TestClient(app, follow_redirects=False) as client:
        yield client


def begin(client, provider="google", *, terms_version=None):
    params = {"terms_version": terms_version} if terms_version else {}
    response = client.get(f"/api/v1/auth/oauth/{provider}/start", params=params)
    assert response.status_code == 303
    return parse_qs(urlsplit(response.headers["location"]).query)["state"][0]


def test_first_login_creates_profile_cookie_and_repeat_login_reuses_identity(oauth_client, db_factory, monkeypatch):
    calls = []
    def exchange(provider, code, nonce, verifier):
        calls.append((provider, code, nonce, verifier))
        return social.Identity("stable-subject", "learner@example.com", "Learner")
    monkeypatch.setattr(social, "exchange_identity", exchange)
    state = begin(oauth_client)
    response = oauth_client.get(f"/api/v1/auth/oauth/google/callback?state={state}&code=code")
    assert response.headers["location"] == "http://testserver/login?auth_mode=google-signup"
    assert "cloudpath_session=" not in response.headers["set-cookie"]
    assert "cloudpath_google_signup=" in response.headers["set-cookie"]
    with db_factory() as db:
        assert db.scalar(select(m.CloudpathUser)) is None
    response = oauth_client.post(
        "/api/v1/auth/oauth/google/signup",
        json={"accepted_terms": True, "terms_version": TERMS_VERSION},
        headers={"Origin": "http://localhost:5173"},
    )
    assert response.status_code == 201
    cookie = response.headers["set-cookie"]
    assert "cloudpath_session=" in cookie and "HttpOnly" in cookie
    token = oauth_client.cookies.get("cloudpath_session")
    with db_factory() as db:
        user = db.scalar(select(m.CloudpathUser))
        assert not user.is_admin
        learner = db.scalar(select(m.Learner))
        assert learner.user_id == user.id and learner.display_name == "Learner"
        original_id = user.id
        request = Request({"type": "http", "headers": [(b"cookie", f"cloudpath_session={token}".encode())]})
        assert get_current_auth_session(request, None, db).user_id == original_id
    # A callback is single use, even with the original browser cookie still present.
    replay = oauth_client.get(f"/api/v1/auth/oauth/google/callback?state={state}&code=code")
    assert "invalid_state" in replay.headers["location"]
    assert len(calls) == 1
    # Identity wins over a changed email claim.
    monkeypatch.setattr(social, "exchange_identity", lambda *args: social.Identity("stable-subject", None))
    state = begin(oauth_client)
    assert oauth_client.get(f"/api/v1/auth/oauth/google/callback?state={state}&code=new").headers["location"] == "http://testserver/"
    with db_factory() as db:
        assert len(db.scalars(select(m.CloudpathUser)).all()) == 1
        assert db.scalar(select(m.SocialIdentity)).user_id == original_id


@pytest.mark.parametrize("failure", ["wrong_browser", "expired", "wrong_provider", "missing_state"])
def test_rejects_bad_state_before_contacting_provider(oauth_client, db_factory, monkeypatch, failure):
    state = begin(oauth_client)
    def unexpected(*args):
        pytest.fail("Provider must not be called with invalid state")
    monkeypatch.setattr(social, "exchange_identity", unexpected)
    provider = "google"
    if failure == "expired":
        with db_factory() as db:
            db.scalar(select(m.OAuthAttempt)).expires_at = datetime.now(timezone.utc) - timedelta(seconds=1)
            db.commit()
    elif failure == "wrong_browser":
        oauth_client.cookies.clear()
    elif failure == "wrong_provider":
        provider = "facebook"
    else:
        state = ""
    response = oauth_client.get(f"/api/v1/auth/oauth/{provider}/callback?state={state}&code=code")
    assert "invalid_state" in response.headers["location"]
    assert "cloudpath_session=" not in response.headers.get("set-cookie", "")


def test_cancel_and_unconfigured_providers_are_safe(oauth_client, monkeypatch):
    state = begin(oauth_client)
    response = oauth_client.get(f"/api/v1/auth/oauth/google/callback?state={state}&error=access_denied")
    assert "cancelled" in response.headers["location"]
    monkeypatch.setattr(settings, "google_oauth_client_secret", None)
    assert "not_configured" in oauth_client.get("/api/v1/auth/oauth/google/start").headers["location"]
    assert oauth_client.get("/api/v1/auth/oauth/instagram/start").status_code == 404
    payload = oauth_client.get("/api/v1/auth/providers").json()
    assert not next(p for p in payload["providers"] if p["id"] == "google")["enabled"]
    assert "google-secret" not in str(payload)


def test_existing_email_cannot_be_taken_over_and_missing_email_is_rejected(db_factory):
    with db_factory() as db:
        original = m.CloudpathUser(email="existing@example.com", password_hash="existing", is_admin=True)
        db.add(original)
        db.commit()
        with pytest.raises(social.SocialAuthError, match="account_exists"):
            social.resolve_user(db, "google", social.Identity("new-subject", "EXISTING@example.com"))
        with pytest.raises(social.SocialAuthError, match="email_required"):
            social.resolve_user(db, "google", social.Identity("new-subject", None))
        assert db.scalar(select(m.SocialIdentity)) is None


@pytest.fixture
def signing_key():
    return JsonWebKey.generate_key("RSA", 2048, {"kid": "test-key"}, is_private=True)


@pytest.mark.parametrize("claim,value", [
    ("aud", "another-client"), ("iss", "https://attacker.example"),
    ("nonce", "another-browser"), ("exp", 1), ("sub", ""), ("azp", "other-client"),
    ("aud", ["client", "other-client"]),
])
def test_id_token_claims_are_verified(signing_key, monkeypatch, claim, value):
    monkeypatch.setattr(settings, "google_oauth_client_id", "client")
    claims = {"iss": "https://accounts.google.com", "aud": "client", "sub": "subject",
              "iat": int(time.time()), "exp": int(time.time()) + 300, "nonce": "nonce",
              "email": "user@example.com", "email_verified": True}
    claims[claim] = value
    token = JsonWebToken(["RS256"]).encode({"alg": "RS256", "kid": "test-key"}, claims, signing_key)
    with pytest.raises(Exception):
        social.verify_id_token("google", token, {"keys": [signing_key.as_dict()]}, "nonce")


def test_id_token_signature_and_verified_email(signing_key, monkeypatch):
    monkeypatch.setattr(settings, "apple_oauth_client_id", "client")
    claims = {"iss": "https://appleid.apple.com", "aud": "client", "sub": "subject",
              "iat": int(time.time()), "exp": int(time.time()) + 300, "nonce": "nonce",
              "email": "relay@privaterelay.appleid.com", "email_verified": "true"}
    token = JsonWebToken(["RS256"]).encode({"alg": "RS256", "kid": "test-key"}, claims, signing_key)
    identity = social.verify_id_token("apple", token, {"keys": [signing_key.as_dict()]}, "nonce")
    assert identity.email == "relay@privaterelay.appleid.com"
    wrong_key = JsonWebKey.generate_key("RSA", 2048, {"kid": "test-key"}, is_private=True)
    with pytest.raises(Exception):
        social.verify_id_token("apple", token, {"keys": [wrong_key.as_dict()]}, "nonce")
    claims["email_verified"] = False
    token = JsonWebToken(["RS256"]).encode({"alg": "RS256", "kid": "test-key"}, claims, signing_key)
    assert social.verify_id_token("apple", token, {"keys": [signing_key.as_dict()]}, "nonce").email is None


def test_apple_cross_site_post_requires_browser_state(oauth_client, monkeypatch):
    monkeypatch.setattr(settings, "oauth_callback_base_url", "https://testserver")
    for field in ("apple_oauth_client_id", "apple_team_id", "apple_key_id", "apple_private_key"):
        monkeypatch.setattr(settings, field, "configured")
    oauth_client.base_url = "https://testserver"
    state = begin(oauth_client, "apple", terms_version=TERMS_VERSION)
    monkeypatch.setattr(social, "exchange_identity", lambda *args: social.Identity("apple-user", "apple@example.com"))
    response = oauth_client.post("/api/v1/auth/oauth/apple/callback", data={"state": state, "code": "code"},
                                 headers={"Origin": "https://appleid.apple.com"})
    assert response.headers["location"] == "http://testserver/"
    assert "cloudpath_session=" in response.headers["set-cookie"]
    assert "Secure" in response.headers["set-cookie"]
    missing = oauth_client.post("/api/v1/auth/oauth/apple/callback", data={"state": state, "code": "code"},
                                headers={"Origin": "https://appleid.apple.com"})
    assert "invalid_state" in missing.headers["location"]
    # Other cross-origin cookie writes keep their normal protection.
    assert oauth_client.post("/api/v1/auth/logout", headers={"Origin": "https://appleid.apple.com"}).status_code == 403


@pytest.mark.parametrize("provider", ["google", "facebook", "apple"])
def test_code_exchange_checks_provider_responses(provider, signing_key, monkeypatch):
    monkeypatch.setattr(settings, f"{provider}_oauth_client_id", "client")
    if provider == "apple":
        apple_key = JsonWebKey.generate_key("EC", "P-256", is_private=True)
        monkeypatch.setattr(settings, "apple_private_key", apple_key.as_pem(is_private=True).decode())
        monkeypatch.setattr(settings, "apple_key_id", "apple-key")
        monkeypatch.setattr(settings, "apple_team_id", "team")
    else:
        monkeypatch.setattr(settings, f"{provider}_oauth_client_secret", "secret")
    claims = {"iss": "https://accounts.google.com" if provider == "google" else "https://appleid.apple.com",
              "aud": "client", "sub": "subject", "iat": int(time.time()), "exp": int(time.time()) + 300,
              "nonce": "nonce", "email": "person@example.com", "email_verified": True}
    token = JsonWebToken(["RS256"]).encode({"alg": "RS256", "kid": "test-key"}, claims, signing_key).decode()
    seen = []
    def handler(request):
        seen.append(request)
        if request.url.path.endswith("/token") or request.url.path.endswith("/access_token"):
            form = parse_qs(request.content.decode())
            assert form["code"] == ["authorization-code"]
            assert form["redirect_uri"] == [social.callback_url(provider)]
            if provider == "google":
                assert form["code_verifier"] == ["verifier"]
            if provider == "apple":
                secret = JsonWebToken(["ES256"]).decode(form["client_secret"][0], apple_key)
                secret.validate()
                assert secret["iss"] == "team" and secret["sub"] == "client"
            return httpx.Response(200, json={"id_token": token, "access_token": "private-token"})
        if request.url.path.endswith("/debug_token"):
            assert request.headers["Authorization"] == "Bearer client|secret"
            return httpx.Response(200, json={"data": {"is_valid": True, "app_id": "client", "user_id": "subject"}})
        if request.url.path.endswith("/me"):
            assert request.headers["Authorization"] == "Bearer private-token"
            assert request.url.params["appsecret_proof"]
            return httpx.Response(200, json={"id": "subject", "email": "person@example.com"})
        return httpx.Response(200, json={"keys": [signing_key.as_dict()]})
    real_client = httpx.Client
    monkeypatch.setattr(social.httpx, "Client", lambda **kwargs: real_client(transport=httpx.MockTransport(handler), **kwargs))
    identity = social.exchange_identity(provider, "authorization-code", "nonce", "verifier")
    assert identity.subject == "subject" and identity.email == "person@example.com"
    assert len(seen) == (3 if provider == "facebook" else 2)


def test_facebook_rejects_token_for_another_application(monkeypatch):
    monkeypatch.setattr(settings, "facebook_oauth_client_id", "client")
    monkeypatch.setattr(settings, "facebook_oauth_client_secret", "secret")
    def handler(request):
        if request.url.path.endswith("/access_token"):
            return httpx.Response(200, json={"access_token": "token"})
        assert request.url.path.endswith("/debug_token")
        return httpx.Response(200, json={"data": {"is_valid": True, "app_id": "attacker", "user_id": "subject"}})
    real_client = httpx.Client
    monkeypatch.setattr(social.httpx, "Client", lambda **kwargs: real_client(transport=httpx.MockTransport(handler), **kwargs))
    with pytest.raises(social.SocialAuthError):
        social.exchange_identity("facebook", "code", "nonce", "verifier")


def test_initial_migration_defers_social_tables_to_their_revision():
    from importlib import import_module
    from pathlib import Path

    initial = import_module("migrations.versions.0001_initial_schema")
    schema = Path(initial.__file__).with_suffix(".sql").read_text()
    assert "CREATE TABLE learners" in schema
    assert "CREATE TABLE social_identities" not in schema
    assert "CREATE TABLE oauth_attempts" not in schema
    assert "CREATE TABLE path_final_exam_banks" not in schema
