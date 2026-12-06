"""Add administrator role to existing user accounts."""
from alembic import op
import sqlalchemy as sa

revision = "0020_admin_accounts"
down_revision = "0019_rich_exam_questions"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("users", sa.Column("is_admin", sa.Boolean(), nullable=False, server_default=sa.false()))


def downgrade():
    op.drop_column("users", "is_admin")
