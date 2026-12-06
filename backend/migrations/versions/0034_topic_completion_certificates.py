"""Issue course certificates from completed topic quizzes without a final exam."""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql as pg

revision = '0034_topic_completion_certs'
down_revision = '0033_sequential_challenges'
branch_labels = None
depends_on = None


def upgrade():
    op.alter_column('learner_certificates', 'bank_id', existing_type=pg.UUID(), nullable=True)
    op.alter_column('learner_certificates', 'final_exam_attempt_id', existing_type=pg.UUID(), nullable=True)
    op.add_column('learner_certificates', sa.Column('completion_source', sa.String(20), nullable=False, server_default='final_exam'))
    op.create_check_constraint('ck_certificate_completion_source', 'learner_certificates',
        "(completion_source = 'final_exam' and bank_id is not null and final_exam_attempt_id is not null) or "
        "(completion_source = 'topic_quizzes' and bank_id is null and final_exam_attempt_id is null)")
    op.create_index('uq_topic_completion_certificate', 'learner_certificates', ['learner_id', 'path_id'],
        unique=True, postgresql_where=sa.text("completion_source = 'topic_quizzes'"))


def downgrade():
    op.execute("DO $$ BEGIN IF EXISTS (SELECT 1 FROM learner_certificates WHERE completion_source = 'topic_quizzes') THEN RAISE EXCEPTION 'Topic completion certificates must be retained; downgrade cannot remove their source'; END IF; END $$")
    op.drop_index('uq_topic_completion_certificate', table_name='learner_certificates')
    op.drop_constraint('ck_certificate_completion_source', 'learner_certificates', type_='check')
    op.drop_column('learner_certificates', 'completion_source')
    op.alter_column('learner_certificates', 'final_exam_attempt_id', existing_type=pg.UUID(), nullable=False)
    op.alter_column('learner_certificates', 'bank_id', existing_type=pg.UUID(), nullable=False)
