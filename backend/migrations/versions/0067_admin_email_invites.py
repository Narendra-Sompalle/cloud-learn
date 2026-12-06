"""Store expiring setup links for pending administrator accounts."""

import sqlalchemy as sa
from alembic import op

revision = "0067_admin_email_invites"
down_revision = "0066_google_account_deletion"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("users", sa.Column("admin_invite_token_hash", sa.String(64)))
    op.add_column("users", sa.Column("admin_invite_expires_at", sa.DateTime(timezone=True)))
    op.create_index("ix_users_admin_invite_token_hash", "users", ["admin_invite_token_hash"], unique=True)


def downgrade():
    op.drop_index("ix_users_admin_invite_token_hash", table_name="users")
    op.drop_column("users", "admin_invite_expires_at")
    op.drop_column("users", "admin_invite_token_hash")
