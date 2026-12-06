"""Record the gateway mode for subscription checkouts and verified payments."""
import sqlalchemy as sa
from alembic import op

revision = "0062_subscription_payment_mode"
down_revision = "0061_premium_learning"
branch_labels = None
depends_on = None


def upgrade():
    # Historical records stay unclassified until the provider verifies their mode.
    op.add_column("user_subscriptions", sa.Column("provider_mode", sa.String(4)))
    op.create_check_constraint("ck_user_subscription_provider_mode", "user_subscriptions", "provider_mode in ('test','live')")
    op.add_column("payment_transactions", sa.Column("payment_mode", sa.String(4)))
    op.create_check_constraint("ck_payment_transaction_mode", "payment_transactions", "payment_mode in ('test','live')")


def downgrade():
    op.drop_constraint("ck_payment_transaction_mode", "payment_transactions", type_="check")
    op.drop_column("payment_transactions", "payment_mode")
    op.drop_constraint("ck_user_subscription_provider_mode", "user_subscriptions", type_="check")
    op.drop_column("user_subscriptions", "provider_mode")
