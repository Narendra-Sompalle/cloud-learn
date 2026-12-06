"""Add live duel question state and active learner presence."""
from alembic import op
import sqlalchemy as sa

revision = '0046_live_quiz_duels'
down_revision = '0045_one_time_starter_xp'
branch_labels = None
depends_on = None


def upgrade():
    op.drop_constraint('ck_challenge_coin_settlement_version', 'challenge_coin_stakes', type_='check')
    op.create_check_constraint('ck_challenge_coin_settlement_version', 'challenge_coin_stakes', 'settlement_version in (1, 2, 3)')
    op.alter_column('challenge_coin_stakes', 'settlement_version', server_default='3')
    op.add_column('challenge_coin_stakes', sa.Column('reserved_amount', sa.Integer(), nullable=False, server_default='50'))
    op.execute('''UPDATE challenge_coin_stakes SET reserved_amount = (SELECT c.question_count * challenge_coin_stakes.coins_per_question
        FROM quiz_challenges c WHERE c.id = challenge_coin_stakes.challenge_id)''')
    op.add_column('quiz_challenge_selections', sa.Column('active_only', sa.Boolean(), nullable=False, server_default=sa.false()))
    op.add_column('quiz_challenges', sa.Column('current_question', sa.Integer(), nullable=False, server_default='0'))
    op.add_column('quiz_challenges', sa.Column('question_started_at', sa.DateTime(timezone=True), nullable=True))
    op.create_table(
        'quiz_challenge_presence',
        sa.Column('learner_id', sa.Uuid(), sa.ForeignKey('learners.id', ondelete='CASCADE'), primary_key=True),
        sa.Column('course_id', sa.String(length=100), sa.ForeignKey('certification_paths.id', ondelete='CASCADE'), primary_key=True),
        sa.Column('last_seen_at', sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index('ix_quiz_challenge_presence_last_seen_at', 'quiz_challenge_presence', ['last_seen_at'])


def downgrade():
    op.drop_column('quiz_challenge_selections', 'active_only')
    op.drop_column('challenge_coin_stakes', 'reserved_amount')
    op.alter_column('challenge_coin_stakes', 'settlement_version', server_default='2')
    op.drop_constraint('ck_challenge_coin_settlement_version', 'challenge_coin_stakes', type_='check')
    op.create_check_constraint('ck_challenge_coin_settlement_version', 'challenge_coin_stakes', 'settlement_version in (1, 2)')
    op.drop_index('ix_quiz_challenge_presence_last_seen_at', table_name='quiz_challenge_presence')
    op.drop_table('quiz_challenge_presence')
    op.drop_column('quiz_challenges', 'question_started_at')
    op.drop_column('quiz_challenges', 'current_question')
