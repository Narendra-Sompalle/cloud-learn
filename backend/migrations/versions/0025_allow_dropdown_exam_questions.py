"""Allow dropdown questions in published practice exam banks."""
from alembic import op


revision = "0025_dropdown_exam_type"
down_revision = "0024_html_exam_responses"
branch_labels = None
depends_on = None


def upgrade():
    op.drop_constraint("ck_exam_questions_type", "exam_questions", type_="check")
    op.create_check_constraint(
        "ck_exam_questions_type",
        "exam_questions",
        "question_type in ('single_choice','multiple_select','yes_no_statements','dropdown','drag_drop_match','drag_drop_workflow','image_choice','hotspot')",
    )


def downgrade():
    op.drop_constraint("ck_exam_questions_type", "exam_questions", type_="check")
    op.create_check_constraint(
        "ck_exam_questions_type",
        "exam_questions",
        "question_type in ('single_choice','multiple_select','yes_no_statements','drag_drop_match','drag_drop_workflow','image_choice','hotspot')",
    )
