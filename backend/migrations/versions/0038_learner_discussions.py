"""Community Q&A, answer threads, tags and authenticated helpful votes."""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql as pg

revision = '0038_learner_discussions'
down_revision = '0037_challenge_winner_rewards'
branch_labels = None
depends_on = None


def post_columns():
    return [sa.Column('id', pg.UUID(as_uuid=True), primary_key=True),
        sa.Column('author_id', pg.UUID(as_uuid=True), sa.ForeignKey('learners.id', ondelete='SET NULL')),
        sa.Column('body', sa.Text(), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column('updated_at', sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column('deleted_at', sa.DateTime(timezone=True))]


def upgrade():
    op.create_table('discussion_questions', *post_columns(),
        sa.Column('course_id', sa.String(), sa.ForeignKey('certification_paths.id', ondelete='SET NULL')),
        sa.Column('title', sa.String(200), nullable=False))
    op.create_index('ix_discussion_questions_created', 'discussion_questions', ['created_at'])
    op.create_index('ix_discussion_questions_author_created', 'discussion_questions', ['author_id', 'created_at'])
    op.create_table('discussion_answers', *post_columns(),
        sa.Column('question_id', pg.UUID(as_uuid=True), sa.ForeignKey('discussion_questions.id', ondelete='CASCADE'), nullable=False))
    op.create_index('ix_discussion_answers_question_created', 'discussion_answers', ['question_id', 'created_at'])
    op.create_index('ix_discussion_answers_author_created', 'discussion_answers', ['author_id', 'created_at'])
    op.create_table('discussion_tags',
        sa.Column('question_id', pg.UUID(as_uuid=True), sa.ForeignKey('discussion_questions.id', ondelete='CASCADE'), primary_key=True),
        sa.Column('tag', sa.String(30), primary_key=True))
    op.create_index('ix_discussion_tags_tag', 'discussion_tags', ['tag'])
    for name, target, table in [('question', 'question_id', 'discussion_questions'), ('answer', 'answer_id', 'discussion_answers')]:
        op.create_table(f'discussion_{name}_votes',
            sa.Column(target, pg.UUID(as_uuid=True), sa.ForeignKey(f'{table}.id', ondelete='CASCADE'), primary_key=True),
            sa.Column('learner_id', pg.UUID(as_uuid=True), sa.ForeignKey('learners.id', ondelete='CASCADE'), primary_key=True))


def downgrade():
    op.drop_table('discussion_answer_votes')
    op.drop_table('discussion_question_votes')
    op.drop_table('discussion_tags')
    op.drop_table('discussion_answers')
    op.drop_table('discussion_questions')
