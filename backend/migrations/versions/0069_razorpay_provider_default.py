"""Default new subscription records to Razorpay."""

from alembic import op

revision = "0069_razorpay_provider_default"
down_revision = "0068_email_signup_verification"
branch_labels = None
depends_on = None


def upgrade():
    op.alter_column("user_subscriptions", "provider", server_default="razorpay")


def downgrade():
    op.alter_column("user_subscriptions", "provider", server_default="cashfree")
