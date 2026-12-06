"""Add optional journey area/category metadata."""

from alembic import op
import sqlalchemy as sa


revision = "0013_journey_area"
down_revision = "0012_credential_status_dates"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("certification_journeys", sa.Column("area", sa.Text(), nullable=True))


def downgrade():
    op.drop_column("certification_journeys", "area")
