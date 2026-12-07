import uuid
from datetime import date, datetime
from sqlalchemy import (
    Boolean, CheckConstraint, Date, DateTime, ForeignKey, ForeignKeyConstraint, Index, Integer, LargeBinary,
    Numeric, String, Text, UniqueConstraint, func,
)
from sqlalchemy.dialects.postgresql import UUID, JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship
from app.database.base import Base
from app.models.base import created, uid, updated


class Provider(Base):
    __tablename__ = "providers"
    id: Mapped[str] = mapped_column(Text, primary_key=True)
    slug: Mapped[str] = mapped_column(String(120), unique=True, nullable=False)
    name: Mapped[str] = mapped_column(Text, unique=True, nullable=False)
    created_at = created()
    updated_at = updated()
    certification_paths = relationship("CertificationPath", back_populates="provider")
    journeys = relationship("CertificationJourney", back_populates="provider")
    documentation_links = relationship("DocumentationLink", back_populates="provider")
    credential_categories = relationship(
        "CredentialCategory", back_populates="provider"
    )
    credential_pathways = relationship("CredentialPathway", back_populates="provider")
    certification_exams = relationship(
        "CertificationExam", back_populates="provider", order_by="CertificationExam.exam_code"
    )
    # Credential references are attached through categories, which carry provider identity.


class CertificationPath(Base):
    __tablename__ = "certification_paths"
    id: Mapped[str] = mapped_column(Text, primary_key=True)
    provider_id: Mapped[str] = mapped_column(
        ForeignKey("providers.id", ondelete="RESTRICT"), nullable=False, index=True
    )
    slug: Mapped[str] = mapped_column(String(160), unique=True, nullable=False)
    name: Mapped[str] = mapped_column(Text, nullable=False)
    level: Mapped[str] = mapped_column(Text, nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False)
    estimated_hours: Mapped[int] = mapped_column(Integer, nullable=False)
    position: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    is_published: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    created_at = created()
    updated_at = updated()
    provider = relationship("Provider", back_populates="certification_paths")
    topics = relationship(
        "PathTopic",
        back_populates="path",
        cascade="all, delete-orphan",
        order_by="PathTopic.position",
    )
    assets = relationship(
        "CertificationAsset", back_populates="path", cascade="all, delete-orphan"
    )
    learner_paths = relationship("LearnerPath", back_populates="path")
    practice_test_attempts = relationship(
        "PracticeTestAttempt",
        back_populates="learning_path",
        foreign_keys="PracticeTestAttempt.learning_path_id",
    )
    credential_links = relationship(
        "PathCredential", back_populates="path", cascade="all, delete-orphan",
        order_by="PathCredential.position",
    )


class CertificationJourney(Base):
    __tablename__ = "certification_journeys"
    id: Mapped[str] = mapped_column(Text, primary_key=True)
    provider_id: Mapped[str] = mapped_column(
        ForeignKey("providers.id", ondelete="RESTRICT"), nullable=False, index=True
    )
    area: Mapped[str | None] = mapped_column(Text, nullable=True)
    role: Mapped[str] = mapped_column(Text, nullable=False, index=True)
    title: Mapped[str] = mapped_column(Text, nullable=False)
    summary: Mapped[str] = mapped_column(Text, nullable=False)
    created_at = created()
    updated_at = updated()
    provider = relationship("Provider", back_populates="journeys")
    steps = relationship(
        "CertificationJourneyStep",
        back_populates="journey",
        cascade="all, delete-orphan",
        order_by="CertificationJourneyStep.position",
    )


class CertificationJourneyStep(Base):
    __tablename__ = "certification_journey_steps"
    id = uid()
    journey_id: Mapped[str] = mapped_column(
        ForeignKey("certification_journeys.id", ondelete="CASCADE"), index=True
    )
    position: Mapped[int] = mapped_column(Integer, nullable=False)
    name: Mapped[str] = mapped_column(Text, nullable=False)
    exam: Mapped[str] = mapped_column(Text, nullable=False)
    note: Mapped[str] = mapped_column(Text, nullable=False)
    url: Mapped[str] = mapped_column(Text, nullable=False)
    is_optional: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    is_required: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    __table_args__ = (UniqueConstraint("journey_id", "position"),)
    journey = relationship("CertificationJourney", back_populates="steps")


class CredentialCategory(Base):
    __tablename__ = "credential_categories"
    id = uid()
    provider_id: Mapped[str] = mapped_column(
        ForeignKey("providers.id", ondelete="RESTRICT"), index=True
    )
    area: Mapped[str] = mapped_column(Text, nullable=False)
    level: Mapped[str] = mapped_column(Text, nullable=False, default="")
    position: Mapped[int] = mapped_column(Integer, nullable=False)
    created_at = created()
    updated_at = updated()
    __table_args__ = (UniqueConstraint("provider_id", "area", "level"),)
    provider = relationship("Provider", back_populates="credential_categories")
    credentials = relationship(
        "Credential",
        back_populates="category",
        cascade="all, delete-orphan",
        order_by="Credential.position",
    )


class Credential(Base):
    __tablename__ = "credentials"
    id = uid()
    category_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("credential_categories.id", ondelete="CASCADE"), index=True
    )
    code: Mapped[str | None] = mapped_column(Text)
    name: Mapped[str] = mapped_column(Text, nullable=False)
    # Microsoft credential entries in the frontend do not provide a URL.
    url: Mapped[str | None] = mapped_column(Text, nullable=True)
    note: Mapped[str | None] = mapped_column(Text)
    kind: Mapped[str | None] = mapped_column(Text)
    status: Mapped[str] = mapped_column(
        String(30), default="check_availability", nullable=False
    )
    status_note: Mapped[str | None] = mapped_column(Text)
    status_effective_at: Mapped[date | None] = mapped_column(Date, nullable=True)
    position: Mapped[int] = mapped_column(Integer, nullable=False)
    __table_args__ = (
        CheckConstraint(
            "status in ('check_availability','current','retiring','retired')"
        ),
    )
    category = relationship("CredentialCategory", back_populates="credentials")
    path_links = relationship("PathCredential", back_populates="credential", cascade="all, delete-orphan")
    roadmap_sources = relationship("CredentialRecommendation", foreign_keys="CredentialRecommendation.source_credential_id", back_populates="source_credential", cascade="all, delete-orphan")
    roadmap_targets = relationship("CredentialRecommendation", foreign_keys="CredentialRecommendation.recommended_credential_id", back_populates="recommended_credential", cascade="all, delete-orphan")


class PathCredential(Base):
    __tablename__ = "path_credentials"
    path_id: Mapped[str] = mapped_column(ForeignKey("certification_paths.id", ondelete="CASCADE"), primary_key=True)
    credential_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("credentials.id", ondelete="CASCADE"), primary_key=True)
    position: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    is_primary: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    __table_args__ = (UniqueConstraint("path_id", "position", name="uq_path_credentials_position"), CheckConstraint("position >= 0"))
    path = relationship("CertificationPath", back_populates="credential_links")
    credential = relationship("Credential", back_populates="path_links")


class CredentialRecommendation(Base):
    __tablename__ = "credential_recommendations"
    id = uid()
    source_credential_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("credentials.id", ondelete="CASCADE"), nullable=False, index=True)
    recommended_credential_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("credentials.id", ondelete="CASCADE"), nullable=False, index=True)
    position: Mapped[int] = mapped_column(Integer, nullable=False)
    rationale: Mapped[str] = mapped_column(Text, nullable=False)
    __table_args__ = (
        UniqueConstraint("source_credential_id", "recommended_credential_id", name="uq_credential_recommendation_pair"),
        UniqueConstraint("source_credential_id", "position", name="uq_credential_recommendation_position"),
        CheckConstraint("source_credential_id <> recommended_credential_id"),
        CheckConstraint("position >= 0"),
    )
    source_credential = relationship("Credential", foreign_keys=[source_credential_id], back_populates="roadmap_sources")
    recommended_credential = relationship("Credential", foreign_keys=[recommended_credential_id], back_populates="roadmap_targets")


class CredentialPrerequisite(Base):
    """A credential that must precede another; distinct from suggested next steps."""
    __tablename__ = "credential_prerequisites"
    credential_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("credentials.id", ondelete="CASCADE"), primary_key=True
    )
    prerequisite_credential_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("credentials.id", ondelete="CASCADE"), primary_key=True
    )
    created_at = created()
    __table_args__ = (
        CheckConstraint("credential_id <> prerequisite_credential_id", name="ck_credential_prerequisite_not_self"),
        Index("ix_credential_prerequisites_prerequisite", "prerequisite_credential_id"),
    )


class CredentialPathway(Base):
    __tablename__ = "credential_pathways"
    id = uid()
    provider_id: Mapped[str] = mapped_column(
        ForeignKey("providers.id", ondelete="RESTRICT"), index=True
    )
    title: Mapped[str] = mapped_column(Text, nullable=False)
    position: Mapped[int] = mapped_column(Integer, nullable=False)
    created_at = created()
    updated_at = updated()
    provider = relationship("Provider", back_populates="credential_pathways")
    steps = relationship(
        "CredentialPathwayStep",
        back_populates="pathway",
        cascade="all, delete-orphan",
        order_by="CredentialPathwayStep.position",
    )


class CredentialPathwayStep(Base):
    __tablename__ = "credential_pathway_steps"
    id = uid()
    pathway_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("credential_pathways.id", ondelete="CASCADE"), index=True
    )
    position: Mapped[int] = mapped_column(Integer, nullable=False)
    label: Mapped[str] = mapped_column(Text, nullable=False)
    __table_args__ = (UniqueConstraint("pathway_id", "position"),)
    pathway = relationship("CredentialPathway", back_populates="steps")


class Topic(Base):
    __tablename__ = "topics"
    id: Mapped[str] = mapped_column(Text, primary_key=True)
    slug: Mapped[str] = mapped_column(String(160), unique=True, nullable=False)
    title: Mapped[str] = mapped_column(Text, nullable=False)
    duration_minutes: Mapped[int] = mapped_column(Integer, nullable=False)
    summary: Mapped[str] = mapped_column(Text, nullable=False)
    example: Mapped[str] = mapped_column(Text, nullable=False)
    simple_explanation: Mapped[str] = mapped_column(Text, nullable=False)
    simple_example: Mapped[str] = mapped_column(Text, nullable=False)
    content_html: Mapped[str | None] = mapped_column(Text, nullable=True)
    content_status: Mapped[str] = mapped_column(
        String(20), nullable=False, default="published", server_default="published"
    )
    __table_args__ = (
        CheckConstraint(
            "content_status in ('draft','reviewed','published','archived')",
            name="ck_topics_content_status",
        ),
    )
    created_at = created()
    updated_at = updated()
    path_memberships = relationship("PathTopic", back_populates="topic")
    media_files = relationship(
        "TopicMedia", back_populates="topic", cascade="all, delete-orphan",
        order_by="TopicMedia.position",
    )
    blog_posts = relationship(
        "BlogPost", back_populates="topic", cascade="all, delete-orphan"
    )
    terms = relationship(
        "TopicTerm",
        back_populates="topic",
        cascade="all, delete-orphan",
        order_by="TopicTerm.position",
    )
    documentation_links = relationship(
        "DocumentationLink",
        back_populates="topic",
        cascade="all, delete-orphan",
        order_by="DocumentationLink.position",
    )
    quizzes = relationship("Quiz", back_populates="topic")
    questions = relationship("Question", back_populates="topic")
    generation_runs = relationship("AIGenerationRun", back_populates="topic")
    exam_questions = relationship("ExamQuestion", back_populates="topic")
    insights = relationship(
        "LearnerTopicInsight", back_populates="topic", cascade="all, delete-orphan"
    )


class PathTopic(Base):
    __tablename__ = "path_topics"
    path_id: Mapped[str] = mapped_column(
        ForeignKey("certification_paths.id", ondelete="CASCADE"), primary_key=True
    )
    topic_id: Mapped[str] = mapped_column(
        ForeignKey("topics.id", ondelete="RESTRICT"), primary_key=True
    )
    position: Mapped[int] = mapped_column(Integer, nullable=False)
    is_required: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    __table_args__ = (
        UniqueConstraint("path_id", "position"),
        CheckConstraint("position >= 0"),
    )
    path = relationship("CertificationPath", back_populates="topics")
    topic = relationship("Topic", back_populates="path_memberships")


class TopicTerm(Base):
    __tablename__ = "topic_terms"
    id = uid()
    topic_id: Mapped[str] = mapped_column(
        ForeignKey("topics.id", ondelete="CASCADE"), index=True
    )
    term: Mapped[str] = mapped_column(Text, nullable=False)
    position: Mapped[int] = mapped_column(Integer, nullable=False)
    topic = relationship("Topic", back_populates="terms")


class TopicMedia(Base):
    __tablename__ = "topic_media"
    id = uid()
    topic_id: Mapped[str] = mapped_column(
        ForeignKey("topics.id", ondelete="CASCADE"), index=True
    )
    mime_type: Mapped[str] = mapped_column(String(40), nullable=False)
    content: Mapped[bytes] = mapped_column(LargeBinary, nullable=False)
    position: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    created_at = created()
    __table_args__ = (
        CheckConstraint("position >= 0", name="ck_topic_media_position"),
        UniqueConstraint("topic_id", "position", name="uq_topic_media_position"),
    )
    topic = relationship("Topic", back_populates="media_files")


class DocumentationLink(Base):
    __tablename__ = "documentation_links"
    id = uid()
    topic_id: Mapped[str] = mapped_column(
        ForeignKey("topics.id", ondelete="CASCADE"), index=True
    )
    provider_id: Mapped[str] = mapped_column(
        ForeignKey("providers.id", ondelete="RESTRICT")
    )
    title: Mapped[str] = mapped_column(Text, nullable=False)
    topic_label: Mapped[str] = mapped_column(Text, nullable=False)
    url: Mapped[str] = mapped_column(Text, nullable=False)
    is_sample: Mapped[bool] = mapped_column(Boolean, default=False)
    position: Mapped[int] = mapped_column(Integer, default=0)
    topic = relationship("Topic", back_populates="documentation_links")
    provider = relationship("Provider", back_populates="documentation_links")


class CertificationAsset(Base):
    __tablename__ = "certification_assets"
    id = uid()
    certification_path_id: Mapped[str] = mapped_column(
        ForeignKey("certification_paths.id", ondelete="CASCADE"), index=True
    )
    asset_type: Mapped[str] = mapped_column(String(20), nullable=False)
    storage_provider: Mapped[str] = mapped_column(String(40), nullable=False)
    storage_key: Mapped[str] = mapped_column(Text, nullable=False)
    public_url: Mapped[str | None] = mapped_column(Text)
    content: Mapped[bytes | None] = mapped_column(LargeBinary, deferred=True)
    mime_type: Mapped[str] = mapped_column(Text, nullable=False)
    alt_text: Mapped[str] = mapped_column(Text, nullable=False)
    is_primary: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at = created()
    updated_at = updated()
    path = relationship("CertificationPath", back_populates="assets")
