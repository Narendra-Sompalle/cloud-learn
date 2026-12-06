"""Add an auditable, idempotent XP ledger for reversible currency exchanges."""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import UUID

revision = '0042_xp_currency'
down_revision = '0041_learner_appearance'
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        'learner_xp_grants',
        sa.Column('id', UUID(as_uuid=True), primary_key=True),
        sa.Column('learner_id', UUID(as_uuid=True), sa.ForeignKey('coin_wallets.learner_id', ondelete='CASCADE'), nullable=False),
        sa.Column('source_key', sa.String(180), nullable=False),
        sa.Column('source_type', sa.String(32), nullable=False),
        sa.Column('xp_delta', sa.BigInteger(), nullable=False),
        sa.Column('course_id', sa.Text(), sa.ForeignKey('certification_paths.id', ondelete='SET NULL')),
        sa.Column('topic_id', sa.Text(), sa.ForeignKey('topics.id', ondelete='SET NULL')),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.UniqueConstraint('learner_id', 'source_key', name='uq_learner_xp_source'),
        sa.CheckConstraint('xp_delta > 0', name='ck_learner_xp_positive'),
    )
    op.create_index('ix_learner_xp_learner_date', 'learner_xp_grants', ['learner_id', 'created_at'])


def downgrade():
    op.execute("DO $$ BEGIN IF EXISTS (SELECT 1 FROM learner_xp_grants) THEN RAISE EXCEPTION 'XP awards exist; reconcile earned currency before downgrade'; END IF; END $$")
    op.drop_table('learner_xp_grants')
