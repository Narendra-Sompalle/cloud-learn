"""Request and response schemas for account authentication."""

import re
from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator

TERMS_VERSION = "2026-11-21.4"


class EmailRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    email: str = Field(min_length=3, max_length=320)

    @field_validator("email")
    @classmethod
    def normalize_and_validate_email(cls, value: str) -> str:
        normalized = value.strip().lower()
        if not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", normalized):
            raise ValueError("Enter a valid email address")
        return normalized


class CredentialsRequest(EmailRequest):
    password: str = Field(min_length=8, max_length=128)


class DeleteAccountRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    password: str = Field(min_length=8, max_length=128)


class DeleteGoogleAccountRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    confirmation: Literal["DELETE"]


class ChangePasswordRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    current_password: str = Field(min_length=1, max_length=128)
    new_password: str = Field(min_length=8, max_length=128)


class ActivateAdministratorRequest(CredentialsRequest):
    new_password: str = Field(min_length=8, max_length=128)


class AcceptAdministratorInvitationRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    token: str = Field(pattern=r"^[A-Za-z0-9_-]{43}$")
    new_password: str = Field(min_length=8, max_length=128)


class CreateAdministratorRequest(CredentialsRequest):
    display_name: str | None = Field(default=None, max_length=100)


class AdministratorAccount(BaseModel):
    id: UUID
    email: str
    display_name: str | None
    admin_password_pending: bool


class AdministratorInvitationResult(AdministratorAccount):
    invitation_sent: bool


class RegisterRequest(CredentialsRequest):
    display_name: str = Field(min_length=1, max_length=100)
    accepted_terms: bool
    terms_version: str = Field(min_length=1, max_length=32)


class VerifyEmailSignupRequest(EmailRequest):
    code: str = Field(pattern=r"^[0-9]{6}$")


class EmailSignupResponse(BaseModel):
    email: str
    expires_in_seconds: int
    resend_after_seconds: int


class GoogleSignupRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    accepted_terms: bool
    terms_version: str = Field(min_length=1, max_length=32)


class AuthenticatedUser(BaseModel):
    id: UUID
    email: str
    learner_id: UUID
    display_name: str | None
    is_admin: bool = False
    sign_in_provider: str | None = None
    expires_at: datetime | None = None


class AuthResponse(BaseModel):
    expires_at: datetime
    user: AuthenticatedUser


class LogoutResponse(BaseModel):
    logged_out: bool
