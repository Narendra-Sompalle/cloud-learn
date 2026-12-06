"""Persist AI allowance, usage, wallets, top-ups, and alerts.

Revision ID: 0015_ai_token_usage
Revises: 0014_exam_catalog_keys
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "0015_ai_token_usage"
down_revision = "0014_exam_catalog_keys"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table("ai_usage_periods",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("learner_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("learners.id", ondelete="CASCADE"), nullable=False),
        sa.Column("period_start", sa.DateTime(timezone=True), nullable=False), sa.Column("period_end", sa.DateTime(timezone=True), nullable=False),
        sa.Column("included_token_limit", sa.BigInteger(), nullable=False, server_default="10000"), sa.Column("included_tokens_used", sa.BigInteger(), nullable=False, server_default="0"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()), sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.UniqueConstraint("learner_id", "period_start", name="uq_ai_usage_period_learner_start"), sa.CheckConstraint("period_end > period_start"), sa.CheckConstraint("included_token_limit >= 0"), sa.CheckConstraint("included_tokens_used >= 0"))
    op.create_index("ix_ai_usage_periods_learner_period", "ai_usage_periods", ["learner_id", sa.text("period_start DESC")])
    op.create_table("ai_token_wallets", sa.Column("learner_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("learners.id", ondelete="CASCADE"), primary_key=True), sa.Column("balance_tokens", sa.BigInteger(), nullable=False, server_default="0"), sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()), sa.CheckConstraint("balance_tokens >= 0"))
    op.create_table("ai_token_transactions", sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True), sa.Column("learner_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("learners.id", ondelete="CASCADE"), nullable=False), sa.Column("transaction_type", sa.String(20), nullable=False), sa.Column("token_delta", sa.BigInteger(), nullable=False), sa.Column("reference_type", sa.Text(), nullable=False), sa.Column("reference_id", sa.Text(), nullable=False), sa.Column("idempotency_key", sa.Text(), nullable=False, unique=True), sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()), sa.CheckConstraint("transaction_type in ('top_up','usage','refund','adjustment')"), sa.CheckConstraint("token_delta <> 0"))
    op.create_index("ix_ai_token_transactions_learner_created", "ai_token_transactions", ["learner_id", sa.text("created_at DESC")])
    op.create_table("ai_usage_events", sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True), sa.Column("learner_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("learners.id", ondelete="CASCADE"), nullable=False), sa.Column("usage_period_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("ai_usage_periods.id", ondelete="SET NULL")), sa.Column("feature", sa.Text(), nullable=False), sa.Column("model", sa.Text()), sa.Column("input_tokens", sa.BigInteger(), nullable=False, server_default="0"), sa.Column("output_tokens", sa.BigInteger(), nullable=False, server_default="0"), sa.Column("total_tokens", sa.BigInteger(), nullable=False), sa.Column("reserved_included_tokens", sa.BigInteger(), nullable=False, server_default="0"), sa.Column("reserved_purchased_tokens", sa.BigInteger(), nullable=False, server_default="0"), sa.Column("charged_to", sa.String(20), nullable=False), sa.Column("status", sa.String(20), nullable=False), sa.Column("request_id", sa.Text(), nullable=False, unique=True), sa.Column("provider_request_id", sa.Text()), sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()), sa.CheckConstraint("input_tokens >= 0 and output_tokens >= 0 and total_tokens >= 0"), sa.CheckConstraint("reserved_included_tokens >= 0 and reserved_purchased_tokens >= 0"), sa.CheckConstraint("charged_to in ('included','purchased')"), sa.CheckConstraint("status in ('reserved','succeeded','failed','refunded')"))
    op.create_index("ix_ai_usage_events_learner_created", "ai_usage_events", ["learner_id", sa.text("created_at DESC")])
    op.create_table("ai_token_top_up_packages", sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True), sa.Column("package_id", sa.Text(), nullable=False, unique=True), sa.Column("name", sa.Text(), nullable=False), sa.Column("tokens", sa.BigInteger(), nullable=False), sa.Column("amount_minor", sa.BigInteger(), nullable=False), sa.Column("currency", sa.String(3), nullable=False), sa.Column("active", sa.Boolean(), nullable=False, server_default=sa.true()), sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()), sa.CheckConstraint("tokens > 0 and amount_minor >= 0"))
    op.create_table("ai_token_purchases", sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True), sa.Column("learner_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("learners.id", ondelete="CASCADE"), nullable=False), sa.Column("package_id", sa.Text(), sa.ForeignKey("ai_token_top_up_packages.package_id", ondelete="RESTRICT"), nullable=False), sa.Column("status", sa.String(20), nullable=False, server_default="pending"), sa.Column("provider_checkout_id", sa.Text()), sa.Column("provider_payment_id", sa.Text(), unique=True), sa.Column("provider_event_id", sa.Text(), unique=True), sa.Column("tokens_granted", sa.BigInteger(), nullable=False), sa.Column("amount_minor", sa.BigInteger(), nullable=False), sa.Column("currency", sa.String(3), nullable=False), sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()), sa.Column("paid_at", sa.DateTime(timezone=True)), sa.CheckConstraint("status in ('pending','paid','failed','refunded')"), sa.CheckConstraint("tokens_granted > 0 and amount_minor >= 0"))
    op.create_table("ai_usage_alerts", sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True), sa.Column("learner_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("learners.id", ondelete="CASCADE"), nullable=False), sa.Column("usage_period_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("ai_usage_periods.id", ondelete="CASCADE"), nullable=False), sa.Column("threshold", sa.Integer(), nullable=False), sa.Column("sent_at", sa.DateTime(timezone=True)), sa.Column("delivery_status", sa.Text(), nullable=False, server_default="pending"), sa.UniqueConstraint("learner_id", "usage_period_id", "threshold", name="uq_ai_usage_alert_period_threshold"), sa.CheckConstraint("threshold in (80,90,95,100)"))


def downgrade():
    op.drop_table("ai_usage_alerts")
    op.drop_table("ai_token_purchases")
    op.drop_table("ai_token_top_up_packages")
    op.drop_index("ix_ai_usage_events_learner_created", table_name="ai_usage_events")
    op.drop_table("ai_usage_events")
    op.drop_index("ix_ai_token_transactions_learner_created", table_name="ai_token_transactions")
    op.drop_table("ai_token_transactions")
    op.drop_table("ai_token_wallets")
    op.drop_index("ix_ai_usage_periods_learner_period", table_name="ai_usage_periods")
    op.drop_table("ai_usage_periods")
