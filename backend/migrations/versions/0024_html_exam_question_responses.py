"""Allow saved responses for HTML-based interactive exam questions."""
from alembic import op


revision = "0024_html_exam_responses"
down_revision = "0023_topic_video_media"
branch_labels = None
depends_on = None


def upgrade():
    op.drop_constraint(
        "ck_practice_attempt_answers_selection",
        "practice_test_attempt_answers",
        type_="check",
    )
    op.create_check_constraint(
        "ck_practice_attempt_answers_selection",
        "practice_test_attempt_answers",
        "(selected_option_id IS NULL AND is_correct IS NULL AND NOT (answer_snapshot ? 'submitted_response')) OR "
        "(selected_option_id IS NULL AND is_correct IS NOT NULL AND answer_snapshot ? 'submitted_response') OR "
        "(selected_option_id IS NOT NULL AND is_correct IS NOT NULL)",
    )


def downgrade():
    op.drop_constraint(
        "ck_practice_attempt_answers_selection",
        "practice_test_attempt_answers",
        type_="check",
    )
    op.create_check_constraint(
        "ck_practice_attempt_answers_selection",
        "practice_test_attempt_answers",
        "(selected_option_id IS NULL AND is_correct IS NULL) OR "
        "(selected_option_id IS NOT NULL AND is_correct IS NOT NULL)",
    )
