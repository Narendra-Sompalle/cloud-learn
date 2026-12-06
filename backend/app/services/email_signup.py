"""Browser-bound email codes for password registration."""

import hashlib
import hmac
import secrets
from datetime import datetime, timedelta, timezone

from fastapi import HTTPException
from sqlalchemy import delete, func, select
from sqlalchemy.dialects.postgresql import insert as postgres_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert
from sqlalchemy.orm import Session

from app import models as m
from app.schemas.auth import EmailSignupResponse, RegisterRequest, TERMS_VERSION
from app.services.auth import hash_password
from app.services.mailer import send_branded_email

COOKIE_NAME = "cloudpath_email_signup"
COOKIE_PATH = "/api/v1/auth/signup"
CODE_TTL_SECONDS = 600
COOKIE_TTL_SECONDS = 1800
RESEND_SECONDS = 60
MAX_ATTEMPTS = 5
_RESEND_WINDOW = timedelta(seconds=COOKIE_TTL_SECONDS - CODE_TTL_SECONDS)


def _digest(value: str) -> str:
    return hashlib.sha256(value.encode()).hexdigest()


def _new_code(token: str, now: datetime) -> tuple[str, dict]:
    code = f"{secrets.randbelow(1_000_000):06d}"
    return code, {
        "code_hash": _digest(f"{token}:{code}"),
        "attempts_remaining": MAX_ATTEMPTS,
        "expires_at": now + timedelta(seconds=CODE_TTL_SECONDS),
        "resend_at": now + timedelta(seconds=RESEND_SECONDS),
    }


def _ensure_address_available(db: Session, email: str) -> None:
    if db.scalar(select(m.CloudpathUser.id).where(func.lower(m.CloudpathUser.email) == email)):
        raise HTTPException(409, "An account with this email already exists.")


def _send_code(email: str, display_name: str, code: str) -> EmailSignupResponse:
    if not send_branded_email(
        email,
        display_name,
        subject="Confirm your Cloud Learning email address",
        body=f"Your verification code is {code}. Enter it in the Cloud Learning signup form "
             "within 10 minutes to finish creating your account.",
        footer="If you didn't request this code, you can ignore this email.",
    ):
        raise HTTPException(503, "We couldn't send the verification email. Check the address and try again shortly.")
    return EmailSignupResponse(
        email=email,
        expires_in_seconds=CODE_TTL_SECONDS,
        resend_after_seconds=RESEND_SECONDS,
    )


def begin_signup(db: Session, payload: RegisterRequest) -> tuple[str, EmailSignupResponse]:
    if not payload.accepted_terms or payload.terms_version != TERMS_VERSION:
        raise HTTPException(400, "You must accept the current Terms and Conditions to create an account.")
    _ensure_address_available(db, payload.email)
    name = payload.display_name.strip()
    if not name:
        raise HTTPException(400, "Enter your full name.")

    now = datetime.now(timezone.utc)
    token = secrets.token_urlsafe(32)
    code, challenge = _new_code(token, now)
    values = {
        **challenge,
        "display_name": name,
        "password_hash": hash_password(payload.password),
        "terms_version": TERMS_VERSION,
        "terms_accepted_at": now,
        "token_hash": _digest(token),
    }
    db.execute(delete(m.EmailSignup).where(m.EmailSignup.expires_at <= now - _RESEND_WINDOW))
    insert = sqlite_insert if db.get_bind().dialect.name == "sqlite" else postgres_insert
    saved = db.scalar(insert(m.EmailSignup).values(email=payload.email, **values).on_conflict_do_update(
        index_elements=[m.EmailSignup.email],
        set_=values,
        where=m.EmailSignup.resend_at <= now,
    ).returning(m.EmailSignup.email))
    if saved is None:
        raise HTTPException(429, "Please wait a minute before requesting another code for this address.")
    db.commit()
    return token, _send_code(payload.email, name, code)


def _pending_signup(db: Session, email: str, token: str, oldest_expiry: datetime) -> m.EmailSignup:
    pending = db.scalar(select(m.EmailSignup).where(
        m.EmailSignup.email == email,
        m.EmailSignup.token_hash == _digest(token),
        m.EmailSignup.expires_at > oldest_expiry,
    ).with_for_update()) if len(token) == 43 else None
    if pending is None or pending.terms_version != TERMS_VERSION:
        raise HTTPException(410, "This signup has expired. Enter your details again to get a new code.")
    return pending


def resend_code(db: Session, email: str, token: str) -> EmailSignupResponse:
    now = datetime.now(timezone.utc)
    pending = _pending_signup(db, email, token, now - _RESEND_WINDOW)
    _ensure_address_available(db, email)
    retry_at = pending.resend_at
    if retry_at.tzinfo is None:
        retry_at = retry_at.replace(tzinfo=timezone.utc)
    if retry_at > now:
        raise HTTPException(429, "Please wait a minute before requesting another code.")
    code, challenge = _new_code(token, now)
    for field, value in challenge.items():
        setattr(pending, field, value)
    name = pending.display_name
    db.commit()
    return _send_code(email, name, code)


def verify_code(db: Session, email: str, token: str, code: str) -> m.EmailSignup:
    now = datetime.now(timezone.utc)
    pending = _pending_signup(db, email, token, now - _RESEND_WINDOW)
    expires_at = pending.expires_at
    if expires_at.tzinfo is None:
        expires_at = expires_at.replace(tzinfo=timezone.utc)
    if expires_at <= now:
        raise HTTPException(410, "This code has expired. Request a new code to continue.")
    if pending.attempts_remaining <= 0:
        raise HTTPException(429, "Too many incorrect attempts. Request a new code to continue.")
    if not hmac.compare_digest(pending.code_hash, _digest(f"{token}:{code}")):
        pending.attempts_remaining -= 1
        db.commit()
        if not pending.attempts_remaining:
            raise HTTPException(429, "Too many incorrect attempts. Request a new code to continue.")
        raise HTTPException(400, "That code didn't match. Check the email and try again.")
    _ensure_address_available(db, email)
    return pending
