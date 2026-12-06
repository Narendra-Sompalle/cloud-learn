"""Store verified Google identities while new users review the terms."""

import sqlalchemy as sa
from alembic import op

revision = "0065_google_signups"
down_revision = "0064_admin_password_pending"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "google_signups",
        sa.Column("token_hash", sa.String(64), primary_key=True),
        sa.Column("subject", sa.String(255), nullable=False),
        sa.Column("email", sa.String(320), nullable=False),
        sa.Column("display_name", sa.String(100)),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_google_signups_expires_at", "google_signups", ["expires_at"])


def downgrade():
    op.drop_index("ix_google_signups_expires_at", table_name="google_signups")
    op.drop_table("google_signups")
