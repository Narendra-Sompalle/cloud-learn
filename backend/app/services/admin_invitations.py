"""Issue a short-lived email link for an administrator's initial password."""

import hashlib
import secrets
from datetime import datetime, timedelta, timezone

from app import models as m
from app.core.config import settings
from app.services.mailer import send_branded_email


def invitation_token_hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def issue_invitation(user: m.CloudpathUser) -> str:
    token = secrets.token_urlsafe(32)
    user.admin_invite_token_hash = invitation_token_hash(token)
    user.admin_invite_expires_at = datetime.now(timezone.utc) + timedelta(hours=24)
    return token


def clear_invitation(user: m.CloudpathUser) -> None:
    user.admin_invite_token_hash = None
    user.admin_invite_expires_at = None


def send_admin_invitation(email: str, display_name: str | None, token: str) -> bool:
    return send_branded_email(
        email,
        display_name,
        subject="You’re invited to administer Cloud Learning",
        body="An administrator invited you to the Cloud Learning admin portal. Use this one-time "
             "link within 24 hours to set your password and sign in.",
        action_label="Set up admin access",
        action_url=f"{settings.oauth_frontend_url}/admin/invite#token={token}",
        footer="If you weren’t expecting this invitation, you can ignore this email.",
    )
