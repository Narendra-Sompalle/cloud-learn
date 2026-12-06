"""Persist practice-bank sources for five-question private challenges."""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql as pg

revision = '0032_practice_quiz_challenges'
down_revision = '0031_course_challenge_search'
branch_labels = None
depends_on = None


def upgrade():
    op.add_column('quiz_challenges', sa.Column('question_set_id', pg.UUID(as_uuid=True), nullable=True))
    op.create_foreign_key('fk_challenge_practice_set', 'quiz_challenges', 'exam_question_sets', ['question_set_id'], ['id'], ondelete='SET NULL')
    op.create_index('uq_quiz_challenges_active_pair_course', 'quiz_challenges', ['pair_key', 'course_id'], unique=True,
        postgresql_where=sa.text("status in ('pending','accepted') and question_set_id is not null"))


def downgrade():
    op.drop_index('uq_quiz_challenges_active_pair_course', table_name='quiz_challenges')
    op.drop_constraint('fk_challenge_practice_set', 'quiz_challenges', type_='foreignkey')
    op.drop_column('quiz_challenges', 'question_set_id')
