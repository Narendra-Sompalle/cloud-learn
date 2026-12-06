"""Limited learner profiles and private approval-based follows."""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql as pg

revision = '0039_learner_follows'
down_revision = '0038_learner_discussions'
branch_labels = None
depends_on = None


def upgrade():
    op.add_column('learners', sa.Column('profile_key', sa.String(32)))
    # Independent public references; internal learner/account identifiers stay private.
    op.execute("UPDATE learners SET profile_key = md5(random()::text || clock_timestamp()::text || id::text)")
    op.alter_column('learners', 'profile_key', nullable=False)
    op.create_unique_constraint('uq_learners_profile_key', 'learners', ['profile_key'])
    op.create_table('learner_follows',
        sa.Column('follower_id', pg.UUID(as_uuid=True), sa.ForeignKey('learners.id', ondelete='CASCADE'), primary_key=True),
        sa.Column('followed_id', pg.UUID(as_uuid=True), sa.ForeignKey('learners.id', ondelete='CASCADE'), primary_key=True),
        sa.Column('status', sa.String(16), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.CheckConstraint('follower_id <> followed_id', name='ck_learner_follow_distinct'),
        sa.CheckConstraint("status in ('pending','accepted','declined','cancelled')", name='ck_learner_follow_status'))
    op.create_index('ix_learner_follows_incoming', 'learner_follows', ['followed_id', 'status'])
    op.create_table('learner_follow_notifications',
        sa.Column('id', pg.UUID(as_uuid=True), primary_key=True),
        sa.Column('learner_id', pg.UUID(as_uuid=True), sa.ForeignKey('learners.id', ondelete='CASCADE'), nullable=False),
        sa.Column('actor_id', pg.UUID(as_uuid=True), sa.ForeignKey('learners.id', ondelete='CASCADE'), nullable=False),
        sa.Column('kind', sa.String(16), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column('read_at', sa.DateTime(timezone=True)),
        sa.CheckConstraint("kind in ('follow_request','follow_accepted')", name='ck_follow_notification_kind'))
    op.create_index('ix_learner_follow_notifications_learner_id', 'learner_follow_notifications', ['learner_id'])


def downgrade():
    op.drop_table('learner_follow_notifications')
    op.drop_table('learner_follows')
    op.drop_constraint('uq_learners_profile_key', 'learners', type_='unique')
    op.drop_column('learners', 'profile_key')
