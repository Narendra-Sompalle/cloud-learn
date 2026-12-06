"""Idempotency receipts for one-submit administrator onboarding."""
import uuid

from sqlalchemy import ForeignKey, String
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.database.base import Base
from app.models.base import created


class CertificateOnboardingRequest(Base):
    __tablename__ = "certificate_onboarding_requests"
    idempotency_key: Mapped[str] = mapped_column(String(160), primary_key=True)
    request_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    credential_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("credentials.id", ondelete="RESTRICT"), nullable=False, index=True
    )
    response_json: Mapped[dict] = mapped_column(JSONB, nullable=False)
    created_at = created()
