"""Store dates attached to imported credential availability metadata."""

from alembic import op
import sqlalchemy as sa


revision = "0012_credential_status_dates"
down_revision = "0011_path_ordering"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column(
        "credentials",
        sa.Column("status_effective_at", sa.Date(), nullable=True),
    )


def downgrade():
    op.drop_column("credentials", "status_effective_at")
