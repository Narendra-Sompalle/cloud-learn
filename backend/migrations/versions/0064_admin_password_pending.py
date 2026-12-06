"""Track administrator accounts that still require a permanent password."""

import sqlalchemy as sa
from alembic import op

revision = "0064_admin_password_pending"
down_revision = "0063_exam_sessions"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column(
        "users",
        sa.Column("admin_password_pending", sa.Boolean(), nullable=False, server_default=sa.false()),
    )


def downgrade():
    # A rollback must not turn an unused temporary password into a login credential.
    op.execute("UPDATE users SET is_admin = false, password_hash = '!' WHERE admin_password_pending")
    op.drop_column("users", "admin_password_pending")
