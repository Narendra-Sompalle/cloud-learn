import uuid
from datetime import datetime
from sqlalchemy import (
    Boolean, CheckConstraint, DateTime, ForeignKey, ForeignKeyConstraint, Integer,
    Numeric, String, Text, UniqueConstraint, func,
)
from sqlalchemy.dialects.postgresql import UUID, JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship
from app.database.base import Base
from app.models.base import created, uid, updated


class AIAgent(Base):
    __tablename__ = "ai_agents"
    id = uid()
    name: Mapped[str] = mapped_column(Text, nullable=False)
    purpose: Mapped[str] = mapped_column(Text, nullable=False)
    provider: Mapped[str] = mapped_column(Text, default="google_gemini")
    model_id: Mapped[str] = mapped_column(Text, nullable=False)
    instructions: Mapped[str] = mapped_column(Text, nullable=False)
    config_json: Mapped[dict] = mapped_column(JSONB, default=dict)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at = created()
    updated_at = updated()
    runs = relationship("AIGenerationRun", back_populates="agent")


class AIGenerationRun(Base):
    __tablename__ = "ai_generation_runs"
    id = uid()
    agent_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("ai_agents.id", ondelete="SET NULL")
    )
    topic_id: Mapped[str] = mapped_column(
        ForeignKey("topics.id", ondelete="RESTRICT"), index=True
    )
    blog_post_version_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("blog_post_versions.id", ondelete="RESTRICT")
    )
    provider: Mapped[str] = mapped_column(Text, default="google_gemini")
    model_id: Mapped[str] = mapped_column(Text, nullable=False)
    run_type: Mapped[str] = mapped_column(Text, nullable=False)
    input_snapshot: Mapped[dict] = mapped_column(JSONB, default=dict)
    output_snapshot: Mapped[dict | None] = mapped_column(JSONB)
    status: Mapped[str] = mapped_column(String(30), nullable=False)
    error_message: Mapped[str | None] = mapped_column(Text)
    created_at = created()
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    __table_args__ = (
        CheckConstraint(
            "status in ('queued','running','succeeded','failed','insufficient_source')"
        ),
    )
    agent = relationship("AIAgent", back_populates="runs")
    topic = relationship("Topic", back_populates="generation_runs")
    source_version = relationship("BlogPostVersion", back_populates="generation_runs")
    quizzes = relationship("Quiz", back_populates="generation_run")


class Quiz(Base):
    __tablename__ = "quizzes"
    id = uid()
    topic_id: Mapped[str] = mapped_column(
        ForeignKey("topics.id", ondelete="RESTRICT"), index=True
    )
    generation_run_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("ai_generation_runs.id", ondelete="SET NULL")
    )
    title: Mapped[str] = mapped_column(Text, nullable=False)
    status: Mapped[str] = mapped_column(String(20), default="draft")
    version: Mapped[int] = mapped_column(Integer, default=1)
    created_at = created()
    published_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    __table_args__ = (
        CheckConstraint("status in ('draft','reviewed','published','archived')"),
    )
    topic = relationship("Topic", back_populates="quizzes")
    generation_run = relationship("AIGenerationRun", back_populates="quizzes")
    questions = relationship(
        "Question",
        back_populates="quiz",
        cascade="all, delete-orphan",
        order_by="Question.position",
    )
    attempts = relationship("QuizAttempt", back_populates="quiz")


class Question(Base):
    __tablename__ = "questions"
    id = uid()
    quiz_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("quizzes.id", ondelete="CASCADE"), index=True
    )
    topic_id: Mapped[str] = mapped_column(ForeignKey("topics.id", ondelete="RESTRICT"))
    generation_run_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("ai_generation_runs.id", ondelete="SET NULL")
    )
    kind: Mapped[str] = mapped_column(String(30), nullable=False)
    prompt: Mapped[str] = mapped_column(Text, nullable=False)
    explanation: Mapped[str | None] = mapped_column(Text, nullable=True)
    concept: Mapped[str] = mapped_column(Text, nullable=False)
    difficulty: Mapped[str | None] = mapped_column(Text)
    source_excerpt: Mapped[str | None] = mapped_column(Text)
    status: Mapped[str] = mapped_column(Text, default="draft")
    position: Mapped[int] = mapped_column(Integer, nullable=False)
    created_at = created()
    updated_at = updated()
    quiz = relationship("Quiz", back_populates="questions")
    topic = relationship("Topic", back_populates="questions")
    options = relationship(
        "QuestionOption",
        back_populates="question",
        cascade="all, delete-orphan",
        order_by="QuestionOption.position",
    )
    answers = relationship("QuizAttemptAnswer", back_populates="question")


class QuestionOption(Base):
    __tablename__ = "question_options"
    id = uid()
    question_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("questions.id", ondelete="CASCADE"), index=True
    )
    option_text: Mapped[str] = mapped_column(Text, nullable=False)
    position: Mapped[int] = mapped_column(Integer, nullable=False)
    is_correct: Mapped[bool] = mapped_column(Boolean, nullable=False)
    explanation: Mapped[str | None] = mapped_column(Text, nullable=True)
    question = relationship("Question", back_populates="options")
    selected_answers = relationship(
        "QuizAttemptAnswer", back_populates="selected_option"
    )
