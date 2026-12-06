import uuid
import secrets
from datetime import date, datetime
from sqlalchemy import (
    Boolean, CheckConstraint, Date, DateTime, ForeignKey, ForeignKeyConstraint, Index, Integer,
    Numeric, String, Text, UniqueConstraint, func,
)
from sqlalchemy.dialects.postgresql import UUID, JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship
from app.database.base import Base
from app.models.base import created, uid, updated


class Learner(Base):
    __tablename__ = "learners"
    id = uid()
    user_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL")
    )
    display_name: Mapped[str | None] = mapped_column(Text)
    profile_key: Mapped[str] = mapped_column(String(32), nullable=False, unique=True, default=lambda: secrets.token_hex(16))
    is_demo: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False, server_default="false")
    created_at = created()
    updated_at = updated()
    paths = relationship(
        "LearnerPath", back_populates="learner", cascade="all, delete-orphan"
    )
    saved_topics = relationship(
        "SavedTopic", back_populates="learner", cascade="all, delete-orphan"
    )
    quiz_attempts = relationship(
        "QuizAttempt", back_populates="learner", cascade="all, delete-orphan"
    )
    practice_test_attempts = relationship(
        "PracticeTestAttempt", back_populates="learner", cascade="all, delete-orphan"
    )
    topic_insights = relationship(
        "LearnerTopicInsight", back_populates="learner", cascade="all, delete-orphan"
    )
    activities = relationship(
        "LearningActivity", back_populates="learner", cascade="all, delete-orphan"
    )
    certificates = relationship(
        "LearnerCertificate", back_populates="learner", cascade="all, delete-orphan"
    )
    earned_credentials = relationship(
        "LearnerCredential", back_populates="learner", cascade="all, delete-orphan"
    )
    user = relationship("CloudpathUser", back_populates="learner", uselist=False)
    __table_args__ = (UniqueConstraint("user_id", name="uq_learners_user_id"),)


class LearnerPath(Base):
    __tablename__ = "learner_paths"
    learner_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("learners.id", ondelete="CASCADE"), primary_key=True
    )
    path_id: Mapped[str] = mapped_column(
        ForeignKey("certification_paths.id", ondelete="RESTRICT"), primary_key=True
    )
    is_active: Mapped[bool] = mapped_column(Boolean, default=False)
    challenge_label: Mapped[str] = mapped_column(String(16), nullable=False, default=lambda: secrets.token_hex(6).upper())
    started_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="in_progress")
    last_activity_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    __table_args__ = (CheckConstraint("status in ('in_progress','completed')"), UniqueConstraint('path_id', 'challenge_label', name='uq_enrollment_challenge_label'))
    learner = relationship("Learner", back_populates="paths")
    path = relationship("CertificationPath", back_populates="learner_paths")
    progress = relationship(
        "TopicProgress", back_populates="learner_path", cascade="all, delete-orphan"
    )


class LearnerCredential(Base):
    __tablename__ = "learner_credentials"
    id = uid()
    learner_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("learners.id", ondelete="CASCADE"), nullable=False, index=True)
    credential_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("credentials.id", ondelete="RESTRICT"), nullable=True
    )
    earned_at: Mapped[date] = mapped_column(Date, nullable=False)
    expires_at: Mapped[date | None] = mapped_column(Date, nullable=True)
    provider_id: Mapped[str | None] = mapped_column(
        ForeignKey("providers.id", ondelete="SET NULL"), nullable=True
    )
    provider: Mapped[str | None] = mapped_column(Text, nullable=True)
    credential_name: Mapped[str | None] = mapped_column(Text, nullable=True)
    exam_code: Mapped[str | None] = mapped_column(Text, nullable=True)
    verification_status: Mapped[str] = mapped_column(String(20), nullable=False, default="unverified")
    source: Mapped[str] = mapped_column(String(40), nullable=False, default="learner_reported")
    created_at = created()
    __table_args__ = (
        UniqueConstraint(
            "learner_id", "credential_id", "earned_at",
            name="uq_learner_credential_earned",
        ),
        UniqueConstraint(
            "learner_id", "provider", "exam_code", "earned_at",
            name="uq_learner_provider_certification",
        ),
        CheckConstraint(
            "credential_id is not null or "
            "(provider is not null and credential_name is not null and exam_code is not null)"
        ),
        CheckConstraint("verification_status in ('unverified','pending','verified','rejected')"),
    )
    learner = relationship("Learner", back_populates="earned_credentials")
    credential = relationship("Credential")


class TopicProgress(Base):
    __tablename__ = "topic_progress"
    learner_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True)
    path_id: Mapped[str] = mapped_column(Text, primary_key=True)
    topic_id: Mapped[str] = mapped_column(
        ForeignKey("topics.id", ondelete="CASCADE"), primary_key=True
    )
    status: Mapped[str] = mapped_column(
        String(20), default="not_started", nullable=False
    )
    updated_at = updated()
    __table_args__ = (
        ForeignKeyConstraint(
            ["learner_id", "path_id"],
            ["learner_paths.learner_id", "learner_paths.path_id"],
            ondelete="CASCADE",
        ),
        CheckConstraint(
            "status in ('not_started','learning','needs_review','mastered')"
        ),
    )
    learner_path = relationship("LearnerPath", back_populates="progress")
    topic = relationship("Topic")


class SavedTopic(Base):
    __tablename__ = "saved_topics"
    learner_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("learners.id", ondelete="CASCADE"), primary_key=True
    )
    topic_id: Mapped[str] = mapped_column(
        ForeignKey("topics.id", ondelete="CASCADE"), primary_key=True
    )
    created_at = created()
    learner = relationship("Learner", back_populates="saved_topics")
    topic = relationship("Topic")


class QuizAttempt(Base):
    __tablename__ = "quiz_attempts"
    id = uid()
    learner_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("learners.id", ondelete="CASCADE"), index=True
    )
    quiz_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("quizzes.id", ondelete="RESTRICT")
    )
    topic_id: Mapped[str] = mapped_column(ForeignKey("topics.id", ondelete="RESTRICT"))
    score: Mapped[int] = mapped_column(Integer, nullable=False)
    total_questions: Mapped[int] = mapped_column(Integer, nullable=False)
    passed: Mapped[bool] = mapped_column(Boolean, nullable=False)
    review_snapshot: Mapped[dict | None] = mapped_column(JSONB)
    attempted_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
    __table_args__ = (
        CheckConstraint(
            "score >= 0 and total_questions > 0 and score <= total_questions"
        ),
    )
    learner = relationship("Learner", back_populates="quiz_attempts")
    quiz = relationship("Quiz", back_populates="attempts")
    topic = relationship("Topic")
    answers = relationship(
        "QuizAttemptAnswer", back_populates="attempt", cascade="all, delete-orphan"
    )


class QuizAttemptAnswer(Base):
    __tablename__ = "quiz_attempt_answers"
    id = uid()
    attempt_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("quiz_attempts.id", ondelete="CASCADE"), index=True
    )
    question_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("questions.id", ondelete="RESTRICT")
    )
    selected_option_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("question_options.id", ondelete="SET NULL")
    )
    is_correct: Mapped[bool] = mapped_column(Boolean, nullable=False)
    attempt = relationship("QuizAttempt", back_populates="answers")
    question = relationship("Question", back_populates="answers")
    selected_option = relationship("QuestionOption", back_populates="selected_answers")


class LearnerTopicInsight(Base):
    __tablename__ = "learner_topic_insights"
    id = uid()
    learner_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("learners.id", ondelete="CASCADE"), index=True
    )
    topic_id: Mapped[str] = mapped_column(ForeignKey("topics.id", ondelete="CASCADE"))
    concept: Mapped[str] = mapped_column(Text, nullable=False)
    incorrect_count: Mapped[int] = mapped_column(Integer, default=0)
    total_count: Mapped[int] = mapped_column(Integer, default=0)
    mastery_score: Mapped[float] = mapped_column(Numeric(5, 2), default=0)
    last_assessed_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
    updated_at = updated()
    __table_args__ = (UniqueConstraint("learner_id", "topic_id", "concept"),)
    learner = relationship("Learner", back_populates="topic_insights")
    topic = relationship("Topic", back_populates="insights")


class LearningActivity(Base):
    __tablename__ = "learning_activity"
    id = uid()
    learner_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("learners.id", ondelete="CASCADE"), index=True
    )
    path_id: Mapped[str | None] = mapped_column(
        ForeignKey("certification_paths.id", ondelete="SET NULL")
    )
    topic_id: Mapped[str | None] = mapped_column(
        ForeignKey("topics.id", ondelete="SET NULL")
    )
    event_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    event_type: Mapped[str] = mapped_column(Text, nullable=False)
    label: Mapped[str] = mapped_column(Text, nullable=False)
    occurred_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), index=True
    )
    __table_args__ = (
        UniqueConstraint("learner_id", "event_id", name="uq_learning_activity_learner_event"),
        Index("ix_learning_activity_learner_occurred", "learner_id", "occurred_at"),
        Index(
            "ix_learning_activity_learner_path_topic_occurred",
            "learner_id",
            "path_id",
            "topic_id",
            "occurred_at",
        ),
    )
    learner = relationship("Learner", back_populates="activities")
    topic = relationship("Topic")
    path = relationship("CertificationPath")
