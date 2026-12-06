"""Server side OAuth code exchange and provider identity verification.

Provider tokens are only used during login and are never stored or sent to the UI.
"""
import base64
import hashlib
import hmac
import re
import secrets
import time
from dataclasses import dataclass
from datetime import datetime, timezone
from urllib.parse import urlencode

import httpx
from authlib.jose import JsonWebToken
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app import models as m
from app.core.config import settings
from app.schemas.auth import TERMS_VERSION
from app.services.auth import hash_password

PROVIDERS = ("google", "facebook", "apple")
LABELS = {"google": "Google", "facebook": "Facebook", "apple": "Apple"}


class SocialAuthError(Exception):
    def __init__(self, code="provider_failed"):
        self.code = code


@dataclass(frozen=True)
class Identity:
    subject: str
    email: str | None
    name: str | None = None


def digest(value: str) -> str:
    return hashlib.sha256(value.encode()).hexdigest()


def configured(provider: str) -> bool:
    if provider == "apple":
        return bool(settings.apple_oauth_client_id and settings.apple_team_id
                    and settings.apple_key_id and settings.apple_private_key
                    and settings.oauth_callback_base_url.startswith("https://"))
    if provider in {"google", "facebook"}:
        return bool(getattr(settings, f"{provider}_oauth_client_id")
                    and getattr(settings, f"{provider}_oauth_client_secret"))
    return False


def callback_url(provider: str) -> str:
    return f"{settings.oauth_callback_base_url}/api/v1/auth/oauth/{provider}/callback"


def authorization_url(provider: str, state: str, nonce: str, verifier: str) -> str:
    params = {"client_id": getattr(settings, f"{provider}_oauth_client_id"),
              "redirect_uri": callback_url(provider), "response_type": "code", "state": state}
    if provider == "google":
        url = "https://accounts.google.com/o/oauth2/v2/auth"
        params.update(scope="openid email profile", nonce=nonce, prompt="select_account",
                      code_challenge=base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).rstrip(b"=").decode(),
                      code_challenge_method="S256")
    elif provider == "facebook":
        url = f"https://www.facebook.com/{settings.facebook_graph_version}/dialog/oauth"
        params.update(scope="email,public_profile")
    else:
        url = "https://appleid.apple.com/auth/authorize"
        params.update(scope="name email", nonce=nonce, response_mode="form_post")
    return url + "?" + urlencode(params)


def _json(response: httpx.Response) -> dict:
    response.raise_for_status()
    data = response.json()
    if not isinstance(data, dict) or data.get("error"):
        raise SocialAuthError()
    return data


def verify_id_token(provider: str, token: str, jwks: dict, nonce: str) -> Identity:
    issuer = ["https://accounts.google.com", "accounts.google.com"] if provider == "google" else ["https://appleid.apple.com"]
    claims = JsonWebToken(["RS256"]).decode(token, jwks, claims_options={
        "iss": {"essential": True, "values": issuer},
        "aud": {"essential": True, "value": getattr(settings, f"{provider}_oauth_client_id")},
        "exp": {"essential": True}, "iat": {"essential": True},
        "sub": {"essential": True}, "nonce": {"essential": True, "value": nonce},
    })
    claims.validate(leeway=30)
    client_id = getattr(settings, f"{provider}_oauth_client_id")
    audiences = claims.get("aud")
    if (claims.get("azp", client_id) != client_id
            or (isinstance(audiences, list) and len(audiences) > 1 and claims.get("azp") != client_id)):
        raise SocialAuthError()
    subject = claims.get("sub")
    if not isinstance(subject, str) or not subject or len(subject) > 255:
        raise SocialAuthError()
    email = claims.get("email") if claims.get("email_verified") in (True, "true") else None
    return Identity(subject, email, claims.get("name"))


def exchange_identity(provider: str, code: str, nonce: str, verifier: str) -> Identity:
    client_id = getattr(settings, f"{provider}_oauth_client_id")
    if provider == "apple":
        now = int(time.time())
        secret = JsonWebToken(["ES256"]).encode(
            {"alg": "ES256", "kid": settings.apple_key_id},
            {"iss": settings.apple_team_id, "iat": now, "exp": now + 300,
             "aud": "https://appleid.apple.com", "sub": client_id},
            settings.apple_private_key.replace("\\n", "\n")).decode()
        token_url = "https://appleid.apple.com/auth/token"
    else:
        secret = getattr(settings, f"{provider}_oauth_client_secret")
        token_url = ("https://oauth2.googleapis.com/token" if provider == "google" else
                     f"https://graph.facebook.com/{settings.facebook_graph_version}/oauth/access_token")
    data = {"grant_type": "authorization_code", "code": code, "client_id": client_id,
            "client_secret": secret, "redirect_uri": callback_url(provider)}
    if provider == "google":
        data["code_verifier"] = verifier
    # A fixed endpoint allowlist and no redirects prevent provider data from selecting a network target.
    with httpx.Client(timeout=15, follow_redirects=False) as client:
        tokens = _json(client.post(token_url, data=data))
        if provider != "facebook":
            jwks_url = ("https://www.googleapis.com/oauth2/v3/certs" if provider == "google"
                        else "https://appleid.apple.com/auth/keys")
            return verify_id_token(provider, tokens["id_token"], _json(client.get(jwks_url)), nonce)
        access_token = tokens["access_token"]
        root = f"https://graph.facebook.com/{settings.facebook_graph_version}"
        info = _json(client.get(root + "/debug_token", params={"input_token": access_token},
                                headers={"Authorization": f"Bearer {client_id}|{secret}"})).get("data", {})
        if not info.get("is_valid") or str(info.get("app_id")) != client_id or not info.get("user_id"):
            raise SocialAuthError()
        proof = hmac.new(secret.encode(), access_token.encode(), hashlib.sha256).hexdigest()
        user = _json(client.get(root + "/me", params={"fields": "id,name,email", "appsecret_proof": proof},
                                headers={"Authorization": f"Bearer {access_token}"}))
        if str(user.get("id")) != str(info["user_id"]):
            raise SocialAuthError()
        return Identity(str(user["id"]), user.get("email"), user.get("name"))


def resolve_user(db: Session, provider: str, identity: Identity,
                 terms_version: str | None = None) -> m.CloudpathUser:
    user, _created = resolve_or_create_user(db, provider, identity, terms_version)
    return user


def resolve_or_create_user(
    db: Session, provider: str, identity: Identity, terms_version: str | None = None,
) -> tuple[m.CloudpathUser, bool]:
    """Return the account and whether this sign-in created it."""
    if provider not in PROVIDERS or not isinstance(identity.subject, str) or not 1 <= len(identity.subject) <= 255:
        raise SocialAuthError()
    # Stable provider IDs are the login key; changed email claims cannot switch accounts.
    linked = db.scalar(select(m.SocialIdentity).where(
        m.SocialIdentity.provider == provider, m.SocialIdentity.subject == identity.subject))
    if linked:
        return db.get(m.CloudpathUser, linked.user_id), False
    email = identity.email.strip().lower() if isinstance(identity.email, str) else ""
    if len(email) > 320 or not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", email):
        raise SocialAuthError("email_required")
    # Email alone is insufficient proof to take over an existing password or provider account.
    if db.scalar(select(m.CloudpathUser.id).where(func.lower(m.CloudpathUser.email) == email)):
        raise SocialAuthError("account_exists")
    if terms_version != TERMS_VERSION:
        raise SocialAuthError("terms_required")
    user = m.CloudpathUser(
        email=email,
        password_hash=hash_password(secrets.token_urlsafe(64)),
        terms_version=TERMS_VERSION,
        terms_accepted_at=datetime.now(timezone.utc),
    )
    db.add(user)
    db.flush()
    name = identity.name.strip() if isinstance(identity.name, str) else ""
    db.add(m.Learner(user_id=user.id, display_name=(name or email.split("@")[0])[:100]))
    db.add(m.SocialIdentity(user_id=user.id, provider=provider, subject=identity.subject))
    db.flush()
    return user, True
