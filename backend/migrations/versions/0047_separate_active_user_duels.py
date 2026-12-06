"""Mark Active Users duels separately from Quick Challenges."""
from alembic import op
import sqlalchemy as sa

revision = '0047_separate_active_user_duels'
down_revision = '0046_live_quiz_duels'
branch_labels = None
depends_on = None


def upgrade():
    op.add_column('quiz_challenges', sa.Column('is_active_duel', sa.Boolean(), nullable=False, server_default=sa.false()))
    # Preserve old Active Users matches where their short-lived active roster
    # selection still identifies the source. Leave other Quick Challenges false.
    op.execute('''UPDATE quiz_challenges AS challenge SET is_active_duel = true
        WHERE challenge.question_started_at IS NOT NULL AND EXISTS (
            SELECT 1 FROM quiz_challenge_selections AS selection
            WHERE selection.challenger_id = challenge.challenger_id
              AND selection.recipient_id = challenge.recipient_id
              AND selection.course_id = challenge.course_id
              AND selection.active_only IS TRUE
              AND selection.expires_at >= challenge.created_at
              AND selection.expires_at <= challenge.created_at + interval '10 minutes'
        )''')
    op.drop_index('uq_quiz_challenges_active_pair_course', table_name='quiz_challenges')
    op.create_index('uq_quiz_challenges_active_pair_course', 'quiz_challenges',
        ['pair_key', 'course_id', 'is_active_duel'], unique=True,
        postgresql_where=sa.text("status in ('draft','pending','accepted') and question_set_id is not null"),
        sqlite_where=sa.text("status in ('draft','pending','accepted') and question_set_id is not null"))


def downgrade():
    op.drop_index('uq_quiz_challenges_active_pair_course', table_name='quiz_challenges')
    op.create_index('uq_quiz_challenges_active_pair_course', 'quiz_challenges',
        ['pair_key', 'course_id'], unique=True,
        postgresql_where=sa.text("status in ('draft','pending','accepted') and question_set_id is not null"),
        sqlite_where=sa.text("status in ('draft','pending','accepted') and question_set_id is not null"))
    op.drop_column('quiz_challenges', 'is_active_duel')
