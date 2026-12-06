"""Persist learner mistakes without merging quiz and exam attempts."""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "0028_learner_mistakes"
down_revision = "0027_readiness_assessments"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "learner_mistakes",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("learner_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("source", sa.String(20), nullable=False),
        sa.Column("source_attempt_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("source_context_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("source_question_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("path_id", sa.Text(), nullable=True),
        sa.Column("topic_id", sa.Text(), nullable=True),
        sa.Column("snapshot", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("attempt_history", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("status", sa.String(20), server_default="needs_review", nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.ForeignKeyConstraint(["learner_id"], ["learners.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["path_id"], ["certification_paths.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["topic_id"], ["topics.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("learner_id", "source", "source_question_id", name="uq_learner_mistake_source_question"),
        sa.CheckConstraint("source in ('topic_quiz','practice_exam')", name="ck_learner_mistakes_source"),
        sa.CheckConstraint("status in ('needs_review','reviewed','mastered')", name="ck_learner_mistakes_status"),
    )
    op.create_index("ix_learner_mistakes_learner_status", "learner_mistakes", ["learner_id", "status"])


def downgrade():
    op.drop_index("ix_learner_mistakes_learner_status", table_name="learner_mistakes")
    op.drop_table("learner_mistakes")
