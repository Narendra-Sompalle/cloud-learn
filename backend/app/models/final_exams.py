"""Course final-exam banks, attempts, and issued certificates."""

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
    Numeric,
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


class PathFinalExamBank(Base):
    __tablename__ = "path_final_exam_banks"

    id = uid()
    path_id: Mapped[str] = mapped_column(
        ForeignKey("certification_paths.id", ondelete="RESTRICT"), nullable=False
    )
    question_set_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("exam_question_sets.id", ondelete="RESTRICT"), nullable=False
    )
    version: Mapped[int] = mapped_column(Integer, nullable=False)
    status: Mapped[str] = mapped_column(
        String(20), nullable=False, default="draft", server_default="draft"
    )
    created_at = created()
    published_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    __table_args__ = (
        UniqueConstraint("path_id", "version", name="uq_path_final_exam_bank_version"),
        UniqueConstraint("path_id", "question_set_id", name="uq_path_final_exam_bank_set"),
        UniqueConstraint(
            "id", "path_id", "question_set_id", name="uq_path_final_exam_bank_identity"
        ),
        CheckConstraint("version > 0", name="ck_path_final_exam_bank_version_positive"),
        CheckConstraint(
            "status in ('draft','reviewed','published','archived')",
            name="ck_path_final_exam_bank_status",
        ),
        Index("ix_path_final_exam_banks_path_status", "path_id", "status"),
    )

    question_set = relationship("ExamQuestionSet")
    attempts = relationship("CourseFinalExamAttempt", back_populates="bank")


class CourseFinalExamAttempt(Base):
    __tablename__ = "course_final_exam_attempts"

    id = uid()
    learner_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("learners.id", ondelete="CASCADE"), nullable=False
    )
    path_id: Mapped[str] = mapped_column(Text, nullable=False)
    bank_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    question_set_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    score: Mapped[int | None] = mapped_column(Integer)
    total_questions: Mapped[int] = mapped_column(Integer, nullable=False)
    pass_threshold: Mapped[int] = mapped_column(Integer, nullable=False)
    passed: Mapped[bool | None] = mapped_column(Boolean)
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
            ["learner_id", "path_id"],
            ["learner_paths.learner_id", "learner_paths.path_id"],
            ondelete="RESTRICT",
            name="fk_course_final_attempt_enrollment",
        ),
        ForeignKeyConstraint(
            ["bank_id", "path_id", "question_set_id"],
            [
                "path_final_exam_banks.id",
                "path_final_exam_banks.path_id",
                "path_final_exam_banks.question_set_id",
            ],
            ondelete="RESTRICT",
            name="fk_course_final_attempt_bank",
        ),
        ForeignKeyConstraint(
            ["question_set_id"],
            ["exam_question_sets.id"],
            ondelete="RESTRICT",
            name="fk_course_final_attempt_question_set",
        ),
        UniqueConstraint(
            "id", "question_set_id", name="uq_course_final_attempt_id_set"
        ),
        CheckConstraint("total_questions > 0", name="ck_course_final_total_positive"),
        CheckConstraint(
            "pass_threshold between 1 and 100",
            name="ck_course_final_pass_threshold",
        ),
        CheckConstraint(
            "score is null or (score >= 0 and score <= total_questions)",
            name="ck_course_final_score_range",
        ),
        CheckConstraint(
            "passed is null or status = 'completed'",
            name="ck_course_final_pass_only_completed",
        ),
        CheckConstraint(
            "status in ('in_progress','completed','abandoned')",
            name="ck_course_final_status",
        ),
        CheckConstraint(
            "completed_at is null or completed_at >= started_at",
            name="ck_course_final_completion_time",
        ),
        Index("ix_course_final_attempts_learner_started", "learner_id", "started_at"),
        Index("ix_course_final_attempts_path_status", "path_id", "status"),
    )

    learner = relationship("Learner")
    bank = relationship("PathFinalExamBank", back_populates="attempts")
    answers = relationship(
        "CourseFinalExamAnswer",
        back_populates="attempt",
        cascade="all, delete-orphan",
        order_by="CourseFinalExamAnswer.created_at",
    )
    certificate = relationship(
        "LearnerCertificate", back_populates="final_exam_attempt", uselist=False
    )


class CourseFinalExamAnswer(Base):
    __tablename__ = "course_final_exam_answers"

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
            ["course_final_exam_attempts.id", "course_final_exam_attempts.question_set_id"],
            ondelete="CASCADE",
            name="fk_course_final_answer_attempt_set",
        ),
        ForeignKeyConstraint(
            ["question_id", "question_set_id"],
            ["exam_questions.id", "exam_questions.question_set_id"],
            ondelete="RESTRICT",
            name="fk_course_final_answer_question_set",
        ),
        ForeignKeyConstraint(
            ["selected_option_id", "question_id"],
            ["exam_question_options.id", "exam_question_options.question_id"],
            ondelete="RESTRICT",
            name="fk_course_final_answer_selected_option",
        ),
        UniqueConstraint("attempt_id", "question_id", name="uq_course_final_answer_question"),
        CheckConstraint(
            "(selected_option_id is null and is_correct is null) or "
            "(selected_option_id is not null and is_correct is not null)",
            name="ck_course_final_answer_selection",
        ),
        CheckConstraint(
            "jsonb_typeof(answer_snapshot) = 'object'",
            name="ck_course_final_answer_snapshot_object",
        ),
        Index("ix_course_final_answers_question", "question_id"),
    )

    attempt = relationship("CourseFinalExamAttempt", back_populates="answers")


class LearnerCertificate(Base):
    __tablename__ = "learner_certificates"

    id = uid()
    learner_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("learners.id", ondelete="CASCADE"), nullable=False
    )
    path_id: Mapped[str] = mapped_column(
        ForeignKey("certification_paths.id", ondelete="RESTRICT"), nullable=False
    )
    bank_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("path_final_exam_banks.id", ondelete="RESTRICT"), nullable=True
    )
    final_exam_attempt_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("course_final_exam_attempts.id", ondelete="RESTRICT"),
        nullable=True,
        unique=True,
    )
    completion_source: Mapped[str] = mapped_column(
        String(20), nullable=False, default="final_exam", server_default="final_exam"
    )
    course_version: Mapped[int] = mapped_column(Integer, nullable=False)
    learner_name_snapshot: Mapped[str] = mapped_column(Text, nullable=False)
    course_title_snapshot: Mapped[str] = mapped_column(Text, nullable=False)
    provider_name_snapshot: Mapped[str] = mapped_column(Text, nullable=False)
    score: Mapped[int] = mapped_column(Integer, nullable=False)
    total_questions: Mapped[int] = mapped_column(Integer, nullable=False)
    score_percentage: Mapped[float] = mapped_column(Numeric(5, 2), nullable=False)
    pass_threshold: Mapped[int] = mapped_column(Integer, nullable=False)
    certificate_number: Mapped[str] = mapped_column(String(80), nullable=False, unique=True)
    issued_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    status: Mapped[str] = mapped_column(
        String(20), nullable=False, default="issued", server_default="issued"
    )
    storage_key: Mapped[str] = mapped_column(Text, nullable=False, unique=True)
    public_url: Mapped[str | None] = mapped_column(Text)
    created_at = created()
    updated_at = updated()

    __table_args__ = (
        CheckConstraint(
            "(completion_source = 'final_exam' and bank_id is not null and final_exam_attempt_id is not null) or "
            "(completion_source = 'topic_quizzes' and bank_id is null and final_exam_attempt_id is null)",
            name="ck_certificate_completion_source",
        ),
        Index("uq_topic_completion_certificate", "learner_id", "path_id", unique=True,
              postgresql_where=text("completion_source = 'topic_quizzes'"),
              sqlite_where=text("completion_source = 'topic_quizzes'")),
        UniqueConstraint(
            "learner_id", "path_id", "bank_id", name="uq_learner_certificate_course_version"
        ),
        CheckConstraint("course_version > 0", name="ck_certificate_course_version"),
        CheckConstraint(
            "total_questions > 0 and score >= 0 and score <= total_questions",
            name="ck_certificate_score_range",
        ),
        CheckConstraint(
            "score_percentage between 0 and 100",
            name="ck_certificate_score_percentage",
        ),
        CheckConstraint(
            "pass_threshold between 1 and 100",
            name="ck_certificate_pass_threshold",
        ),
        CheckConstraint("status in ('issued','revoked')", name="ck_certificate_status"),
        Index("ix_learner_certificates_learner_issued", "learner_id", "issued_at"),
    )

    learner = relationship("Learner", back_populates="certificates")
    final_exam_attempt = relationship("CourseFinalExamAttempt", back_populates="certificate")
