"""Private topic-quiz challenges; answer keys never leave server snapshots early."""
import uuid
from datetime import datetime
from sqlalchemy import Boolean, CheckConstraint, DateTime, ForeignKey, Index, Integer, String, Text, UniqueConstraint, Uuid, text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column
from app.database.base import Base
from app.models.base import uid, created


class QuizChallenge(Base):
    __tablename__ = 'quiz_challenges'
    id = uid()
    challenger_id: Mapped[uuid.UUID] = mapped_column(ForeignKey('learners.id', ondelete='CASCADE'), nullable=False)
    recipient_id: Mapped[uuid.UUID] = mapped_column(ForeignKey('learners.id', ondelete='CASCADE'), nullable=False)
    pair_key: Mapped[str] = mapped_column(String(73), nullable=False)
    request_id: Mapped[uuid.UUID | None] = mapped_column(Uuid)
    quiz_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey('quizzes.id', ondelete='SET NULL'))
    question_set_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey('exam_question_sets.id', ondelete='SET NULL'))
    course_id: Mapped[str | None] = mapped_column(ForeignKey('certification_paths.id', ondelete='SET NULL'))
    course_name: Mapped[str] = mapped_column(Text, nullable=False, default='')
    quiz_title: Mapped[str] = mapped_column(Text, nullable=False)
    topic_title: Mapped[str] = mapped_column(Text, nullable=False)
    question_count: Mapped[int] = mapped_column(Integer, nullable=False)
    snapshot: Mapped[dict] = mapped_column(JSONB, nullable=False)
    status: Mapped[str] = mapped_column(String(16), nullable=False, default='pending')
    challenger_first: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False, server_default=text('false'))
    is_active_duel: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False, server_default=text('false'))
    sent_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at = created()
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    accepted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    challenger_submitted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    recipient_submitted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    challenger_answers: Mapped[dict | None] = mapped_column(JSONB)
    recipient_answers: Mapped[dict | None] = mapped_column(JSONB)
    challenger_score: Mapped[int | None] = mapped_column(Integer)
    recipient_score: Mapped[int | None] = mapped_column(Integer)
    current_question: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default='0')
    question_started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    __table_args__ = (
        CheckConstraint('challenger_id <> recipient_id', name='ck_quiz_challenge_distinct_learners'),
        CheckConstraint("status in ('draft','pending','accepted','declined','expired','completed')", name='ck_quiz_challenge_status'),
        CheckConstraint('question_count in (5,10)', name='ck_quiz_challenge_count'),
        CheckConstraint('challenger_score is null or (challenger_score >= 0 and challenger_score <= question_count)'),
        CheckConstraint('recipient_score is null or (recipient_score >= 0 and recipient_score <= question_count)'),
        Index('ix_quiz_challenges_challenger', 'challenger_id', 'created_at'),
        Index('ix_quiz_challenges_recipient', 'recipient_id', 'created_at'),
        Index('uq_quiz_challenges_request', 'challenger_id', 'request_id', unique=True),
        Index('ix_quiz_challenges_due', 'expires_at'),
        Index('uq_quiz_challenges_active_pair_quiz', 'pair_key', 'quiz_id', unique=True,
              postgresql_where=text("is_active_duel is true and status in ('pending','accepted')"), sqlite_where=text("is_active_duel is true and status in ('pending','accepted')")),
        Index('uq_quiz_challenges_active_pair_course', 'pair_key', 'course_id', 'is_active_duel', unique=True,
              postgresql_where=text("is_active_duel is true and status in ('draft','pending','accepted') and question_set_id is not null"),
              sqlite_where=text("is_active_duel is true and status in ('draft','pending','accepted') and question_set_id is not null")),
    )


class QuizChallengeBlock(Base):
    __tablename__ = 'quiz_challenge_blocks'
    blocker_id: Mapped[uuid.UUID] = mapped_column(ForeignKey('learners.id', ondelete='CASCADE'), primary_key=True)
    blocked_id: Mapped[uuid.UUID] = mapped_column(ForeignKey('learners.id', ondelete='CASCADE'), primary_key=True)
    created_at = created()
    __table_args__ = (CheckConstraint('blocker_id <> blocked_id'),)


class QuizChallengeSearchLimit(Base):
    __tablename__ = 'quiz_challenge_search_limits'
    learner_id: Mapped[uuid.UUID] = mapped_column(ForeignKey('learners.id', ondelete='CASCADE'), primary_key=True)
    window_start: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    requests: Mapped[int] = mapped_column(Integer, nullable=False)


class QuizChallengeSelection(Base):
    __tablename__ = 'quiz_challenge_selections'
    token_hash: Mapped[str] = mapped_column(String(64), primary_key=True)
    challenger_id: Mapped[uuid.UUID] = mapped_column(ForeignKey('learners.id', ondelete='CASCADE'), nullable=False)
    recipient_id: Mapped[uuid.UUID] = mapped_column(ForeignKey('learners.id', ondelete='CASCADE'), nullable=False)
    course_id: Mapped[str] = mapped_column(ForeignKey('certification_paths.id', ondelete='CASCADE'), nullable=False)
    active_only: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False, server_default=text('false'))
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, index=True)


class QuizChallengeNotification(Base):
    __tablename__ = 'quiz_challenge_notifications'
    id = uid()
    learner_id: Mapped[uuid.UUID] = mapped_column(ForeignKey('learners.id', ondelete='CASCADE'), nullable=False, index=True)
    challenge_id: Mapped[uuid.UUID] = mapped_column(ForeignKey('quiz_challenges.id', ondelete='CASCADE'), nullable=False)
    kind: Mapped[str] = mapped_column(String(16), nullable=False)
    created_at = created()
    read_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    __table_args__ = (
        UniqueConstraint('learner_id', 'challenge_id', 'kind', name='uq_challenge_notification'),
        CheckConstraint("kind in ('invitation','results')", name='ck_challenge_notification_kind'),
    )


class QuizChallengePresence(Base):
    """Short-lived online presence used by the active learners challenge list."""
    __tablename__ = 'quiz_challenge_presence'
    learner_id: Mapped[uuid.UUID] = mapped_column(ForeignKey('learners.id', ondelete='CASCADE'), primary_key=True)
    course_id: Mapped[str] = mapped_column(ForeignKey('certification_paths.id', ondelete='CASCADE'), primary_key=True)
    last_seen_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, index=True)
