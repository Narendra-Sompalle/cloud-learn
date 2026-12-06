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


class BlogPost(Base):
    __tablename__ = "blog_posts"
    id = uid()
    topic_id: Mapped[str] = mapped_column(
        ForeignKey("topics.id", ondelete="CASCADE"), index=True
    )
    title: Mapped[str] = mapped_column(Text, nullable=False)
    slug: Mapped[str] = mapped_column(String(200), unique=True, nullable=False)
    summary: Mapped[str] = mapped_column(Text, nullable=False)
    body: Mapped[str] = mapped_column(Text, nullable=False)
    content_format: Mapped[str] = mapped_column(Text, default="markdown")
    version: Mapped[int] = mapped_column(Integer, default=1)
    status: Mapped[str] = mapped_column(String(20), default="draft")
    author_type: Mapped[str] = mapped_column(String(20), default="human")
    published_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at = created()
    updated_at = updated()
    __table_args__ = (
        CheckConstraint("status in ('draft','published','archived')"),
        CheckConstraint("author_type in ('human','ai')"),
    )
    topic = relationship("Topic", back_populates="blog_posts")
    versions = relationship(
        "BlogPostVersion",
        back_populates="blog_post",
        cascade="all, delete-orphan",
        order_by="BlogPostVersion.version",
    )


class BlogPostVersion(Base):
    __tablename__ = "blog_post_versions"
    id = uid()
    blog_post_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("blog_posts.id", ondelete="CASCADE"), index=True
    )
    version: Mapped[int] = mapped_column(Integer, nullable=False)
    body: Mapped[str] = mapped_column(Text, nullable=False)
    created_at = created()
    __table_args__ = (UniqueConstraint("blog_post_id", "version"),)
    blog_post = relationship("BlogPost", back_populates="versions")
    generation_runs = relationship("AIGenerationRun", back_populates="source_version")
