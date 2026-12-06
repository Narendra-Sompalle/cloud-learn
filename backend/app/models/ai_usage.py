"""AI allowance, wallet, purchase, usage, and alert records."""
from sqlalchemy import BigInteger, Boolean, CheckConstraint, DateTime, ForeignKey, Integer, String, Text, UniqueConstraint, Index, func
from sqlalchemy.orm import Mapped, mapped_column
from app.database.base import Base
from app.models.base import created, uid, updated

DEFAULT_INCLUDED_TOKEN_LIMIT = 10_000

class AIUsagePeriod(Base):
    __tablename__ = "ai_usage_periods"
    id = uid()
    learner_id: Mapped[object] = mapped_column(ForeignKey("learners.id", ondelete="CASCADE"), nullable=False)
    period_start = mapped_column(DateTime(timezone=True), nullable=False)
    period_end = mapped_column(DateTime(timezone=True), nullable=False)
    included_token_limit: Mapped[int] = mapped_column(BigInteger, nullable=False, default=DEFAULT_INCLUDED_TOKEN_LIMIT, server_default=str(DEFAULT_INCLUDED_TOKEN_LIMIT))
    included_tokens_used: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    created_at = created()
    updated_at = updated()
    __table_args__ = (UniqueConstraint("learner_id", "period_start", name="uq_ai_usage_period_learner_start"), CheckConstraint("period_end > period_start"), CheckConstraint("included_token_limit >= 0"), CheckConstraint("included_tokens_used >= 0"))


class AITokenWallet(Base):
    __tablename__ = "ai_token_wallets"
    learner_id = mapped_column(ForeignKey("learners.id", ondelete="CASCADE"), primary_key=True)
    balance_tokens: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    updated_at = updated()
    __table_args__ = (CheckConstraint("balance_tokens >= 0"),)


class AITokenTransaction(Base):
    __tablename__ = "ai_token_transactions"
    id = uid()
    learner_id: Mapped[object] = mapped_column(ForeignKey("learners.id", ondelete="CASCADE"), nullable=False)
    transaction_type: Mapped[str] = mapped_column(String(20), nullable=False)
    token_delta: Mapped[int] = mapped_column(BigInteger, nullable=False)
    reference_type: Mapped[str] = mapped_column(Text, nullable=False)
    reference_id: Mapped[str] = mapped_column(Text, nullable=False)
    idempotency_key: Mapped[str] = mapped_column(Text, nullable=False, unique=True)
    created_at = created()
    __table_args__ = (CheckConstraint("transaction_type in ('top_up','usage','refund','adjustment')"), CheckConstraint("token_delta <> 0"), Index("ix_ai_token_transactions_learner_created", "learner_id", "created_at"))


class AIUsageEvent(Base):
    __tablename__ = "ai_usage_events"
    id = uid()
    learner_id: Mapped[object] = mapped_column(ForeignKey("learners.id", ondelete="CASCADE"), nullable=False)
    usage_period_id: Mapped[object | None] = mapped_column(ForeignKey("ai_usage_periods.id", ondelete="SET NULL"))
    feature: Mapped[str] = mapped_column(Text, nullable=False)
    model: Mapped[str | None] = mapped_column(Text)
    input_tokens: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    output_tokens: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    total_tokens: Mapped[int] = mapped_column(BigInteger, nullable=False)
    reserved_included_tokens: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    reserved_purchased_tokens: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    charged_to: Mapped[str] = mapped_column(String(20), nullable=False)
    status: Mapped[str] = mapped_column(String(20), nullable=False)
    request_id: Mapped[str] = mapped_column(Text, nullable=False, unique=True)
    provider_request_id: Mapped[str | None] = mapped_column(Text)
    created_at = created()
    __table_args__ = (CheckConstraint("input_tokens >= 0 and output_tokens >= 0 and total_tokens >= 0"), CheckConstraint("reserved_included_tokens >= 0 and reserved_purchased_tokens >= 0"), CheckConstraint("charged_to in ('included','purchased')"), CheckConstraint("status in ('reserved','succeeded','failed','refunded')"), Index("ix_ai_usage_events_learner_created", "learner_id", "created_at"))


class AITokenTopUpPackage(Base):
    __tablename__ = "ai_token_top_up_packages"
    id = uid()
    package_id: Mapped[str] = mapped_column(Text, nullable=False, unique=True)
    name: Mapped[str] = mapped_column(Text, nullable=False)
    tokens: Mapped[int] = mapped_column(BigInteger, nullable=False)
    amount_minor: Mapped[int] = mapped_column(BigInteger, nullable=False)
    currency: Mapped[str] = mapped_column(String(3), nullable=False)
    active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    created_at = created()
    __table_args__ = (CheckConstraint("tokens > 0 and amount_minor >= 0"),)


class AITokenPurchase(Base):
    __tablename__ = "ai_token_purchases"
    id = uid()
    learner_id: Mapped[object] = mapped_column(ForeignKey("learners.id", ondelete="CASCADE"), nullable=False)
    package_id: Mapped[str] = mapped_column(ForeignKey("ai_token_top_up_packages.package_id", ondelete="RESTRICT"), nullable=False)
    provider: Mapped[str] = mapped_column(String(30), nullable=False, default="razorpay")
    payment_method: Mapped[str] = mapped_column(String(20), nullable=False)
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="pending")
    provider_checkout_id: Mapped[str | None] = mapped_column(Text, unique=True)
    provider_order_id: Mapped[str | None] = mapped_column(Text, unique=True)
    provider_payment_id: Mapped[str | None] = mapped_column(Text, unique=True)
    provider_event_id: Mapped[str | None] = mapped_column(Text, unique=True)
    tokens_granted: Mapped[int] = mapped_column(BigInteger, nullable=False)
    amount_minor: Mapped[int] = mapped_column(BigInteger, nullable=False)
    currency: Mapped[str] = mapped_column(String(3), nullable=False)
    created_at = created()
    updated_at = updated()
    paid_at = mapped_column(DateTime(timezone=True))
    __table_args__ = (CheckConstraint("status in ('pending','paid','failed','expired','refunded')", name="ck_ai_token_purchases_status"), CheckConstraint("payment_method in ('upi','debit_card')", name="ck_ai_token_purchases_payment_method"), CheckConstraint("tokens_granted > 0 and amount_minor >= 0"), Index("ix_ai_token_purchases_learner_created", "learner_id", "created_at"), Index("ix_ai_token_purchases_status_created", "status", "created_at"))


class AIPaymentWebhookEvent(Base):
    __tablename__ = "ai_payment_webhook_events"
    id = uid()
    provider: Mapped[str] = mapped_column(String(30), nullable=False)
    provider_event_id: Mapped[str] = mapped_column(Text, nullable=False)
    event_type: Mapped[str] = mapped_column(Text, nullable=False)
    payment_order_id: Mapped[object | None] = mapped_column(ForeignKey("ai_token_purchases.id", ondelete="SET NULL"))
    signature_verified: Mapped[bool] = mapped_column(Boolean, nullable=False)
    processed: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    created_at = created()
    processed_at = mapped_column(DateTime(timezone=True))
    __table_args__ = (
        UniqueConstraint("provider", "provider_event_id", name="uq_ai_payment_webhook_provider_event"),
        Index("ix_ai_payment_webhook_order_created", "payment_order_id", "created_at"),
    )


class AIUsageAlert(Base):
    __tablename__ = "ai_usage_alerts"
    id = uid()
    learner_id: Mapped[object] = mapped_column(ForeignKey("learners.id", ondelete="CASCADE"), nullable=False)
    usage_period_id: Mapped[object] = mapped_column(ForeignKey("ai_usage_periods.id", ondelete="CASCADE"), nullable=False)
    threshold: Mapped[int] = mapped_column(Integer, nullable=False)
    sent_at = mapped_column(DateTime(timezone=True))
    delivery_status: Mapped[str] = mapped_column(Text, nullable=False, default="pending")
    __table_args__ = (UniqueConstraint("learner_id", "usage_period_id", "threshold", name="uq_ai_usage_alert_period_threshold"), CheckConstraint("threshold in (80,90,95,100)"))
