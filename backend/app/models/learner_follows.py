"""Approval-based one-way follows; lists of followers are never published."""
import uuid
from datetime import datetime
from sqlalchemy import CheckConstraint, DateTime, ForeignKey, Index, String
from sqlalchemy.orm import Mapped, mapped_column
from app.database.base import Base
from app.models.base import uid, created, updated


class LearnerFollow(Base):
    __tablename__ = 'learner_follows'
    follower_id: Mapped[uuid.UUID] = mapped_column(ForeignKey('learners.id', ondelete='CASCADE'), primary_key=True)
    followed_id: Mapped[uuid.UUID] = mapped_column(ForeignKey('learners.id', ondelete='CASCADE'), primary_key=True)
    status: Mapped[str] = mapped_column(String(16), nullable=False, default='pending')
    created_at = created()
    updated_at = updated()
    __table_args__ = (
        CheckConstraint('follower_id <> followed_id', name='ck_learner_follow_distinct'),
        CheckConstraint("status in ('pending','accepted','declined','cancelled')", name='ck_learner_follow_status'),
        Index('ix_learner_follows_incoming', 'followed_id', 'status'),
    )


class LearnerFollowNotification(Base):
    __tablename__ = 'learner_follow_notifications'
    id = uid()
    learner_id: Mapped[uuid.UUID] = mapped_column(ForeignKey('learners.id', ondelete='CASCADE'), nullable=False, index=True)
    actor_id: Mapped[uuid.UUID] = mapped_column(ForeignKey('learners.id', ondelete='CASCADE'), nullable=False)
    kind: Mapped[str] = mapped_column(String(16), nullable=False)
    created_at = created()
    read_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    __table_args__ = (CheckConstraint("kind in ('follow_request','follow_accepted')", name='ck_follow_notification_kind'),)
