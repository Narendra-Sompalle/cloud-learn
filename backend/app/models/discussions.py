"""Authenticated community questions, answers, tags and one-vote-per-learner records."""
import uuid
from datetime import datetime
from sqlalchemy import DateTime, ForeignKey, Index, String, Text
from sqlalchemy.orm import Mapped, mapped_column
from app.database.base import Base
from app.models.base import uid, created, updated


class DiscussionQuestion(Base):
    __tablename__ = 'discussion_questions'
    id = uid()
    author_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey('learners.id', ondelete='SET NULL'))
    course_id: Mapped[str | None] = mapped_column(ForeignKey('certification_paths.id', ondelete='SET NULL'))
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    body: Mapped[str] = mapped_column(Text, nullable=False)
    created_at = created()
    updated_at = updated()
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    __table_args__ = (Index('ix_discussion_questions_created', 'created_at'), Index('ix_discussion_questions_author_created', 'author_id', 'created_at'))


class DiscussionAnswer(Base):
    __tablename__ = 'discussion_answers'
    id = uid()
    question_id: Mapped[uuid.UUID] = mapped_column(ForeignKey('discussion_questions.id', ondelete='CASCADE'), nullable=False)
    author_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey('learners.id', ondelete='SET NULL'))
    body: Mapped[str] = mapped_column(Text, nullable=False)
    created_at = created()
    updated_at = updated()
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    __table_args__ = (Index('ix_discussion_answers_question_created', 'question_id', 'created_at'), Index('ix_discussion_answers_author_created', 'author_id', 'created_at'))


class DiscussionTag(Base):
    __tablename__ = 'discussion_tags'
    question_id: Mapped[uuid.UUID] = mapped_column(ForeignKey('discussion_questions.id', ondelete='CASCADE'), primary_key=True)
    tag: Mapped[str] = mapped_column(String(30), primary_key=True)
    __table_args__ = (Index('ix_discussion_tags_tag', 'tag'),)


class DiscussionQuestionVote(Base):
    __tablename__ = 'discussion_question_votes'
    question_id: Mapped[uuid.UUID] = mapped_column(ForeignKey('discussion_questions.id', ondelete='CASCADE'), primary_key=True)
    learner_id: Mapped[uuid.UUID] = mapped_column(ForeignKey('learners.id', ondelete='CASCADE'), primary_key=True)


class DiscussionAnswerVote(Base):
    __tablename__ = 'discussion_answer_votes'
    answer_id: Mapped[uuid.UUID] = mapped_column(ForeignKey('discussion_answers.id', ondelete='CASCADE'), primary_key=True)
    learner_id: Mapped[uuid.UUID] = mapped_column(ForeignKey('learners.id', ondelete='CASCADE'), primary_key=True)
