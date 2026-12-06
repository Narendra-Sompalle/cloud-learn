"""Private challenger-first drafts and learner-owned in-app notifications."""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql as pg

revision = '0033_sequential_challenges'
down_revision = '0032_practice_quiz_challenges'
branch_labels = None
depends_on = None


def upgrade():
    op.add_column('quiz_challenges', sa.Column('challenger_first', sa.Boolean(), nullable=False, server_default=sa.false()))
    op.add_column('quiz_challenges', sa.Column('sent_at', sa.DateTime(timezone=True)))
    op.execute('UPDATE quiz_challenges SET sent_at = created_at')
    op.drop_constraint('ck_quiz_challenge_status', 'quiz_challenges', type_='check')
    op.create_check_constraint('ck_quiz_challenge_status', 'quiz_challenges', "status in ('draft','pending','accepted','declined','expired','completed')")
    op.drop_index('uq_quiz_challenges_active_pair_course', table_name='quiz_challenges')
    op.create_index('uq_quiz_challenges_active_pair_course', 'quiz_challenges', ['pair_key', 'course_id'], unique=True,
        postgresql_where=sa.text("status in ('draft','pending','accepted') and question_set_id is not null"))
    op.create_table('quiz_challenge_notifications',
        sa.Column('id', pg.UUID(as_uuid=True), primary_key=True),
        sa.Column('learner_id', pg.UUID(as_uuid=True), sa.ForeignKey('learners.id', ondelete='CASCADE'), nullable=False),
        sa.Column('challenge_id', pg.UUID(as_uuid=True), sa.ForeignKey('quiz_challenges.id', ondelete='CASCADE'), nullable=False),
        sa.Column('kind', sa.String(16), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column('read_at', sa.DateTime(timezone=True)),
        sa.UniqueConstraint('learner_id', 'challenge_id', 'kind', name='uq_challenge_notification'),
        sa.CheckConstraint("kind in ('invitation','results')", name='ck_challenge_notification_kind'),
    )
    op.create_index('ix_quiz_challenge_notifications_learner_id', 'quiz_challenge_notifications', ['learner_id'])
    op.execute("""INSERT INTO quiz_challenge_notifications (id, learner_id, challenge_id, kind, created_at)
        SELECT md5(id::text || '-invitation')::uuid, recipient_id, id, 'invitation', created_at
        FROM quiz_challenges WHERE status = 'pending' AND expires_at > now()""")


def downgrade():
    # Stop rather than discard private drafts during a downgrade.
    op.execute("DO $$ BEGIN IF EXISTS (SELECT 1 FROM quiz_challenges WHERE status = 'draft') THEN RAISE EXCEPTION 'Finish or remove private challenge drafts before downgrade'; END IF; END $$")
    op.drop_table('quiz_challenge_notifications')
    op.drop_index('uq_quiz_challenges_active_pair_course', table_name='quiz_challenges')
    op.create_index('uq_quiz_challenges_active_pair_course', 'quiz_challenges', ['pair_key', 'course_id'], unique=True,
        postgresql_where=sa.text("status in ('pending','accepted') and question_set_id is not null"))
    op.drop_constraint('ck_quiz_challenge_status', 'quiz_challenges', type_='check')
    op.create_check_constraint('ck_quiz_challenge_status', 'quiz_challenges', "status in ('pending','accepted','declined','expired','completed')")
    op.drop_column('quiz_challenges', 'sent_at')
    op.drop_column('quiz_challenges', 'challenger_first')
