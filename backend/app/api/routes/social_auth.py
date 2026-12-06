"""Browser redirects for social sign-in using the existing Cloudpath session."""
import secrets
from datetime import datetime, timedelta, timezone
from uuid import UUID

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query, Request, Response
from fastapi.responses import RedirectResponse
from sqlalchemy import delete, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app import models as m
from app.api.routes.auth import _sign_in
from app.core.config import settings
from app.database.session import get_db
from app.services import social_auth as social
from app.services.auth import get_current_auth_session
from app.schemas.auth import AuthResponse, GoogleSignupRequest, TERMS_VERSION
from app.services.welcome_email import send_welcome_email

router = APIRouter(prefix="/api/v1/auth", tags=["authentication"])
GOOGLE_SIGNUP_PATH = "/oauth/google/signup"
GOOGLE_SIGNUP_COOKIE = "cloudpath_google_signup"
GOOGLE_SIGNUP_TTL_SECONDS = 600
GOOGLE_DELETE_TTL_SECONDS = 300


def _cookie(provider):
    return f"cloudpath_oauth_{provider}"


def _clear_google_signup_cookie(response: Response) -> None:
    response.delete_cookie(
        GOOGLE_SIGNUP_COOKIE,
        path="/api/v1/auth" + GOOGLE_SIGNUP_PATH,
        httponly=True,
        secure=settings.oauth_callback_base_url.startswith("https://"),
        samesite="lax",
    )


def _request_google_consent(
    db: Session,
    response: RedirectResponse,
    identity: social.Identity,
    email: str,
) -> RedirectResponse:
    now = datetime.now(timezone.utc)
    token = secrets.token_urlsafe(32)
    name = identity.name.strip()[:100] if isinstance(identity.name, str) else None
    db.add(m.GoogleSignup(
        token_hash=social.digest(token),
        subject=identity.subject,
        email=email.strip().lower(),
        display_name=name,
        expires_at=now + timedelta(seconds=GOOGLE_SIGNUP_TTL_SECONDS),
    ))
    db.commit()
    response.headers["location"] = settings.oauth_frontend_url + "/login?auth_mode=google-signup"
    response.set_cookie(
        GOOGLE_SIGNUP_COOKIE,
        token,
        max_age=GOOGLE_SIGNUP_TTL_SECONDS,
        path="/api/v1/auth" + GOOGLE_SIGNUP_PATH,
        httponly=True,
        secure=settings.oauth_callback_base_url.startswith("https://"),
        samesite="lax",
    )
    return response


def _redirect(error=None):
    url = settings.oauth_frontend_url + (
        f"/?auth_error={error}&auth_mode=signup" if error == "terms_required"
        else f"/login?auth_error={error}" if error else "/"
    )
    response = RedirectResponse(url, status_code=303)
    response.headers["Cache-Control"] = "no-store"
    response.headers["Referrer-Policy"] = "no-referrer"
    return response


@router.get("/providers")
def providers():
    return {"providers": [{"id": p, "name": social.LABELS[p], "enabled": social.configured(p)}
                          for p in social.PROVIDERS]}


@router.get("/oauth/{provider}/start")
def start(provider: str, terms_version: str | None = Query(default=None, max_length=32),
          db: Session = Depends(get_db)):
    if provider not in social.PROVIDERS:
        raise HTTPException(404, "Unknown sign-in provider")
    if not social.configured(provider):
        return _redirect("not_configured")
    response = _redirect()
    response.headers["location"] = _begin_oauth(provider, response, db, terms_version=terms_version)
    if provider == "google":
        _clear_google_signup_cookie(response)
    return response


def _begin_oauth(
    provider: str,
    response: Response,
    db: Session,
    *,
    terms_version: str | None = None,
    delete_session_id: UUID | None = None,
) -> str:
    now = datetime.now(timezone.utc)
    state, browser, nonce, verifier = (secrets.token_urlsafe(32) for _ in range(4))
    if delete_session_id:
        browser = "delete." + browser
    db.execute(delete(m.OAuthAttempt).where(m.OAuthAttempt.expires_at <= now))
    if provider == "google":
        db.execute(delete(m.GoogleSignup).where(m.GoogleSignup.expires_at <= now))
    db.add(m.OAuthAttempt(state_hash=social.digest(state), browser_hash=social.digest(browser),
                          provider=provider, nonce=nonce, verifier=verifier,
                          terms_version=terms_version if terms_version == TERMS_VERSION else None,
                          delete_session_id=delete_session_id,
                          expires_at=now + timedelta(minutes=10)))
    db.commit()
    response.headers["Cache-Control"] = "no-store"
    response.headers["Referrer-Policy"] = "no-referrer"
    response.set_cookie(_cookie(provider), browser, max_age=600, httponly=True,
                        secure=settings.oauth_callback_base_url.startswith("https://"),
                        samesite="none" if provider == "apple" else "lax",
                        path=f"/api/v1/auth/oauth/{provider}")
    return social.authorization_url(provider, state, nonce, verifier)


@router.post("/account/google/verify")
def start_google_deletion_verification(
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
):
    session = get_current_auth_session(request, None, db)
    linked = db.scalar(select(m.SocialIdentity.id).where(
        m.SocialIdentity.user_id == session.user_id,
        m.SocialIdentity.provider == "google",
    ).limit(1))
    if linked is None:
        raise HTTPException(403, "This account does not use Google sign-in.")
    if not social.configured("google"):
        raise HTTPException(503, "Google verification is temporarily unavailable.")
    authorization_url = _begin_oauth("google", response, db, delete_session_id=session.id)
    return {"authorization_url": authorization_url}


def _settings_delete_redirect(response: RedirectResponse, status: str) -> RedirectResponse:
    response.headers["location"] = settings.oauth_frontend_url + "/settings?google_delete=" + status
    return response


def _verify_google_deletion(
    request: Request, params, response: RedirectResponse, db: Session, attempt,
) -> RedirectResponse:
    try:
        session = get_current_auth_session(request, None, db)
    except HTTPException:
        return _settings_delete_redirect(response, "expired")
    if session.id != attempt.delete_session_id:
        return _settings_delete_redirect(response, "expired")
    if params.get("error"):
        return _settings_delete_redirect(response, "cancelled")

    code = params.get("code")
    if not social.configured("google") or not isinstance(code, str) or not code or len(code) > 8192:
        return _settings_delete_redirect(response, "failed")
    try:
        identity = social.exchange_identity("google", code, attempt.nonce, attempt.verifier)
    except Exception:
        return _settings_delete_redirect(response, "failed")

    linked = db.scalar(select(m.SocialIdentity.id).where(
        m.SocialIdentity.user_id == session.user_id,
        m.SocialIdentity.provider == "google",
        m.SocialIdentity.subject == identity.subject,
    ))
    if linked is None:
        return _settings_delete_redirect(response, "wrong_account")

    now = datetime.now(timezone.utc)
    verified = db.scalar(update(m.AuthSession).where(
        m.AuthSession.id == session.id,
        m.AuthSession.revoked_at.is_(None),
        m.AuthSession.expires_at > now,
    ).values(
        google_delete_verified_until=now + timedelta(seconds=GOOGLE_DELETE_TTL_SECONDS),
    ).returning(m.AuthSession.id))
    db.commit()
    return _settings_delete_redirect(response, "verified" if verified else "expired")


def complete(provider: str, request: Request, params, db: Session, background_tasks: BackgroundTasks):
    if provider not in social.PROVIDERS:
        raise HTTPException(404, "Unknown sign-in provider")
    response = _redirect("invalid_state")
    response.delete_cookie(_cookie(provider), path=f"/api/v1/auth/oauth/{provider}",
                           secure=settings.oauth_callback_base_url.startswith("https://"),
                           httponly=True, samesite="none" if provider == "apple" else "lax")
    state, browser = params.get("state"), request.cookies.get(_cookie(provider))
    if provider == "google" and browser and browser.startswith("delete."):
        _settings_delete_redirect(response, "expired")
    if not isinstance(state, str) or not state or not browser or len(state) > 256:
        return response
    # Atomic delete prevents concurrent callbacks from replaying a valid transaction.
    attempt = db.execute(delete(m.OAuthAttempt).where(
        m.OAuthAttempt.state_hash == social.digest(state),
        m.OAuthAttempt.browser_hash == social.digest(browser),
        m.OAuthAttempt.provider == provider,
        m.OAuthAttempt.expires_at > datetime.now(timezone.utc),
    ).returning(m.OAuthAttempt.nonce, m.OAuthAttempt.verifier,
                m.OAuthAttempt.terms_version, m.OAuthAttempt.delete_session_id)).first()
    db.commit()
    if attempt is None:
        return response
    if attempt.delete_session_id is not None:
        return _verify_google_deletion(request, params, response, db, attempt)
    error = None
    try:
        if params.get("error"):
            raise social.SocialAuthError("cancelled")
        code = params.get("code")
        if not social.configured(provider) or not isinstance(code, str) or not code or len(code) > 8192:
            raise social.SocialAuthError()
        identity = social.exchange_identity(provider, code, attempt.nonce, attempt.verifier)
        try:
            user, created = social.resolve_or_create_user(db, provider, identity, attempt.terms_version)
        except social.SocialAuthError as exc:
            if provider == "google" and exc.code == "terms_required" and identity.email:
                return _request_google_consent(db, response, identity, identity.email)
            raise
        account = _sign_in(db, user, request, response)
    except social.SocialAuthError as exc:
        db.rollback()
        error = exc.code
    except IntegrityError:
        db.rollback()
        error = "account_exists"
    except Exception:
        # Never expose token responses, provider error details, or client secrets.
        db.rollback()
        error = "provider_failed"
    response.headers["location"] = _redirect(error).headers["location"]
    if not error and created:
        background_tasks.add_task(send_welcome_email, account.user.email, account.user.display_name)
    return response


@router.post(GOOGLE_SIGNUP_PATH, response_model=AuthResponse, status_code=201)
def finish_google_signup(
    payload: GoogleSignupRequest,
    request: Request,
    response: Response,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
):
    if not payload.accepted_terms or payload.terms_version != TERMS_VERSION:
        raise HTTPException(400, "Accept the current Terms and Conditions to create your account.")

    token = request.cookies.get(GOOGLE_SIGNUP_COOKIE)
    pending = None
    if token and len(token) <= 128:
        pending = db.execute(delete(m.GoogleSignup).where(
            m.GoogleSignup.token_hash == social.digest(token),
            m.GoogleSignup.expires_at > datetime.now(timezone.utc),
        ).returning(
            m.GoogleSignup.subject, m.GoogleSignup.email, m.GoogleSignup.display_name,
        )).first()
    if pending is None:
        raise HTTPException(410, "This Google sign-in expired. Start again from the sign-in screen.")

    identity = social.Identity(pending.subject, pending.email, pending.display_name)
    try:
        user, created = social.resolve_or_create_user(db, "google", identity, payload.terms_version)
        account = _sign_in(db, user, request, response)
    except social.SocialAuthError as exc:
        db.rollback()
        if exc.code == "account_exists":
            raise HTTPException(409, "An account already uses this email. Sign in with your original method.") from exc
        raise HTTPException(400, "Could not finish Google sign-in. Start again from the sign-in screen.") from exc
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(409, "An account was created while you were signing up. Try signing in again.") from exc
    _clear_google_signup_cookie(response)
    response.headers["Cache-Control"] = "no-store"
    if created:
        background_tasks.add_task(send_welcome_email, account.user.email, account.user.display_name)
    return account


@router.get("/oauth/{provider}/callback")
def callback(provider: str, request: Request, background_tasks: BackgroundTasks, db: Session = Depends(get_db)):
    if provider == "apple":
        raise HTTPException(405, "Apple requires a form POST callback")
    return complete(provider, request, request.query_params, db, background_tasks)


@router.post("/oauth/apple/callback")
async def apple_callback(request: Request, background_tasks: BackgroundTasks, db: Session = Depends(get_db)):
    params = await request.form(max_fields=10, max_files=0)
    # Keep synchronous database and provider HTTP work off the event loop.
    from starlette.concurrency import run_in_threadpool
    return await run_in_threadpool(complete, "apple", request, params, db, background_tasks)
