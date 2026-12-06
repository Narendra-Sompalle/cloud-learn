"""Permanent, deduplicated learning XP awards."""
import uuid

from sqlalchemy import BigInteger, CheckConstraint, ForeignKey, Index, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.database.base import Base
from app.models.base import created, uid


class LearnerXPGrant(Base):
    __tablename__ = 'learner_xp_grants'

    id = uid()
    learner_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey('coin_wallets.learner_id', ondelete='CASCADE'), nullable=False,
    )
    source_key: Mapped[str] = mapped_column(String(180), nullable=False)
    source_type: Mapped[str] = mapped_column(String(32), nullable=False)
    xp_delta: Mapped[int] = mapped_column(BigInteger, nullable=False)
    course_id: Mapped[str | None] = mapped_column(ForeignKey('certification_paths.id', ondelete='SET NULL'))
    topic_id: Mapped[str | None] = mapped_column(ForeignKey('topics.id', ondelete='SET NULL'))
    created_at = created()

    __table_args__ = (
        UniqueConstraint('learner_id', 'source_key', name='uq_learner_xp_source'),
        CheckConstraint('xp_delta > 0', name='ck_learner_xp_positive'),
        Index('ix_learner_xp_learner_date', 'learner_id', 'created_at'),
    )
