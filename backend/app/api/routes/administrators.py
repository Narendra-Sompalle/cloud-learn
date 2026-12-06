"""Manage access to the web administration portal."""

from datetime import datetime, timezone
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Response
from sqlalchemy import func, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app import models as m
from app.database.session import get_db
from app.schemas.auth import AdministratorAccount, AdministratorInvitationResult, CreateAdministratorRequest
from app.services.admin_invitations import clear_invitation, issue_invitation, send_admin_invitation
from app.services.auth import hash_password, require_admin

router = APIRouter(prefix="/api/v1/admin/administrators", tags=["administrators"])


def _administrator_account(user: m.CloudpathUser, display_name: str | None) -> AdministratorAccount:
    return AdministratorAccount(
        id=user.id,
        email=user.email,
        display_name=display_name,
        admin_password_pending=user.admin_password_pending,
    )


def _lock_accounts(db: Session, actor_id: UUID, target_id: UUID | None) -> m.CloudpathUser | None:
    # Lock in ID order so simultaneous removals cannot leave both admins demoted.
    ids = {actor_id} if target_id is None else {actor_id, target_id}
    users = {user.id: user for user in db.scalars(
        select(m.CloudpathUser)
        .where(m.CloudpathUser.id.in_(ids))
        .order_by(m.CloudpathUser.id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )}
    actor = users.get(actor_id)
    if actor is None or not actor.is_admin or actor.admin_password_pending:
        raise HTTPException(403, "Administrator access required")
    return users.get(target_id) if target_id is not None else None


@router.get("", response_model=list[AdministratorAccount])
def list_administrators(
    _actor: m.CloudpathUser = Depends(require_admin),
    db: Session = Depends(get_db),
):
    rows = db.execute(
        select(m.CloudpathUser, m.Learner.display_name)
        .outerjoin(m.Learner, m.Learner.user_id == m.CloudpathUser.id)
        .where(m.CloudpathUser.is_admin.is_(True))
        .order_by(func.lower(m.CloudpathUser.email))
    )
    return [_administrator_account(user, name) for user, name in rows]


@router.post("", status_code=201, response_model=AdministratorInvitationResult)
def create_administrator(
    payload: CreateAdministratorRequest,
    actor: m.CloudpathUser = Depends(require_admin),
    db: Session = Depends(get_db),
):
    existing_id = db.scalar(select(m.CloudpathUser.id).where(
        func.lower(m.CloudpathUser.email) == payload.email,
    ))
    user = _lock_accounts(db, actor.id, existing_id)
    if user is not None and (user.is_admin or not user.admin_password_pending):
        raise HTTPException(409, "An account already uses this email address.")

    display_name = (payload.display_name or "").strip() or payload.email.split("@", 1)[0][:100]
    try:
        # An unused invitation that was removed may be reissued with a new password.
        if user is None:
            user = m.CloudpathUser(email=payload.email)
            db.add(user)
        user.password_hash = hash_password(payload.password)
        user.is_admin = True
        user.admin_password_pending = True
        db.flush()
        learner = db.scalar(select(m.Learner).where(m.Learner.user_id == user.id))
        if learner is None:
            db.add(m.Learner(user_id=user.id, display_name=display_name))
        else:
            learner.display_name = display_name
        account = _administrator_account(user, display_name)
        token = issue_invitation(user)
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(409, "An account already uses this email address.") from exc
    return AdministratorInvitationResult(
        **account.model_dump(),
        invitation_sent=send_admin_invitation(account.email, account.display_name, token),
    )


@router.post("/{administrator_id}/invitation", response_model=AdministratorInvitationResult)
def resend_administrator_invitation(
    administrator_id: UUID,
    actor: m.CloudpathUser = Depends(require_admin),
    db: Session = Depends(get_db),
):
    user = _lock_accounts(db, actor.id, administrator_id)
    if user is None or not user.is_admin:
        raise HTTPException(404, "Administrator not found.")
    if not user.admin_password_pending:
        raise HTTPException(409, "This administrator has already set a password.")

    name = db.scalar(select(m.Learner.display_name).where(m.Learner.user_id == user.id))
    account = _administrator_account(user, name)
    token = issue_invitation(user)
    db.commit()
    return AdministratorInvitationResult(
        **account.model_dump(),
        invitation_sent=send_admin_invitation(account.email, account.display_name, token),
    )


@router.delete("/{administrator_id}", status_code=204)
def remove_administrator(
    administrator_id: UUID,
    actor: m.CloudpathUser = Depends(require_admin),
    db: Session = Depends(get_db),
):
    if administrator_id == actor.id:
        raise HTTPException(409, "You cannot remove your own administrator access.")
    user = _lock_accounts(db, actor.id, administrator_id)
    if user is None or not user.is_admin:
        raise HTTPException(404, "Administrator not found.")

    user.is_admin = False
    clear_invitation(user)
    if user.admin_password_pending:
        # Invalidate the unused credential and keep the account eligible for reissue.
        user.password_hash = "!"
    db.execute(update(m.AuthSession).where(
        m.AuthSession.user_id == user.id,
        m.AuthSession.revoked_at.is_(None),
    ).values(revoked_at=datetime.now(timezone.utc)))
    db.commit()
    return Response(status_code=204)
