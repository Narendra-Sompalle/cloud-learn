"""Record current Terms acceptance for email and social signup."""

from alembic import op
import sqlalchemy as sa


revision = "0050_terms_acceptance"
down_revision = "0049_level_voucher_rewards"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("users", sa.Column("terms_version", sa.String(length=32), nullable=True))
    op.add_column("users", sa.Column("terms_accepted_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column("oauth_attempts", sa.Column("terms_version", sa.String(length=32), nullable=True))


def downgrade():
    op.drop_column("oauth_attempts", "terms_version")
    op.drop_column("users", "terms_accepted_at")
    op.drop_column("users", "terms_version")
