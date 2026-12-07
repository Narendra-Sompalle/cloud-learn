"""Persist uploaded course images alongside their asset records."""

import sqlalchemy as sa
from alembic import op

revision = "0070_course_asset_content"
down_revision = "0069_razorpay_provider_default"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("certification_assets", sa.Column("content", sa.LargeBinary(), nullable=True))


def downgrade():
    op.drop_column("certification_assets", "content")
