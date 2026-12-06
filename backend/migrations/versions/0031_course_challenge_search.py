"""Scope private challenges and name-search selections to an enrolled course."""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql as pg

revision = '0031_course_challenge_search'
down_revision = '0030_private_quiz_challenges'
branch_labels = None
depends_on = None


def upgrade():
    op.add_column('learner_paths', sa.Column('challenge_label', sa.String(16), nullable=True))
    op.execute(sa.text("UPDATE learner_paths SET challenge_label = upper(substr(md5(random()::text || learner_id::text || path_id), 1, 12)) WHERE challenge_label IS NULL"))
    op.alter_column('learner_paths', 'challenge_label', nullable=False)
    op.create_unique_constraint('uq_enrollment_challenge_label', 'learner_paths', ['path_id', 'challenge_label'])
    op.add_column('quiz_challenges', sa.Column('course_id', sa.Text(), nullable=True))
    op.add_column('quiz_challenges', sa.Column('course_name', sa.Text(), nullable=False, server_default=''))
    op.create_foreign_key('fk_challenge_course', 'quiz_challenges', 'certification_paths', ['course_id'], ['id'], ondelete='SET NULL')
    # Associate legacy invitations only when one enrolled course is unambiguous.
    op.execute(sa.text("""
        WITH candidates AS (
            SELECT c.id, min(p.id) AS course_id, min(p.name) AS course_name
            FROM quiz_challenges c JOIN quizzes q ON q.id = c.quiz_id
            JOIN path_topics pt ON pt.topic_id = q.topic_id
            JOIN certification_paths p ON p.id = pt.path_id AND p.is_published
            JOIN learner_paths a ON a.path_id = p.id AND a.learner_id = c.challenger_id AND a.status = 'in_progress'
            JOIN learner_paths b ON b.path_id = p.id AND b.learner_id = c.recipient_id AND b.status = 'in_progress'
            GROUP BY c.id HAVING count(*) = 1
        ) UPDATE quiz_challenges c SET course_id = x.course_id, course_name = x.course_name
          FROM candidates x WHERE x.id = c.id
    """))
    op.create_table('quiz_challenge_selections',
        sa.Column('token_hash', sa.String(64), primary_key=True),
        sa.Column('challenger_id', pg.UUID(as_uuid=True), sa.ForeignKey('learners.id', ondelete='CASCADE'), nullable=False),
        sa.Column('recipient_id', pg.UUID(as_uuid=True), sa.ForeignKey('learners.id', ondelete='CASCADE'), nullable=False),
        sa.Column('course_id', sa.Text(), sa.ForeignKey('certification_paths.id', ondelete='CASCADE'), nullable=False),
        sa.Column('expires_at', sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index('ix_quiz_challenge_selections_expires_at', 'quiz_challenge_selections', ['expires_at'])


def downgrade():
    op.drop_table('quiz_challenge_selections')
    op.drop_constraint('fk_challenge_course', 'quiz_challenges', type_='foreignkey')
    op.drop_column('quiz_challenges', 'course_name')
    op.drop_column('quiz_challenges', 'course_id')
    op.drop_constraint('uq_enrollment_challenge_label', 'learner_paths', type_='unique')
    op.drop_column('learner_paths', 'challenge_label')
