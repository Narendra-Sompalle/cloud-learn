"""Persisted learner study, resume, feedback, share, and support records."""
import uuid
from datetime import datetime, time, date
from sqlalchemy import Boolean, Date, DateTime, ForeignKey, Index, Integer, String, Text, Time, UniqueConstraint
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column
from app.database.base import Base
from app.models.base import created, uid, updated


class LearnerStudyGoal(Base):
    __tablename__ = "learner_study_goals"
    learner_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("learners.id", ondelete="CASCADE"), primary_key=True)
    weekly_minutes: Mapped[int] = mapped_column(Integer, nullable=False, default=300)
    timezone: Mapped[str] = mapped_column(String(80), nullable=False, default="UTC")
    reminders_enabled: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    reminder_time: Mapped[time | None] = mapped_column(Time)
    reminder_channel: Mapped[str | None] = mapped_column(String(40))
    updated_at = updated()


class LearnerStudyPlan(Base):
    __tablename__ = "learner_study_plans"
    id = uid()
    learner_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("learners.id", ondelete="CASCADE"), nullable=False, unique=True)
    path_id: Mapped[str] = mapped_column(ForeignKey("certification_paths.id", ondelete="RESTRICT"), nullable=False)
    target_date: Mapped[date] = mapped_column(Date, nullable=False)
    weekly_minutes: Mapped[int] = mapped_column(Integer, nullable=False)
    available_days: Mapped[list] = mapped_column(JSONB, nullable=False)
    items: Mapped[list] = mapped_column(JSONB, nullable=False, default=list)
    created_at = created()
    updated_at = updated()
    __table_args__ = (Index("ix_learner_study_plans_target", "learner_id", "target_date"),)


class LearnerResume(Base):
    __tablename__ = "learner_resumes"
    learner_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("learners.id", ondelete="CASCADE"), primary_key=True)
    path_id: Mapped[str | None] = mapped_column(ForeignKey("certification_paths.id", ondelete="SET NULL"))
    topic_id: Mapped[str | None] = mapped_column(ForeignKey("topics.id", ondelete="SET NULL"))
    activity_type: Mapped[str] = mapped_column(String(30), nullable=False)
    quiz_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("quizzes.id", ondelete="SET NULL"))
    attempt_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    question_index: Mapped[int | None] = mapped_column(Integer)
    saved_answers: Mapped[list] = mapped_column(JSONB, nullable=False, default=list)
    state: Mapped[str] = mapped_column(String(20), nullable=False, default="in_progress")
    updated_at = updated()


class LearnerFeedback(Base):
    __tablename__ = "learner_feedback"
    id = uid()
    learner_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("learners.id", ondelete="CASCADE"), nullable=False)
    target_type: Mapped[str] = mapped_column(String(10), nullable=False)
    target_id: Mapped[str] = mapped_column(String(100), nullable=False)
    rating: Mapped[int] = mapped_column(Integer, nullable=False)
    comment: Mapped[str | None] = mapped_column(Text)
    created_at = created()
    updated_at = updated()
    __table_args__ = (UniqueConstraint("learner_id", "target_type", "target_id", name="uq_learner_feedback_target"), Index("ix_learner_feedback_target", "target_type", "target_id"))


class ProgressShare(Base):
    __tablename__ = "progress_shares"
    id = uid()
    learner_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("learners.id", ondelete="CASCADE"), nullable=False)
    certificate_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("learner_certificates.id", ondelete="CASCADE"), nullable=False)
    token_hash: Mapped[str] = mapped_column(String(64), nullable=False, unique=True)
    fields: Mapped[dict] = mapped_column(JSONB, nullable=False)
    snapshot: Mapped[dict] = mapped_column(JSONB, nullable=False)
    expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    revoked: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    created_at = created()
    __table_args__ = (Index("ix_progress_shares_owner", "learner_id"),)


class SupportTicket(Base):
    __tablename__ = "support_tickets"
    id = uid()
    learner_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("learners.id", ondelete="CASCADE"), nullable=False)
    category: Mapped[str] = mapped_column(String(40), nullable=False)
    subject: Mapped[str] = mapped_column(String(200), nullable=False)
    message: Mapped[str] = mapped_column(Text, nullable=False)
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="open")
    created_at = created()
    updated_at = updated()
    __table_args__ = (Index("ix_support_tickets_owner_created", "learner_id", "created_at"),)


class SupportTicketReply(Base):
    __tablename__ = "support_ticket_replies"
    id = uid()
    ticket_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("support_tickets.id", ondelete="CASCADE"), nullable=False)
    body: Mapped[str] = mapped_column(Text, nullable=False)
    author_type: Mapped[str] = mapped_column(String(20), nullable=False, default="support")
    is_internal: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    created_at = created()
    __table_args__ = (Index("ix_support_ticket_replies_ticket", "ticket_id", "created_at"),)
