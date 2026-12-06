"""Learner review queue entries with source-specific answer snapshots."""
import uuid
from sqlalchemy import CheckConstraint, ForeignKey, Index, String, Text, UniqueConstraint
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship
from app.database.base import Base
from app.models.base import created, uid, updated


class LearnerMistake(Base):
    __tablename__ = "learner_mistakes"
    id = uid()
    learner_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("learners.id", ondelete="CASCADE"), nullable=False)
    source: Mapped[str] = mapped_column(String(20), nullable=False)
    source_attempt_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    source_context_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)  # quiz or question set
    source_question_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    path_id: Mapped[str | None] = mapped_column(ForeignKey("certification_paths.id", ondelete="SET NULL"))
    topic_id: Mapped[str | None] = mapped_column(ForeignKey("topics.id", ondelete="SET NULL"))
    snapshot: Mapped[dict] = mapped_column(JSONB, nullable=False)
    attempt_history: Mapped[list] = mapped_column(JSONB, nullable=False, default=list)
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="needs_review", server_default="needs_review")
    created_at = created()
    updated_at = updated()
    path = relationship("CertificationPath")
    topic = relationship("Topic")
    __table_args__ = (
        CheckConstraint("source in ('topic_quiz','practice_exam')", name="ck_learner_mistakes_source"),
        CheckConstraint("status in ('needs_review','reviewed','mastered')", name="ck_learner_mistakes_status"),
        UniqueConstraint("learner_id", "source", "source_question_id", name="uq_learner_mistake_source_question"),
        Index("ix_learner_mistakes_learner_status", "learner_id", "status"),
    )
