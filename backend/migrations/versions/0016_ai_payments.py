"""Add payment methods, provider metadata, and idempotent webhook events."""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "0016_ai_payments"
down_revision = "0015_ai_token_usage"
branch_labels = None
depends_on = None


def upgrade():
    # Replace the earlier purchase status check so terminal provider expirations persist.
    op.execute("""
    DO $$ DECLARE c RECORD; BEGIN
      FOR c IN SELECT conname FROM pg_constraint
        WHERE conrelid = 'ai_token_purchases'::regclass AND contype = 'c'
          AND pg_get_constraintdef(oid) ILIKE '%pending%'
      LOOP EXECUTE format('ALTER TABLE ai_token_purchases DROP CONSTRAINT %I', c.conname); END LOOP;
    END $$;
    """)
    op.add_column("ai_token_purchases", sa.Column("provider", sa.String(30), nullable=False, server_default="razorpay"))
    op.add_column("ai_token_purchases", sa.Column("payment_method", sa.String(20), nullable=False, server_default="upi"))
    op.add_column("ai_token_purchases", sa.Column("provider_order_id", sa.Text(), nullable=True))
    op.add_column("ai_token_purchases", sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()))
    op.create_unique_constraint("uq_ai_token_purchases_provider_checkout", "ai_token_purchases", ["provider_checkout_id"])
    op.create_unique_constraint("uq_ai_token_purchases_provider_order", "ai_token_purchases", ["provider_order_id"])
    op.create_check_constraint("ck_ai_token_purchases_status", "ai_token_purchases", "status in ('pending','paid','failed','expired','refunded')")
    op.create_check_constraint("ck_ai_token_purchases_payment_method", "ai_token_purchases", "payment_method in ('upi','debit_card')")
    op.create_index("ix_ai_token_purchases_learner_created", "ai_token_purchases", ["learner_id", sa.text("created_at DESC")])
    op.create_index("ix_ai_token_purchases_status_created", "ai_token_purchases", ["status", sa.text("created_at DESC")])
    op.create_table(
        "ai_payment_webhook_events",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("provider", sa.String(30), nullable=False),
        sa.Column("provider_event_id", sa.Text(), nullable=False),
        sa.Column("event_type", sa.Text(), nullable=False),
        sa.Column("payment_order_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("ai_token_purchases.id", ondelete="SET NULL")),
        sa.Column("signature_verified", sa.Boolean(), nullable=False),
        sa.Column("processed", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("processed_at", sa.DateTime(timezone=True)),
        sa.UniqueConstraint("provider", "provider_event_id", name="uq_ai_payment_webhook_provider_event"),
    )
    op.create_index("ix_ai_payment_webhook_order_created", "ai_payment_webhook_events", ["payment_order_id", sa.text("created_at DESC")])


def downgrade():
    op.drop_index("ix_ai_payment_webhook_order_created", table_name="ai_payment_webhook_events")
    op.drop_table("ai_payment_webhook_events")
    op.drop_index("ix_ai_token_purchases_status_created", table_name="ai_token_purchases")
    op.drop_index("ix_ai_token_purchases_learner_created", table_name="ai_token_purchases")
    op.drop_constraint("ck_ai_token_purchases_payment_method", "ai_token_purchases", type_="check")
    op.drop_constraint("ck_ai_token_purchases_status", "ai_token_purchases", type_="check")
    op.drop_constraint("uq_ai_token_purchases_provider_order", "ai_token_purchases", type_="unique")
    op.drop_constraint("uq_ai_token_purchases_provider_checkout", "ai_token_purchases", type_="unique")
    op.drop_column("ai_token_purchases", "updated_at")
    op.drop_column("ai_token_purchases", "provider_order_id")
    op.drop_column("ai_token_purchases", "payment_method")
    op.drop_column("ai_token_purchases", "provider")
    op.create_check_constraint("ck_ai_token_purchases_status", "ai_token_purchases", "status in ('pending','paid','failed','refunded')")
