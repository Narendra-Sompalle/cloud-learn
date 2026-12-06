"""Store Razorpay subscription terms and identify existing Cashfree records."""
from alembic import op
import sqlalchemy as sa

revision = "0060_razorpay_subscriptions"
down_revision = "0059_cashfree_subscriptions"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("subscription_plans", sa.Column("razorpay_plan_id", sa.String(64)))
    op.add_column("subscription_plans", sa.Column("razorpay_plan_key_id", sa.String(100)))
    op.add_column("user_subscriptions", sa.Column("provider", sa.String(20), server_default="cashfree", nullable=False))
    op.add_column("user_subscriptions", sa.Column("razorpay_plan_id", sa.String(64)))
    op.add_column("user_subscriptions", sa.Column("billing_amount_minor", sa.Integer()))
    op.add_column("user_subscriptions", sa.Column("billing_currency", sa.String(3)))


def downgrade():
    for column in ("billing_currency", "billing_amount_minor", "razorpay_plan_id", "provider"):
        op.drop_column("user_subscriptions", column)
    for column in ("razorpay_plan_key_id", "razorpay_plan_id"):
        op.drop_column("subscription_plans", column)
