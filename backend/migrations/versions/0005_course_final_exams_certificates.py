"""Add course final-exam attempts, banks, answers, and certificates."""

from pathlib import Path

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "0005_course_final_certs"
down_revision = "0004_learner_activity_indexes"
branch_labels = None
depends_on = None

TABLES = (
    "path_final_exam_banks",
    "course_final_exam_attempts",
    "course_final_exam_answers",
    "learner_certificates",
)


def upgrade():
    schema = Path(__file__).with_name("0005_final_exam_tables.sql").read_text(encoding="utf-8")
    for statement in schema.split(";"):
        if statement.strip():
            op.execute(statement)
    # Freeze this revision's original certificate schema. Later revisions add
    # expiry so fresh installs and already-upgraded databases follow the same path.
    op.create_table(
        "learner_certificates",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("learner_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("path_id", sa.Text(), nullable=False),
        sa.Column("bank_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("final_exam_attempt_id", postgresql.UUID(as_uuid=True), nullable=False, unique=True),
        sa.Column("course_version", sa.Integer(), nullable=False),
        sa.Column("learner_name_snapshot", sa.Text(), nullable=False),
        sa.Column("course_title_snapshot", sa.Text(), nullable=False),
        sa.Column("provider_name_snapshot", sa.Text(), nullable=False),
        sa.Column("score", sa.Integer(), nullable=False),
        sa.Column("total_questions", sa.Integer(), nullable=False),
        sa.Column("score_percentage", sa.Numeric(5, 2), nullable=False),
        sa.Column("pass_threshold", sa.Integer(), nullable=False),
        sa.Column("certificate_number", sa.String(80), nullable=False, unique=True),
        sa.Column("issued_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("status", sa.String(20), server_default="issued", nullable=False),
        sa.Column("storage_key", sa.Text(), nullable=False, unique=True),
        sa.Column("public_url", sa.Text()),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.ForeignKeyConstraint(["learner_id"], ["learners.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["path_id"], ["certification_paths.id"], ondelete="RESTRICT"),
        sa.ForeignKeyConstraint(["bank_id"], ["path_final_exam_banks.id"], ondelete="RESTRICT"),
        sa.ForeignKeyConstraint(["final_exam_attempt_id"], ["course_final_exam_attempts.id"], ondelete="RESTRICT"),
        sa.UniqueConstraint("learner_id", "path_id", "bank_id", name="uq_learner_certificate_course_version"),
        sa.CheckConstraint("course_version > 0", name="ck_certificate_course_version"),
        sa.CheckConstraint("total_questions > 0 and score >= 0 and score <= total_questions", name="ck_certificate_score_range"),
        sa.CheckConstraint("score_percentage between 0 and 100", name="ck_certificate_score_percentage"),
        sa.CheckConstraint("pass_threshold between 1 and 100", name="ck_certificate_pass_threshold"),
        sa.CheckConstraint("status in ('issued','revoked')", name="ck_certificate_status"),
    )
    op.create_index(
        "ix_learner_certificates_learner_issued", "learner_certificates",
        ["learner_id", "issued_at"],
    )


def downgrade():
    op.drop_index("ix_learner_certificates_learner_issued", table_name="learner_certificates")
    op.drop_table("learner_certificates")
    for name in reversed(TABLES[:-1]):
        op.drop_table(name)
