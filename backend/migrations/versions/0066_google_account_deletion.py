"""Bind Google deletion verification to the active Cloud Learning session."""

import sqlalchemy as sa
from alembic import op

revision = "0066_google_account_deletion"
down_revision = "0065_google_signups"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("auth_sessions", sa.Column("google_delete_verified_until", sa.DateTime(timezone=True)))
    op.add_column("oauth_attempts", sa.Column("delete_session_id", sa.Uuid()))
    op.create_foreign_key(
        "fk_oauth_attempts_delete_session", "oauth_attempts", "auth_sessions",
        ["delete_session_id"], ["id"], ondelete="CASCADE",
    )
    op.create_index("ix_oauth_attempts_delete_session_id", "oauth_attempts", ["delete_session_id"])


def downgrade():
    op.execute("DELETE FROM oauth_attempts WHERE delete_session_id IS NOT NULL")
    op.drop_index("ix_oauth_attempts_delete_session_id", table_name="oauth_attempts")
    op.drop_constraint("fk_oauth_attempts_delete_session", "oauth_attempts", type_="foreignkey")
    op.drop_column("oauth_attempts", "delete_session_id")
    op.drop_column("auth_sessions", "google_delete_verified_until")
