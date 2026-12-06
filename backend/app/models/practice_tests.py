"""Database-backed certification exam question sets and practice attempts."""

import uuid
from datetime import datetime

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database.base import Base
from app.models.base import created, uid, updated


class CertificationExam(Base):
    __tablename__ = "certification_exams"

    id = uid()
    provider_id: Mapped[str] = mapped_column(
        ForeignKey("providers.id", ondelete="RESTRICT"), nullable=False
    )
    # Google Cloud publishes exam names without numeric exam codes. catalog_key
    # is the stable provider-scoped identifier; exam_code is nullable where the
    # provider has not published one.
    exam_code: Mapped[str | None] = mapped_column(String(120), nullable=True)
    catalog_key: Mapped[str] = mapped_column(
        String(160), nullable=False, default=lambda: uuid.uuid4().hex
    )
    name: Mapped[str] = mapped_column(Text, nullable=False)
    level: Mapped[str] = mapped_column(String(80), nullable=False)
    availability: Mapped[str] = mapped_column(
        String(20), nullable=False, default="available", server_default="available"
    )
    created_at = created()
    updated_at = updated()

    __table_args__ = (
        UniqueConstraint("provider_id", "exam_code", name="uq_cert_exam_provider_code"),
        UniqueConstraint("provider_id", "catalog_key", name="uq_cert_exam_provider_catalog_key"),
        CheckConstraint("exam_code is null or length(trim(exam_code)) > 0", name="ck_cert_exam_code_nonempty"),
        CheckConstraint("length(trim(name)) > 0", name="ck_cert_exam_name_nonempty"),
        CheckConstraint("length(trim(level)) > 0", name="ck_cert_exam_level_nonempty"),
        CheckConstraint(
            "availability in ('available','unavailable','retiring','retired')",
            name="ck_cert_exam_availability",
        ),
        Index("ix_certification_exams_provider_availability", "provider_id", "availability"),
    )

    provider = relationship("Provider", back_populates="certification_exams")
    question_sets = relationship(
        "ExamQuestionSet", back_populates="exam", order_by="ExamQuestionSet.version"
    )
    attempts = relationship(
        "PracticeTestAttempt",
        back_populates="exam",
        foreign_keys="PracticeTestAttempt.exam_id",
    )


class ExamQuestionSet(Base):
    __tablename__ = "exam_question_sets"

    id = uid()
    exam_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("certification_exams.id", ondelete="RESTRICT"), nullable=False
    )
    version: Mapped[int] = mapped_column(Integer, nullable=False)
    status: Mapped[str] = mapped_column(
        String(20), nullable=False, default="draft", server_default="draft"
    )
    source: Mapped[str] = mapped_column(String(20), nullable=False)
    created_at = created()
    published_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    __table_args__ = (
        UniqueConstraint("exam_id", "version", name="uq_exam_question_sets_exam_version"),
        UniqueConstraint("id", "exam_id", name="uq_exam_question_sets_id_exam"),
        CheckConstraint("version > 0", name="ck_exam_question_sets_version_positive"),
        CheckConstraint(
            "status in ('draft','reviewed','published','archived')",
            name="ck_exam_question_sets_status",
        ),
        CheckConstraint(
            "source in ('synthetic','agent','curated')",
            name="ck_exam_question_sets_source",
        ),
        Index("ix_exam_question_sets_exam_status", "exam_id", "status"),
    )

    exam = relationship("CertificationExam", back_populates="question_sets")
    questions = relationship(
        "ExamQuestion",
        back_populates="question_set",
        cascade="all, delete-orphan",
        order_by="ExamQuestion.position",
    )
    attempts = relationship(
        "PracticeTestAttempt",
        back_populates="question_set",
        foreign_keys="PracticeTestAttempt.question_set_id",
    )


class ExamQuestion(Base):
    __tablename__ = "exam_questions"

    id = uid()
    question_set_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("exam_question_sets.id", ondelete="CASCADE"), nullable=False
    )
    topic_id: Mapped[str | None] = mapped_column(
        ForeignKey("topics.id", ondelete="RESTRICT"), nullable=True
    )
    position: Mapped[int] = mapped_column(Integer, nullable=False)
    prompt: Mapped[str] = mapped_column(Text, nullable=False)
    explanation: Mapped[str | None] = mapped_column(Text, nullable=True)
    concept: Mapped[str] = mapped_column(Text, nullable=False)
    domain: Mapped[str | None] = mapped_column(String(200), nullable=True)
    difficulty: Mapped[str] = mapped_column(String(20), nullable=False)
    question_type: Mapped[str] = mapped_column(String(32), nullable=False, default="single_choice", server_default="single_choice")
    instructions: Mapped[str | None] = mapped_column(Text)
    note: Mapped[str | None] = mapped_column(Text)
    content_json: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)
    answer_key_json: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)
    source_document: Mapped[str | None] = mapped_column(String(255))
    source_page: Mapped[int | None] = mapped_column(Integer)
    source_question_number: Mapped[int | None] = mapped_column(Integer)
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="published", server_default="published")
    created_at = created()
    updated_at = updated()

    __table_args__ = (
        UniqueConstraint("question_set_id", "position", name="uq_exam_questions_set_position"),
        UniqueConstraint("id", "question_set_id", name="uq_exam_questions_id_set"),
        CheckConstraint("position >= 0", name="ck_exam_questions_position_nonnegative"),
        CheckConstraint("length(trim(prompt)) > 0", name="ck_exam_questions_prompt_nonempty"),
        CheckConstraint("length(trim(concept)) > 0", name="ck_exam_questions_concept_nonempty"),
        CheckConstraint("status in ('draft','published')", name="ck_exam_questions_status"),
        CheckConstraint("question_type in ('single_choice','multiple_select','yes_no_statements','dropdown','drag_drop_match','drag_drop_workflow','image_choice','hotspot')", name="ck_exam_questions_type"),
        CheckConstraint("source_page is null or source_page > 0", name="ck_exam_questions_source_page"),
        CheckConstraint("source_question_number is null or source_question_number > 0", name="ck_exam_questions_source_number"),
        UniqueConstraint("question_set_id", "source_document", "source_question_number", name="uq_exam_question_source_identity"),
        CheckConstraint(
            "difficulty in ('easy','medium','hard')",
            name="ck_exam_questions_difficulty",
        ),
        Index("ix_exam_questions_topic_set_position", "topic_id", "question_set_id", "position"),
    )

    question_set = relationship("ExamQuestionSet", back_populates="questions")
    topic = relationship("Topic", back_populates="exam_questions")
    options = relationship(
        "ExamQuestionOption",
        back_populates="question",
        cascade="all, delete-orphan",
        order_by="ExamQuestionOption.position",
    )
    answers = relationship(
        "PracticeTestAttemptAnswer", back_populates="question", viewonly=True
    )


class ExamQuestionOption(Base):
    __tablename__ = "exam_question_options"

    id = uid()
    question_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("exam_questions.id", ondelete="CASCADE"), nullable=False
    )
    option_text: Mapped[str] = mapped_column(Text, nullable=False)
    position: Mapped[int] = mapped_column(Integer, nullable=False)
    is_correct: Mapped[bool] = mapped_column(Boolean, nullable=False)

    __table_args__ = (
        UniqueConstraint("question_id", "position", name="uq_exam_question_options_position"),
        UniqueConstraint("question_id", "option_text", name="uq_exam_question_options_text"),
        UniqueConstraint("id", "question_id", name="uq_exam_question_options_id_question"),
        CheckConstraint("position >= 0", name="ck_exam_question_options_position_nonnegative"),
        CheckConstraint(
            "length(trim(option_text)) > 0", name="ck_exam_question_options_text_nonempty"
        ),
        Index(
            "ix_exam_question_options_correct",
            "question_id",
            postgresql_where=text("is_correct"),
        ),
    )

    question = relationship("ExamQuestion", back_populates="options")
    answers = relationship(
        "PracticeTestAttemptAnswer", back_populates="selected_option", viewonly=True
    )


class PracticeTestAttempt(Base):
    __tablename__ = "practice_test_attempts"

    id = uid()
    learner_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("learners.id", ondelete="CASCADE"), nullable=False
    )
    mode: Mapped[str] = mapped_column(String(16), nullable=False)
    learning_path_id: Mapped[str | None] = mapped_column(Text)
    exam_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    question_set_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    score: Mapped[int | None] = mapped_column(Integer)
    total_questions: Mapped[int] = mapped_column(Integer, nullable=False)
    status: Mapped[str] = mapped_column(
        String(20), nullable=False, default="in_progress", server_default="in_progress"
    )
    started_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at = created()
    updated_at = updated()

    __table_args__ = (
        ForeignKeyConstraint(
            ["learner_id", "learning_path_id"],
            ["learner_paths.learner_id", "learner_paths.path_id"],
            ondelete="RESTRICT",
            name="fk_practice_attempt_started_path",
        ),
        ForeignKeyConstraint(
            ["learning_path_id"],
            ["certification_paths.id"],
            ondelete="RESTRICT",
            name="fk_practice_attempt_path",
        ),
        ForeignKeyConstraint(
            ["exam_id"],
            ["certification_exams.id"],
            ondelete="RESTRICT",
            name="fk_practice_attempt_exam",
        ),
        ForeignKeyConstraint(
            ["question_set_id"],
            ["exam_question_sets.id"],
            ondelete="RESTRICT",
            name="fk_practice_attempt_question_set",
        ),
        ForeignKeyConstraint(
            ["question_set_id", "exam_id"],
            ["exam_question_sets.id", "exam_question_sets.exam_id"],
            ondelete="RESTRICT",
            name="fk_practice_attempt_question_set_exam",
        ),
        UniqueConstraint("id", "question_set_id", name="uq_practice_attempts_id_set"),
        CheckConstraint("mode in ('learning','exam')", name="ck_practice_attempts_mode"),
        CheckConstraint(
            "(mode = 'learning' AND learning_path_id IS NOT NULL AND exam_id IS NULL) OR "
            "(mode = 'exam' AND learning_path_id IS NULL AND exam_id IS NOT NULL)",
            name="ck_practice_attempts_mode_selection",
        ),
        CheckConstraint("total_questions > 0", name="ck_practice_attempts_total_positive"),
        CheckConstraint(
            "score IS NULL OR (score >= 0 AND score <= total_questions)",
            name="ck_practice_attempts_score_range",
        ),
        CheckConstraint(
            "status in ('in_progress','completed','abandoned')",
            name="ck_practice_attempts_status",
        ),
        CheckConstraint(
            "completed_at IS NULL OR completed_at >= started_at",
            name="ck_practice_attempts_completion_time",
        ),
        Index("ix_practice_attempts_learner_started", "learner_id", "started_at"),
        Index("ix_practice_attempts_exam_status", "exam_id", "status"),
        Index("ix_practice_attempts_path_status", "learning_path_id", "status"),
    )

    learner = relationship("Learner", back_populates="practice_test_attempts")
    learning_path = relationship(
        "CertificationPath",
        back_populates="practice_test_attempts",
        foreign_keys=[learning_path_id],
    )
    exam = relationship(
        "CertificationExam",
        back_populates="attempts",
        foreign_keys=[exam_id],
    )
    question_set = relationship(
        "ExamQuestionSet",
        back_populates="attempts",
        foreign_keys=[question_set_id],
    )
    answers = relationship(
        "PracticeTestAttemptAnswer",
        back_populates="attempt",
        cascade="all, delete-orphan",
        order_by="PracticeTestAttemptAnswer.created_at",
    )


class PracticeTestAttemptAnswer(Base):
    __tablename__ = "practice_test_attempt_answers"

    id = uid()
    attempt_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    question_set_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    question_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    selected_option_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    is_correct: Mapped[bool | None] = mapped_column(Boolean)
    answer_snapshot: Mapped[dict] = mapped_column(
        JSONB, nullable=False, default=dict, server_default=text("'{}'::jsonb")
    )
    created_at = created()

    __table_args__ = (
        ForeignKeyConstraint(
            ["attempt_id", "question_set_id"],
            ["practice_test_attempts.id", "practice_test_attempts.question_set_id"],
            ondelete="CASCADE",
            name="fk_practice_attempt_answers_attempt_set",
        ),
        ForeignKeyConstraint(
            ["question_id", "question_set_id"],
            ["exam_questions.id", "exam_questions.question_set_id"],
            ondelete="RESTRICT",
            name="fk_practice_attempt_answers_question_set",
        ),
        ForeignKeyConstraint(
            ["selected_option_id", "question_id"],
            ["exam_question_options.id", "exam_question_options.question_id"],
            ondelete="RESTRICT",
            name="fk_practice_attempt_answers_selected_option",
        ),
        UniqueConstraint("attempt_id", "question_id", name="uq_practice_attempt_answers_question"),
        CheckConstraint(
            "(selected_option_id IS NULL AND is_correct IS NULL AND NOT (answer_snapshot ? 'submitted_response')) OR "
            "(selected_option_id IS NULL AND is_correct IS NOT NULL AND answer_snapshot ? 'submitted_response') OR "
            "(selected_option_id IS NOT NULL AND is_correct IS NOT NULL)",
            name="ck_practice_attempt_answers_selection",
        ),
        CheckConstraint(
            "jsonb_typeof(answer_snapshot) = 'object'",
            name="ck_practice_attempt_answers_snapshot_object",
        ),
        Index("ix_practice_attempt_answers_question", "question_id"),
    )

    attempt = relationship("PracticeTestAttempt", back_populates="answers")
    question = relationship("ExamQuestion", back_populates="answers", viewonly=True)
    selected_option = relationship(
        "ExamQuestionOption", back_populates="answers", viewonly=True
    )
