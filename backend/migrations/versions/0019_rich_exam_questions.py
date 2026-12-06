"""Add structured, provenance-aware exam questions for imported banks."""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "0019_rich_exam_questions"
down_revision = "0018_learner_profile_flows"
branch_labels = None
depends_on = None


def upgrade():
    op.drop_constraint("ck_exam_questions_explanation_nonempty", "exam_questions", type_="check")
    op.alter_column("exam_questions", "topic_id", existing_type=sa.Text(), nullable=True)
    op.alter_column("exam_questions", "explanation", existing_type=sa.Text(), nullable=True)
    op.add_column("exam_questions", sa.Column("question_type", sa.String(32), nullable=False, server_default="single_choice"))
    op.add_column("exam_questions", sa.Column("instructions", sa.Text()))
    op.add_column("exam_questions", sa.Column("note", sa.Text()))
    op.add_column("exam_questions", sa.Column("content_json", postgresql.JSONB(), nullable=False, server_default=sa.text("'{}'::jsonb")))
    op.add_column("exam_questions", sa.Column("answer_key_json", postgresql.JSONB(), nullable=False, server_default=sa.text("'{}'::jsonb")))
    op.add_column("exam_questions", sa.Column("source_document", sa.String(255)))
    op.add_column("exam_questions", sa.Column("source_page", sa.Integer()))
    op.add_column("exam_questions", sa.Column("source_question_number", sa.Integer()))
    op.add_column("exam_questions", sa.Column("status", sa.String(20), nullable=False, server_default="published"))
    op.create_check_constraint("ck_exam_questions_status", "exam_questions", "status in ('draft','published')")
    op.create_check_constraint("ck_exam_questions_type", "exam_questions", "question_type in ('single_choice','multiple_select','yes_no_statements','drag_drop_match','drag_drop_workflow','image_choice','hotspot')")
    op.create_check_constraint("ck_exam_questions_source_page", "exam_questions", "source_page is null or source_page > 0")
    op.create_check_constraint("ck_exam_questions_source_number", "exam_questions", "source_question_number is null or source_question_number > 0")
    op.create_unique_constraint("uq_exam_question_source_identity", "exam_questions", ["question_set_id", "source_document", "source_question_number"])
    op.create_index("ix_exam_questions_set_status_position", "exam_questions", ["question_set_id", "status", "position"])


def downgrade():
    op.drop_index("ix_exam_questions_set_status_position", table_name="exam_questions")
    op.drop_constraint("uq_exam_question_source_identity", "exam_questions", type_="unique")
    op.drop_constraint("ck_exam_questions_source_number", "exam_questions", type_="check")
    op.drop_constraint("ck_exam_questions_source_page", "exam_questions", type_="check")
    op.drop_constraint("ck_exam_questions_type", "exam_questions", type_="check")
    op.drop_constraint("ck_exam_questions_status", "exam_questions", type_="check")
    for name in ("status", "source_question_number", "source_page", "source_document", "answer_key_json", "content_json", "note", "instructions", "question_type"):
        op.drop_column("exam_questions", name)
    op.alter_column("exam_questions", "explanation", existing_type=sa.Text(), nullable=False)
    op.alter_column("exam_questions", "topic_id", existing_type=sa.Text(), nullable=False)
    op.create_check_constraint("ck_exam_questions_explanation_nonempty", "exam_questions", "length(trim(explanation)) > 0")
