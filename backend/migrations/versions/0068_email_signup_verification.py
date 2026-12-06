"""Require inbox verification before creating a password account."""

import sqlalchemy as sa
from alembic import op

revision = "0068_email_signup_verification"
down_revision = "0067_admin_email_invites"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "email_signups",
        sa.Column("email", sa.String(320), primary_key=True),
        sa.Column("display_name", sa.String(100), nullable=False),
        sa.Column("password_hash", sa.Text(), nullable=False),
        sa.Column("terms_version", sa.String(32), nullable=False),
        sa.Column("terms_accepted_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("token_hash", sa.String(64), nullable=False),
        sa.Column("code_hash", sa.String(64), nullable=False),
        sa.Column("attempts_remaining", sa.Integer(), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("resend_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_email_signups_expires_at", "email_signups", ["expires_at"])


def downgrade():
    op.drop_index("ix_email_signups_expires_at", table_name="email_signups")
    op.drop_table("email_signups")
