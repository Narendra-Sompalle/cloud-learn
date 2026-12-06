"""Allow repeat quiz invitations and deduplicate retries of the same send."""
from alembic import op
import sqlalchemy as sa

revision = '0048_challenge_catalog'
down_revision = '0047_separate_active_user_duels'
branch_labels = None
depends_on = None


def indexes(active_only):
    prefix = 'is_active_duel is true and ' if active_only else ''
    for name, columns, predicate in [
        ('uq_quiz_challenges_active_pair_quiz', ['pair_key', 'quiz_id'], "status in ('pending','accepted')"),
        ('uq_quiz_challenges_active_pair_course', ['pair_key', 'course_id', 'is_active_duel'], "status in ('draft','pending','accepted') and question_set_id is not null"),
    ]:
        op.drop_index(name, table_name='quiz_challenges')
        op.create_index(name, 'quiz_challenges', columns, unique=True,
            postgresql_where=sa.text(prefix + predicate), sqlite_where=sa.text(prefix + predicate))


def upgrade():
    op.add_column('quiz_challenges', sa.Column('request_id', sa.Uuid(), nullable=True))
    op.create_index('uq_quiz_challenges_request', 'quiz_challenges', ['challenger_id', 'request_id'], unique=True)
    op.create_index('ix_quiz_challenges_due', 'quiz_challenges', ['expires_at'])
    indexes(True)


def downgrade():
    indexes(False)
    op.drop_index('ix_quiz_challenges_due', table_name='quiz_challenges')
    op.drop_index('uq_quiz_challenges_request', table_name='quiz_challenges')
    op.drop_column('quiz_challenges', 'request_id')
