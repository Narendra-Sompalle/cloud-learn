"""Premium plans, subscription periods, payments, and webhook events."""
import uuid
from datetime import datetime, timezone

from sqlalchemy import Boolean, CheckConstraint, DateTime, ForeignKey, Index, Integer, String, Text, UniqueConstraint, func
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.database.base import Base
from app.models.base import created, uid


class SubscriptionPlan(Base):
    __tablename__ = "subscription_plans"
    id = uid()
    code: Mapped[str] = mapped_column(String(20), nullable=False, unique=True)
    name: Mapped[str] = mapped_column(String(80), nullable=False)
    interval_months: Mapped[int] = mapped_column(Integer, nullable=False)
    amount_minor: Mapped[int | None] = mapped_column(Integer)
    currency: Mapped[str] = mapped_column(String(3), nullable=False, default="INR", server_default="INR")
    active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True, server_default="true")
    razorpay_plan_id: Mapped[str | None] = mapped_column(String(64))
    razorpay_plan_key_id: Mapped[str | None] = mapped_column(String(100))
    created_at = created()
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now(), onupdate=lambda: datetime.now(timezone.utc))
    __table_args__ = (
        CheckConstraint("code in ('monthly','yearly')", name="ck_subscription_plan_code"),
        CheckConstraint("interval_months in (1,12)", name="ck_subscription_plan_interval"),
        CheckConstraint("amount_minor is null or amount_minor >= 100", name="ck_subscription_plan_amount"),
    )


class UserSubscription(Base):
    __tablename__ = "user_subscriptions"
    id = uid()
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    plan_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("subscription_plans.id", ondelete="RESTRICT"), nullable=False)
    provider_subscription_id: Mapped[str | None] = mapped_column(String(250), unique=True)
    provider_cf_subscription_id: Mapped[str | None] = mapped_column(String(64), unique=True)
    checkout_session_id: Mapped[str | None] = mapped_column(Text)
    provider: Mapped[str] = mapped_column(String(20), nullable=False, default="razorpay", server_default="razorpay")
    provider_mode: Mapped[str | None] = mapped_column(String(4))
    razorpay_plan_id: Mapped[str | None] = mapped_column(String(64))
    billing_amount_minor: Mapped[int | None] = mapped_column(Integer)
    billing_currency: Mapped[str | None] = mapped_column(String(3))
    status: Mapped[str] = mapped_column(String(24), nullable=False, default="pending", server_default="pending")
    payment_method: Mapped[str | None] = mapped_column(String(24))
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    next_billing_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    cancel_at_period_end: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False, server_default="false")
    cancelled_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at = created()
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now(), onupdate=lambda: datetime.now(timezone.utc))
    __table_args__ = (
        CheckConstraint("status in ('pending','active','past_due','cancelled','expired','failed')", name="ck_user_subscription_status"),
        CheckConstraint("provider_mode in ('test','live')", name="ck_user_subscription_provider_mode"),
        Index("ix_user_subscriptions_user_status", "user_id", "status"),
    )


class PaymentTransaction(Base):
    __tablename__ = "payment_transactions"
    id = uid()
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    subscription_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("user_subscriptions.id", ondelete="SET NULL"))
    plan_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("subscription_plans.id", ondelete="RESTRICT"), nullable=False)
    order_id: Mapped[str] = mapped_column(String(45), nullable=False, unique=True)
    checkout_session_id: Mapped[str | None] = mapped_column(Text)
    provider_payment_id: Mapped[str | None] = mapped_column(String(100), unique=True)
    payment_mode: Mapped[str | None] = mapped_column(String(4))
    amount_minor: Mapped[int] = mapped_column(Integer, nullable=False)
    currency: Mapped[str] = mapped_column(String(3), nullable=False)
    payment_method: Mapped[str | None] = mapped_column(String(30))
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="pending", server_default="pending")
    created_at = created()
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now(), onupdate=lambda: datetime.now(timezone.utc))
    __table_args__ = (
        CheckConstraint("status in ('pending','paid','failed','expired','refunded')", name="ck_payment_transaction_status"),
        CheckConstraint("payment_mode in ('test','live')", name="ck_payment_transaction_mode"),
        CheckConstraint("amount_minor >= 100", name="ck_payment_transaction_amount"),
        Index("ix_payment_transactions_user_created", "user_id", "created_at"),
    )


class PaymentWebhookEvent(Base):
    __tablename__ = "payment_webhook_events"
    id = uid()
    provider_event_id: Mapped[str] = mapped_column(String(64), nullable=False)
    event_type: Mapped[str] = mapped_column(String(100), nullable=False)
    payload: Mapped[dict] = mapped_column(JSONB, nullable=False)
    processed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at = created()
    __table_args__ = (UniqueConstraint("provider_event_id", name="uq_payment_webhook_event_id"),)


class AssessmentExplanation(Base):
    __tablename__ = "assessment_explanations"
    learner_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("learners.id", ondelete="CASCADE"), primary_key=True)
    kind: Mapped[str] = mapped_column(String(16), primary_key=True)
    attempt_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True)
    question_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True)
    answer: Mapped[str | None] = mapped_column(Text)
    request_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    lease_until: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
