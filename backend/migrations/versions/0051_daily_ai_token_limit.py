"""Set the default AI token allowance to the daily limit."""

from alembic import op
import sqlalchemy as sa


revision = "0051_daily_ai_token_limit"
down_revision = "0050_terms_acceptance"
branch_labels = None
depends_on = None


def upgrade():
    op.alter_column(
        "ai_usage_periods",
        "included_token_limit",
        existing_type=sa.BigInteger(),
        server_default="10000",
        existing_nullable=False,
    )


def downgrade():
    op.alter_column(
        "ai_usage_periods",
        "included_token_limit",
        existing_type=sa.BigInteger(),
        server_default="100000",
        existing_nullable=False,
    )
