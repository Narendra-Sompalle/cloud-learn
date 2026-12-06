"""Add stable display ordering to learning paths."""

from alembic import op
import sqlalchemy as sa


revision = "0011_path_ordering"
down_revision = "0010_learner_cred_detail"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column(
        "certification_paths",
        sa.Column("position", sa.Integer(), nullable=False, server_default="0"),
    )


def downgrade():
    op.drop_column("certification_paths", "position")
