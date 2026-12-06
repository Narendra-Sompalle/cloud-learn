"""Add exam domains and persisted learner readiness assessments."""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "0027_readiness_assessments"
down_revision = "0026_multiple_correct_options"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("exam_questions", sa.Column("domain", sa.String(length=200), nullable=True))
    op.create_table(
        "readiness_assessments",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("learner_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("path_id", sa.Text(), nullable=False),
        sa.Column("question_set_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("question_ids", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("responses", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("report", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("status", sa.String(length=20), server_default="in_progress", nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True),
        sa.ForeignKeyConstraint(["learner_id"], ["learners.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["path_id"], ["certification_paths.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["question_set_id"], ["exam_question_sets.id"], ondelete="RESTRICT"),
        sa.PrimaryKeyConstraint("id"),
        sa.CheckConstraint("status in ('in_progress','completed')", name="ck_readiness_assessment_status"),
    )
    op.create_index("ix_readiness_assessments_learner_path", "readiness_assessments", ["learner_id", "path_id", "created_at"])


def downgrade():
    op.drop_index("ix_readiness_assessments_learner_path", table_name="readiness_assessments")
    op.drop_table("readiness_assessments")
    op.drop_column("exam_questions", "domain")
