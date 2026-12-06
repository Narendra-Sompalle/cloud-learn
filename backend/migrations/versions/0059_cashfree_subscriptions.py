"""Add Cashfree subscription billing and payment history."""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "0059_cashfree_subscriptions"
down_revision = "0058_xp_only_wallet"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "subscription_plans",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
        sa.Column("code", sa.String(20), nullable=False, unique=True),
        sa.Column("name", sa.String(80), nullable=False),
        sa.Column("interval_months", sa.Integer(), nullable=False),
        sa.Column("amount_minor", sa.Integer(), nullable=True),
        sa.Column("currency", sa.String(3), server_default="INR", nullable=False),
        sa.Column("active", sa.Boolean(), server_default=sa.true(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.CheckConstraint("code in ('monthly','yearly')", name="ck_subscription_plan_code"),
        sa.CheckConstraint("interval_months in (1,12)", name="ck_subscription_plan_interval"),
        sa.CheckConstraint("amount_minor is null or amount_minor >= 100", name="ck_subscription_plan_amount"),
    )
    op.create_table(
        "user_subscriptions",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
        sa.Column("user_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("plan_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("subscription_plans.id", ondelete="RESTRICT"), nullable=False),
        sa.Column("provider_subscription_id", sa.String(250), unique=True),
        sa.Column("provider_cf_subscription_id", sa.String(64), unique=True),
        sa.Column("checkout_session_id", sa.Text()),
        sa.Column("status", sa.String(24), server_default="pending", nullable=False),
        sa.Column("payment_method", sa.String(24)),
        sa.Column("started_at", sa.DateTime(timezone=True)),
        sa.Column("expires_at", sa.DateTime(timezone=True)),
        sa.Column("next_billing_at", sa.DateTime(timezone=True)),
        sa.Column("cancel_at_period_end", sa.Boolean(), server_default=sa.false(), nullable=False),
        sa.Column("cancelled_at", sa.DateTime(timezone=True)),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.CheckConstraint("status in ('pending','active','past_due','cancelled','expired','failed')", name="ck_user_subscription_status"),
    )
    op.create_index("ix_user_subscriptions_user_status", "user_subscriptions", ["user_id", "status"])
    op.create_table(
        "payment_transactions",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
        sa.Column("user_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("subscription_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("user_subscriptions.id", ondelete="SET NULL")),
        sa.Column("plan_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("subscription_plans.id", ondelete="RESTRICT"), nullable=False),
        sa.Column("order_id", sa.String(45), nullable=False, unique=True),
        sa.Column("checkout_session_id", sa.Text()),
        sa.Column("provider_payment_id", sa.String(100), unique=True),
        sa.Column("amount_minor", sa.Integer(), nullable=False),
        sa.Column("currency", sa.String(3), nullable=False),
        sa.Column("payment_method", sa.String(30)),
        sa.Column("status", sa.String(20), server_default="pending", nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.CheckConstraint("status in ('pending','paid','failed','expired','refunded')", name="ck_payment_transaction_status"),
        sa.CheckConstraint("amount_minor >= 100", name="ck_payment_transaction_amount"),
    )
    op.create_index("ix_payment_transactions_user_created", "payment_transactions", ["user_id", "created_at"])
    op.create_table(
        "payment_webhook_events",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
        sa.Column("provider_event_id", sa.String(64), nullable=False),
        sa.Column("event_type", sa.String(100), nullable=False),
        sa.Column("payload", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("processed_at", sa.DateTime(timezone=True)),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.UniqueConstraint("provider_event_id", name="uq_payment_webhook_event_id"),
    )
    op.execute("""
        INSERT INTO subscription_plans (id, code, name, interval_months, amount_minor, currency)
        VALUES (gen_random_uuid(), 'monthly', 'Monthly', 1, 10000, 'INR'),
               (gen_random_uuid(), 'yearly', 'Yearly', 12, 90000, 'INR')
    """)


def downgrade():
    op.drop_table("payment_webhook_events")
    op.drop_index("ix_payment_transactions_user_created", table_name="payment_transactions")
    op.drop_table("payment_transactions")
    op.drop_index("ix_user_subscriptions_user_status", table_name="user_subscriptions")
    op.drop_table("user_subscriptions")
    op.drop_table("subscription_plans")
