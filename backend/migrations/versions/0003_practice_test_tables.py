"""Add certification exams and practice-test persistence."""

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql


revision = "0003_practice_test_tables"
down_revision = "0002_optional_credential_url"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "certification_exams",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("provider_id", sa.Text(), nullable=False),
        sa.Column("exam_code", sa.String(length=120), nullable=False),
        sa.Column("name", sa.Text(), nullable=False),
        sa.Column("level", sa.String(length=80), nullable=False),
        sa.Column("availability", sa.String(length=20), server_default="available", nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.ForeignKeyConstraint(
            ["provider_id"], ["providers.id"], ondelete="RESTRICT", name="fk_certification_exams_provider_id_providers"
        ),
        sa.UniqueConstraint("provider_id", "exam_code", name="uq_cert_exam_provider_code"),
        sa.CheckConstraint("length(trim(exam_code)) > 0", name="ck_cert_exam_code_nonempty"),
        sa.CheckConstraint("length(trim(name)) > 0", name="ck_cert_exam_name_nonempty"),
        sa.CheckConstraint("length(trim(level)) > 0", name="ck_cert_exam_level_nonempty"),
        sa.CheckConstraint(
            "availability in ('available','unavailable','retiring','retired')",
            name="ck_cert_exam_availability",
        ),
    )
    op.create_index(
        "ix_certification_exams_provider_availability",
        "certification_exams",
        ["provider_id", "availability"],
    )

    op.create_table(
        "exam_question_sets",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("exam_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("status", sa.String(length=20), server_default="draft", nullable=False),
        sa.Column("source", sa.String(length=20), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("published_at", sa.DateTime(timezone=True)),
        sa.ForeignKeyConstraint(
            ["exam_id"], ["certification_exams.id"], ondelete="RESTRICT", name="fk_exam_question_sets_exam_id_certification_exams"
        ),
        sa.UniqueConstraint("exam_id", "version", name="uq_exam_question_sets_exam_version"),
        sa.UniqueConstraint("id", "exam_id", name="uq_exam_question_sets_id_exam"),
        sa.CheckConstraint("version > 0", name="ck_exam_question_sets_version_positive"),
        sa.CheckConstraint(
            "status in ('draft','reviewed','published','archived')",
            name="ck_exam_question_sets_status",
        ),
        sa.CheckConstraint(
            "source in ('synthetic','agent','curated')",
            name="ck_exam_question_sets_source",
        ),
    )
    op.create_index(
        "ix_exam_question_sets_exam_status", "exam_question_sets", ["exam_id", "status"]
    )

    op.create_table(
        "exam_questions",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("question_set_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("topic_id", sa.Text(), nullable=False),
        sa.Column("position", sa.Integer(), nullable=False),
        sa.Column("prompt", sa.Text(), nullable=False),
        sa.Column("explanation", sa.Text(), nullable=False),
        sa.Column("concept", sa.Text(), nullable=False),
        sa.Column("difficulty", sa.String(length=20), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.ForeignKeyConstraint(
            ["question_set_id"], ["exam_question_sets.id"], ondelete="CASCADE", name="fk_exam_questions_question_set_id_exam_question_sets"
        ),
        sa.ForeignKeyConstraint(
            ["topic_id"], ["topics.id"], ondelete="RESTRICT", name="fk_exam_questions_topic_id_topics"
        ),
        sa.UniqueConstraint("question_set_id", "position", name="uq_exam_questions_set_position"),
        sa.UniqueConstraint("id", "question_set_id", name="uq_exam_questions_id_set"),
        sa.CheckConstraint("position >= 0", name="ck_exam_questions_position_nonnegative"),
        sa.CheckConstraint("length(trim(prompt)) > 0", name="ck_exam_questions_prompt_nonempty"),
        sa.CheckConstraint("length(trim(explanation)) > 0", name="ck_exam_questions_explanation_nonempty"),
        sa.CheckConstraint("length(trim(concept)) > 0", name="ck_exam_questions_concept_nonempty"),
        sa.CheckConstraint("difficulty in ('easy','medium','hard')", name="ck_exam_questions_difficulty"),
    )
    op.create_index(
        "ix_exam_questions_topic_set_position",
        "exam_questions",
        ["topic_id", "question_set_id", "position"],
    )

    op.create_table(
        "exam_question_options",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("question_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("option_text", sa.Text(), nullable=False),
        sa.Column("position", sa.Integer(), nullable=False),
        sa.Column("is_correct", sa.Boolean(), nullable=False),
        sa.ForeignKeyConstraint(
            ["question_id"], ["exam_questions.id"], ondelete="CASCADE", name="fk_exam_question_options_question_id_exam_questions"
        ),
        sa.UniqueConstraint("question_id", "position", name="uq_exam_question_options_position"),
        sa.UniqueConstraint("question_id", "option_text", name="uq_exam_question_options_text"),
        sa.UniqueConstraint("id", "question_id", name="uq_exam_question_options_id_question"),
        sa.CheckConstraint("position >= 0", name="ck_exam_question_options_position_nonnegative"),
        sa.CheckConstraint("length(trim(option_text)) > 0", name="ck_exam_question_options_text_nonempty"),
    )
    op.create_index(
        "uq_exam_question_options_one_correct",
        "exam_question_options",
        ["question_id"],
        unique=True,
        postgresql_where=sa.text("is_correct"),
    )

    op.create_table(
        "practice_test_attempts",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("learner_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("mode", sa.String(length=16), nullable=False),
        sa.Column("learning_path_id", sa.Text()),
        sa.Column("exam_id", postgresql.UUID(as_uuid=True)),
        sa.Column("question_set_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("score", sa.Integer()),
        sa.Column("total_questions", sa.Integer(), nullable=False),
        sa.Column("status", sa.String(length=20), server_default="in_progress", nullable=False),
        sa.Column("started_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("completed_at", sa.DateTime(timezone=True)),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.ForeignKeyConstraint(
            ["learner_id"], ["learners.id"], ondelete="CASCADE", name="fk_practice_attempts_learner_id_learners"
        ),
        sa.ForeignKeyConstraint(
            ["learning_path_id"], ["certification_paths.id"], ondelete="RESTRICT", name="fk_practice_attempt_path"
        ),
        sa.ForeignKeyConstraint(
            ["learner_id", "learning_path_id"],
            ["learner_paths.learner_id", "learner_paths.path_id"],
            ondelete="RESTRICT",
            name="fk_practice_attempt_started_path",
        ),
        sa.ForeignKeyConstraint(
            ["exam_id"], ["certification_exams.id"], ondelete="RESTRICT", name="fk_practice_attempt_exam"
        ),
        sa.ForeignKeyConstraint(
            ["question_set_id"], ["exam_question_sets.id"], ondelete="RESTRICT", name="fk_practice_attempt_question_set"
        ),
        sa.ForeignKeyConstraint(
            ["question_set_id", "exam_id"],
            ["exam_question_sets.id", "exam_question_sets.exam_id"],
            ondelete="RESTRICT",
            name="fk_practice_attempt_question_set_exam",
        ),
        sa.UniqueConstraint("id", "question_set_id", name="uq_practice_attempts_id_set"),
        sa.CheckConstraint("mode in ('learning','exam')", name="ck_practice_attempts_mode"),
        sa.CheckConstraint(
            "(mode = 'learning' AND learning_path_id IS NOT NULL AND exam_id IS NULL) OR "
            "(mode = 'exam' AND learning_path_id IS NULL AND exam_id IS NOT NULL)",
            name="ck_practice_attempts_mode_selection",
        ),
        sa.CheckConstraint("total_questions > 0", name="ck_practice_attempts_total_positive"),
        sa.CheckConstraint(
            "score IS NULL OR (score >= 0 AND score <= total_questions)",
            name="ck_practice_attempts_score_range",
        ),
        sa.CheckConstraint(
            "status in ('in_progress','completed','abandoned')",
            name="ck_practice_attempts_status",
        ),
        sa.CheckConstraint(
            "completed_at IS NULL OR completed_at >= started_at",
            name="ck_practice_attempts_completion_time",
        ),
    )
    op.create_index(
        "ix_practice_attempts_learner_started",
        "practice_test_attempts",
        ["learner_id", "started_at"],
    )
    op.create_index(
        "ix_practice_attempts_exam_status", "practice_test_attempts", ["exam_id", "status"]
    )
    op.create_index(
        "ix_practice_attempts_path_status",
        "practice_test_attempts",
        ["learning_path_id", "status"],
    )

    op.create_table(
        "practice_test_attempt_answers",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("attempt_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("question_set_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("question_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("selected_option_id", postgresql.UUID(as_uuid=True)),
        sa.Column("is_correct", sa.Boolean()),
        sa.Column(
            "answer_snapshot",
            postgresql.JSONB(astext_type=sa.Text()),
            server_default=sa.text("'{}'::jsonb"),
            nullable=False,
        ),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.ForeignKeyConstraint(
            ["attempt_id", "question_set_id"],
            ["practice_test_attempts.id", "practice_test_attempts.question_set_id"],
            ondelete="CASCADE",
            name="fk_practice_attempt_answers_attempt_set",
        ),
        sa.ForeignKeyConstraint(
            ["question_id", "question_set_id"],
            ["exam_questions.id", "exam_questions.question_set_id"],
            ondelete="RESTRICT",
            name="fk_practice_attempt_answers_question_set",
        ),
        sa.ForeignKeyConstraint(
            ["selected_option_id", "question_id"],
            ["exam_question_options.id", "exam_question_options.question_id"],
            ondelete="RESTRICT",
            name="fk_practice_attempt_answers_selected_option",
        ),
        sa.UniqueConstraint("attempt_id", "question_id", name="uq_practice_attempt_answers_question"),
        sa.CheckConstraint(
            "(selected_option_id IS NULL AND is_correct IS NULL) OR "
            "(selected_option_id IS NOT NULL AND is_correct IS NOT NULL)",
            name="ck_practice_attempt_answers_selection",
        ),
        sa.CheckConstraint(
            "jsonb_typeof(answer_snapshot) = 'object'",
            name="ck_practice_attempt_answers_snapshot_object",
        ),
    )
    op.create_index(
        "ix_practice_attempt_answers_question",
        "practice_test_attempt_answers",
        ["question_id"],
    )


def downgrade() -> None:
    op.drop_index("ix_practice_attempt_answers_question", table_name="practice_test_attempt_answers")
    op.drop_table("practice_test_attempt_answers")
    op.drop_index("ix_practice_attempts_path_status", table_name="practice_test_attempts")
    op.drop_index("ix_practice_attempts_exam_status", table_name="practice_test_attempts")
    op.drop_index("ix_practice_attempts_learner_started", table_name="practice_test_attempts")
    op.drop_table("practice_test_attempts")
    op.drop_index("uq_exam_question_options_one_correct", table_name="exam_question_options")
    op.drop_table("exam_question_options")
    op.drop_index("ix_exam_questions_topic_set_position", table_name="exam_questions")
    op.drop_table("exam_questions")
    op.drop_index("ix_exam_question_sets_exam_status", table_name="exam_question_sets")
    op.drop_table("exam_question_sets")
    op.drop_index("ix_certification_exams_provider_availability", table_name="certification_exams")
    op.drop_table("certification_exams")
