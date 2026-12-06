"""Account registration and bearer-token authentication endpoints."""

from datetime import datetime, timezone

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request, Response
from slowapi import Limiter
from slowapi.util import get_remote_address
from sqlalchemy import func, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app import models as m
from app.database.session import get_db
from app.schemas.auth import (
    AcceptAdministratorInvitationRequest,
    ActivateAdministratorRequest,
    AuthenticatedUser,
    AuthResponse,
    ChangePasswordRequest,
    CredentialsRequest,
    DeleteAccountRequest,
    DeleteGoogleAccountRequest,
    EmailRequest,
    EmailSignupResponse,
    LogoutResponse,
    RegisterRequest,
    VerifyEmailSignupRequest,
)
from app.services import email_signup
from app.services.admin_invitations import clear_invitation, invitation_token_hash
from app.services.auth import (
    DUMMY_PASSWORD_HASH,
    get_current_auth_session,
    get_current_user,
    hash_password,
    issue_session,
    verify_password,
)
from app.services.welcome_email import send_welcome_email

router = APIRouter()
SESSION_COOKIE = "cloudpath_session"
signup_mail_limiter = Limiter(key_func=get_remote_address)
limit_signup_mail = signup_mail_limiter.shared_limit("30/minute;150/hour", scope="email-signup")


def _secure_cookie(request: Request) -> bool:
    host = (request.url.hostname or "").lower()
    return request.url.scheme == "https" or host not in {"localhost", "127.0.0.1", "::1"}


def _set_session_cookie(response: Response, request: Request, token: str, expires_at):
    response.set_cookie(
        key=SESSION_COOKIE,
        value=token,
        httponly=True,
        secure=_secure_cookie(request),
        samesite="lax",
        path="/api/v1",
        expires=expires_at,
    )


def _clear_session_cookie(response: Response, request: Request):
    response.delete_cookie(
        key=SESSION_COOKIE, httponly=True, secure=_secure_cookie(request),
        samesite="lax", path="/api/v1",
    )


def _user_response(
    db: Session, user: m.CloudpathUser, expires_at: datetime | None = None
) -> AuthenticatedUser:
    learner = db.scalar(select(m.Learner).where(m.Learner.user_id == user.id))
    if learner is None:
        raise HTTPException(500, "User learner profile is unavailable")
    from app.services.coins import ensure_wallet
    ensure_wallet(db, learner.id)
    provider = db.scalar(select(m.SocialIdentity.provider).where(
        m.SocialIdentity.user_id == user.id,
    ).order_by(m.SocialIdentity.provider).limit(1))
    db.commit()
    return AuthenticatedUser(
        id=user.id,
        email=user.email,
        learner_id=learner.id,
        display_name=learner.display_name,
        is_admin=user.is_admin,
        sign_in_provider=provider,
        expires_at=expires_at,
    )


def _set_signup_cookie(response: Response, request: Request, token: str) -> None:
    response.headers["Cache-Control"] = "no-store"
    response.set_cookie(
        email_signup.COOKIE_NAME, token, max_age=email_signup.COOKIE_TTL_SECONDS,
        httponly=True, secure=_secure_cookie(request), samesite="lax",
        path=email_signup.COOKIE_PATH,
    )


@router.post("/api/v1/auth/register", tags=["authentication"],
             status_code=202, response_model=EmailSignupResponse, include_in_schema=False)
@router.post("/api/v1/auth/signup", tags=["authentication"],
             status_code=202, response_model=EmailSignupResponse)
@limit_signup_mail
def register(
    payload: RegisterRequest,
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
):
    token, result = email_signup.begin_signup(db, payload)
    _set_signup_cookie(response, request, token)
    return result


@router.post("/api/v1/auth/signup/resend", tags=["authentication"], response_model=EmailSignupResponse)
@limit_signup_mail
def resend_signup_code(
    payload: EmailRequest, request: Request, response: Response, db: Session = Depends(get_db),
):
    token = request.cookies.get(email_signup.COOKIE_NAME, "")
    result = email_signup.resend_code(db, payload.email, token)
    _set_signup_cookie(response, request, token)
    return result


@router.post("/api/v1/auth/signup/verify", tags=["authentication"], status_code=201, response_model=AuthResponse)
def verify_signup(
    payload: VerifyEmailSignupRequest,
    request: Request,
    response: Response,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
):
    pending = email_signup.verify_code(
        db, payload.email, request.cookies.get(email_signup.COOKIE_NAME, ""), payload.code,
    )
    user = m.CloudpathUser(
        email=pending.email,
        password_hash=pending.password_hash,
        terms_version=pending.terms_version,
        terms_accepted_at=pending.terms_accepted_at,
    )
    try:
        db.add(user)
        db.flush()
        db.add(m.Learner(user_id=user.id, display_name=pending.display_name))
        db.delete(pending)
        account = _sign_in(db, user, request, response)
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(409, "An account with this email already exists") from exc
    response.headers["Cache-Control"] = "no-store"
    response.delete_cookie(
        email_signup.COOKIE_NAME, path=email_signup.COOKIE_PATH, secure=_secure_cookie(request),
        httponly=True, samesite="lax",
    )
    background_tasks.add_task(send_welcome_email, account.user.email, account.user.display_name)
    return account


def _verify_credentials(db: Session, payload: CredentialsRequest) -> m.CloudpathUser:
    user = db.scalar(select(m.CloudpathUser).where(
        func.lower(m.CloudpathUser.email) == payload.email,
    ).with_for_update())
    password_hash = user.password_hash if user is not None else DUMMY_PASSWORD_HASH
    password_matches = verify_password(payload.password, password_hash)
    if user is None or not password_matches:
        raise HTTPException(401, "Invalid email or password")
    return user


def _sign_in(db: Session, user: m.CloudpathUser, request: Request, response: Response) -> AuthResponse:
    token, expires_at, _session = issue_session(db, user)
    account = _user_response(db, user, expires_at)
    _set_session_cookie(response, request, token, expires_at)
    return AuthResponse(expires_at=expires_at, user=account)


@router.post("/api/v1/auth/login", tags=["authentication"], response_model=AuthResponse)
def login(payload: CredentialsRequest, request: Request, response: Response,
          db: Session = Depends(get_db)):
    user = _verify_credentials(db, payload)
    if user.admin_password_pending:
        raise HTTPException(403, {
            "code": "admin_password_change_required",
            "message": "Set a new password to finish setting up your administrator account.",
        })
    return _sign_in(db, user, request, response)


@router.post("/api/v1/auth/admin/activate", tags=["authentication"], response_model=AuthResponse)
def activate_administrator(
    payload: ActivateAdministratorRequest,
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
):
    user = _verify_credentials(db, payload)
    if not user.is_admin or not user.admin_password_pending:
        raise HTTPException(409, "This account does not require setup. Sign in with your current password.")
    if payload.new_password == payload.password:
        raise HTTPException(400, "Choose a password different from your temporary password.")

    _set_initial_admin_password(user, payload.new_password)
    return _sign_in(db, user, request, response)


def _set_initial_admin_password(user: m.CloudpathUser, new_password: str) -> None:
    user.password_hash = hash_password(new_password)
    user.admin_password_pending = False
    clear_invitation(user)


@router.post("/api/v1/auth/admin/invitation", tags=["authentication"], response_model=AuthResponse)
def accept_admin_invitation(
    payload: AcceptAdministratorInvitationRequest,
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
):
    user = db.scalar(select(m.CloudpathUser).where(
        m.CloudpathUser.admin_invite_token_hash == invitation_token_hash(payload.token),
        m.CloudpathUser.admin_invite_expires_at > datetime.now(timezone.utc),
        m.CloudpathUser.is_admin.is_(True),
        m.CloudpathUser.admin_password_pending.is_(True),
    ).with_for_update())
    if user is None:
        raise HTTPException(410, "This invitation has expired or was already used. Ask an administrator for a new one.")
    if verify_password(payload.new_password, user.password_hash):
        raise HTTPException(400, "Choose a password different from the temporary password.")
    _set_initial_admin_password(user, payload.new_password)
    response.headers["Cache-Control"] = "no-store"
    return _sign_in(db, user, request, response)


@router.get("/api/v1/auth/me", tags=["authentication"], response_model=AuthenticatedUser)
def me(
    user: m.CloudpathUser = Depends(get_current_user),
    db: Session = Depends(get_db),
    session: m.AuthSession = Depends(get_current_auth_session),
):
    # The instance check keeps direct service-level invocation compatible.
    expires_at = session.expires_at if isinstance(session, m.AuthSession) else None
    return _user_response(db, user, expires_at)


@router.post("/api/v1/auth/logout", tags=["authentication"], response_model=LogoutResponse)
def logout(request: Request, response: Response,
           session: m.AuthSession = Depends(get_current_auth_session),
           db: Session = Depends(get_db)):
    session.revoked_at = datetime.now(timezone.utc)
    db.commit()
    _clear_session_cookie(response, request)
    return LogoutResponse(logged_out=True)


@router.post("/api/v1/auth/password", tags=["authentication"], response_model=dict[str, int])
def change_password(
    payload: ChangePasswordRequest,
    user: m.CloudpathUser = Depends(get_current_user),
    session: m.AuthSession = Depends(get_current_auth_session),
    db: Session = Depends(get_db),
):
    if not verify_password(payload.current_password, user.password_hash):
        raise HTTPException(400, "The current password is incorrect.")
    if verify_password(payload.new_password, user.password_hash):
        raise HTTPException(400, "Choose a password different from your current password.")
    user.password_hash = hash_password(payload.new_password)
    revoked = db.execute(update(m.AuthSession).where(
        m.AuthSession.user_id == user.id,
        m.AuthSession.id != session.id,
        m.AuthSession.revoked_at.is_(None),
    ).values(revoked_at=datetime.now(timezone.utc)))
    db.commit()
    return {"revoked_sessions": revoked.rowcount or 0}


@router.post("/api/v1/auth/sessions/revoke-others", tags=["authentication"], response_model=dict[str, int])
def revoke_other_sessions(
    user: m.CloudpathUser = Depends(get_current_user),
    session: m.AuthSession = Depends(get_current_auth_session),
    db: Session = Depends(get_db),
):
    revoked = db.execute(update(m.AuthSession).where(
        m.AuthSession.user_id == user.id,
        m.AuthSession.id != session.id,
        m.AuthSession.revoked_at.is_(None),
    ).values(revoked_at=datetime.now(timezone.utc)))
    db.commit()
    return {"revoked_sessions": revoked.rowcount or 0}


def _lock_account_for_deletion(db: Session, user: m.CloudpathUser) -> m.CloudpathUser:
    user_id = user.id
    candidates = m.CloudpathUser.id == user_id
    if user.is_admin:
        candidates |= m.CloudpathUser.is_admin.is_(True) & m.CloudpathUser.admin_password_pending.is_(False)
    # Use the same lock order as administrator removal so a concurrent change
    # cannot leave the portal without an administrator who can sign in.
    accounts = {account.id: account for account in db.scalars(
        select(m.CloudpathUser).where(candidates).order_by(m.CloudpathUser.id)
        .with_for_update().execution_options(populate_existing=True)
    )}
    user = accounts.get(user_id)
    if user is None:
        raise HTTPException(401, "Authentication required")
    if user.is_admin and len(accounts) == 1:
        raise HTTPException(409, "The last active administrator cannot delete their account.")
    return user


def _delete_account(db: Session, user: m.CloudpathUser, request: Request, response: Response) -> Response:
    learner = db.scalar(select(m.Learner).where(m.Learner.user_id == user.id))
    # Delete the user first so its before-delete voucher audit can still resolve
    # the learner. The learner's FK to users is SET NULL, then its owned records
    # are removed by the learner's cascading relationships and database FKs.
    db.delete(user)
    db.flush()
    if learner is not None:
        db.delete(learner)
    db.commit()
    _clear_session_cookie(response, request)
    response.status_code = 204
    return response


@router.delete("/api/v1/auth/account", tags=["authentication"], status_code=204)
def delete_account(
    payload: DeleteAccountRequest,
    request: Request,
    response: Response,
    user: m.CloudpathUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Permanently remove a password account and its learner-owned data."""
    user = _lock_account_for_deletion(db, user)
    if not verify_password(payload.password, user.password_hash):
        raise HTTPException(400, "The password you entered is incorrect.")
    return _delete_account(db, user, request, response)


@router.delete("/api/v1/auth/account/google", tags=["authentication"], status_code=204)
def delete_google_account(
    payload: DeleteGoogleAccountRequest,
    request: Request,
    response: Response,
    session: m.AuthSession = Depends(get_current_auth_session),
    db: Session = Depends(get_db),
):
    """Delete an account after Google verification on the current session."""
    user = _lock_account_for_deletion(db, session.user)
    now = datetime.now(timezone.utc)
    verified = db.scalar(update(m.AuthSession).where(
        m.AuthSession.id == session.id,
        m.AuthSession.user_id == user.id,
        m.AuthSession.revoked_at.is_(None),
        m.AuthSession.expires_at > now,
        m.AuthSession.google_delete_verified_until > now,
    ).values(google_delete_verified_until=None).returning(m.AuthSession.id))
    if verified is None:
        raise HTTPException(403, {
            "code": "google_deletion_verification_required",
            "message": "Verify your Google account again before deleting your account.",
        })
    return _delete_account(db, user, request, response)
