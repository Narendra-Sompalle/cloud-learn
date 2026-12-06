"""Allow multiple correct options for multi-select exam questions."""
from alembic import op
from sqlalchemy import text


revision = "0026_multiple_correct_options"
down_revision = "0025_dropdown_exam_type"
branch_labels = None
depends_on = None


def upgrade():
    op.drop_index("uq_exam_question_options_one_correct", table_name="exam_question_options")
    op.create_index(
        "ix_exam_question_options_correct",
        "exam_question_options",
        ["question_id"],
        unique=False,
        postgresql_where=text("is_correct"),
    )


def downgrade():
    op.drop_index("ix_exam_question_options_correct", table_name="exam_question_options")
    op.create_index(
        "uq_exam_question_options_one_correct",
        "exam_question_options",
        ["question_id"],
        unique=True,
        postgresql_where=text("is_correct"),
    )
