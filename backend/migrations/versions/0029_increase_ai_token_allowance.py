"""Increase the standard monthly allowance while retaining recorded usage."""
from alembic import op
import sqlalchemy as sa

revision = "0029_increase_ai_token_allowance"
down_revision = "0028_learner_mistakes"
branch_labels = None
depends_on = None


def upgrade():
    op.alter_column("ai_usage_periods", "included_token_limit", existing_type=sa.BigInteger(), server_default="100000", existing_nullable=False)
    op.execute(sa.text("""
        UPDATE ai_usage_periods SET included_token_limit = 100000
        WHERE included_token_limit = 10000 AND period_end > CURRENT_TIMESTAMP
    """))


def downgrade():
    # Historical and currently allocated balances remain intact on downgrade.
    op.alter_column("ai_usage_periods", "included_token_limit", existing_type=sa.BigInteger(), server_default="10000", existing_nullable=False)
