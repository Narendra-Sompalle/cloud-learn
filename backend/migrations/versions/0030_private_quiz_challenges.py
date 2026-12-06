"""Private topic quiz challenges, request blocks, and search throttling."""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql as pg

revision = '0030_private_quiz_challenges'
down_revision = '0029_increase_ai_token_allowance'
branch_labels = None
depends_on = None


def upgrade():
    op.create_table('quiz_challenges',
        sa.Column('id', pg.UUID(as_uuid=True), primary_key=True),
        sa.Column('challenger_id', pg.UUID(as_uuid=True), sa.ForeignKey('learners.id', ondelete='CASCADE'), nullable=False),
        sa.Column('recipient_id', pg.UUID(as_uuid=True), sa.ForeignKey('learners.id', ondelete='CASCADE'), nullable=False),
        sa.Column('pair_key', sa.String(73), nullable=False),
        sa.Column('quiz_id', pg.UUID(as_uuid=True), sa.ForeignKey('quizzes.id', ondelete='SET NULL')),
        sa.Column('quiz_title', sa.Text(), nullable=False), sa.Column('topic_title', sa.Text(), nullable=False),
        sa.Column('question_count', sa.Integer(), nullable=False), sa.Column('snapshot', pg.JSONB(), nullable=False),
        sa.Column('status', sa.String(16), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column('expires_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('accepted_at', sa.DateTime(timezone=True)),
        sa.Column('challenger_submitted_at', sa.DateTime(timezone=True)), sa.Column('recipient_submitted_at', sa.DateTime(timezone=True)),
        sa.Column('challenger_answers', pg.JSONB()), sa.Column('recipient_answers', pg.JSONB()),
        sa.Column('challenger_score', sa.Integer()), sa.Column('recipient_score', sa.Integer()),
        sa.CheckConstraint('challenger_id <> recipient_id', name='ck_quiz_challenge_distinct_learners'),
        sa.CheckConstraint("status in ('pending','accepted','declined','expired','completed')", name='ck_quiz_challenge_status'),
        sa.CheckConstraint('question_count in (5,10)', name='ck_quiz_challenge_count'),
        sa.CheckConstraint('challenger_score is null or (challenger_score >= 0 and challenger_score <= question_count)'),
        sa.CheckConstraint('recipient_score is null or (recipient_score >= 0 and recipient_score <= question_count)'),
    )
    op.create_index('ix_quiz_challenges_challenger', 'quiz_challenges', ['challenger_id', 'created_at'])
    op.create_index('ix_quiz_challenges_recipient', 'quiz_challenges', ['recipient_id', 'created_at'])
    op.create_index('uq_quiz_challenges_active_pair_quiz', 'quiz_challenges', ['pair_key', 'quiz_id'], unique=True, postgresql_where=sa.text("status in ('pending','accepted')"))
    op.create_table('quiz_challenge_blocks',
        sa.Column('blocker_id', pg.UUID(as_uuid=True), sa.ForeignKey('learners.id', ondelete='CASCADE'), primary_key=True),
        sa.Column('blocked_id', pg.UUID(as_uuid=True), sa.ForeignKey('learners.id', ondelete='CASCADE'), primary_key=True),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.CheckConstraint('blocker_id <> blocked_id'),
    )
    op.create_table('quiz_challenge_search_limits',
        sa.Column('learner_id', pg.UUID(as_uuid=True), sa.ForeignKey('learners.id', ondelete='CASCADE'), primary_key=True),
        sa.Column('window_start', sa.DateTime(timezone=True), nullable=False),
        sa.Column('requests', sa.Integer(), nullable=False),
    )


def downgrade():
    op.drop_table('quiz_challenge_search_limits')
    op.drop_table('quiz_challenge_blocks')
    op.drop_table('quiz_challenges')
