"""Persist the selected explorer and processed profile artwork per learner."""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import UUID

revision = '0041_learner_appearance'
down_revision = '0040_social_login'
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        'learner_appearances',
        sa.Column('learner_id', UUID(as_uuid=True), sa.ForeignKey('learners.id', ondelete='CASCADE'), primary_key=True),
        sa.Column('appearance', sa.JSON(), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )


def downgrade():
    op.drop_table('learner_appearances')
