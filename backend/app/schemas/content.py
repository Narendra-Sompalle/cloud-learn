"""Validated request contracts for catalog and editorial content writes."""

from typing import Literal
from uuid import UUID

from pydantic import Field, HttpUrl, model_validator

from app.schemas.common import RequestModel


class ProviderCreate(RequestModel):
    name: str = Field(min_length=1, max_length=200)


class PathIn(RequestModel):
    id: str = Field(min_length=1, max_length=100)
    provider_id: str = Field(min_length=1, max_length=50)
    slug: str = Field(min_length=1, max_length=150)
    name: str = Field(min_length=1, max_length=200)
    level: str = Field(min_length=1, max_length=80)
    description: str = Field(min_length=1, max_length=5000)
    estimated_hours: int = Field(gt=0, le=10000)
    position: int = Field(default=0, ge=0, le=10000)
    is_published: bool = True


class PathTopicItem(RequestModel):
    topic_id: str = Field(min_length=1, max_length=100)
    position: int = Field(ge=0, le=10000)
    is_required: bool = True


class PathTopicsIn(RequestModel):
    topics: list[PathTopicItem] = Field(max_length=500)

    @model_validator(mode="after")
    def ensure_unique_topics_and_positions(self):
        topic_ids = [item.topic_id for item in self.topics]
        positions = [item.position for item in self.topics]
        if len(topic_ids) != len(set(topic_ids)):
            raise ValueError("topic_id values must be unique")
        if len(positions) != len(set(positions)):
            raise ValueError("position values must be unique")
        return self


class PathCredentialItem(RequestModel):
    credential_id: UUID
    position: int = Field(ge=0, le=10000)
    is_primary: bool = False


class PathCredentialsIn(RequestModel):
    credentials: list[PathCredentialItem] = Field(max_length=100)

    @model_validator(mode="after")
    def unique_credentials_and_positions(self):
        ids = [x.credential_id for x in self.credentials]
        positions = [x.position for x in self.credentials]
        if len(ids) != len(set(ids)) or len(positions) != len(set(positions)):
            raise ValueError("credential IDs and positions must be unique")
        return self


class CredentialRecommendationItem(RequestModel):
    recommended_credential_id: UUID
    position: int = Field(ge=0, le=10000)
    rationale: str = Field(min_length=1, max_length=1000)


class CredentialRecommendationsIn(RequestModel):
    recommendations: list[CredentialRecommendationItem] = Field(max_length=100)

    @model_validator(mode="after")
    def unique_credentials_and_positions(self):
        ids = [x.recommended_credential_id for x in self.recommendations]
        positions = [x.position for x in self.recommendations]
        if len(ids) != len(set(ids)) or len(positions) != len(set(positions)):
            raise ValueError("recommended credential IDs and positions must be unique")
        return self


class AdminCredentialIn(RequestModel):
    provider_id: str = Field(min_length=1, max_length=50)
    area: str = Field(min_length=1, max_length=200)
    level: str = Field(default="", max_length=100)
    category_position: int = Field(default=0, ge=0, le=10000)
    code: str | None = Field(default=None, max_length=100)
    name: str = Field(min_length=1, max_length=250)
    url: HttpUrl | None = None
    note: str | None = Field(default=None, max_length=2000)
    kind: str | None = Field(default=None, max_length=100)
    status: Literal["check_availability", "current", "retiring", "retired"] = "current"
    status_note: str | None = Field(default=None, max_length=2000)
    position: int = Field(default=0, ge=0, le=10000)


class AdminQuestionOptionIn(RequestModel):
    option_text: str = Field(min_length=1, max_length=2000)
    is_correct: bool = False
    explanation: str | None = Field(default=None, max_length=4000)


class AdminQuestionIn(RequestModel):
    kind: str = Field(default="multiple_choice", min_length=1, max_length=30)
    prompt: str = Field(min_length=1, max_length=10000)
    explanation: str | None = Field(default=None, max_length=10000)
    concept: str = Field(min_length=1, max_length=500)
    difficulty: str | None = Field(default=None, max_length=50)
    position: int = Field(ge=0, le=10000)
    options: list[AdminQuestionOptionIn] = Field(min_length=2, max_length=10)

    @model_validator(mode="after")
    def require_exactly_one_correct_answer(self):
        if sum(option.is_correct for option in self.options) != 1:
            raise ValueError("Each question must have exactly one correct option")
        return self


class AdminExamIn(RequestModel):
    provider_id: str = Field(min_length=1, max_length=50)
    exam_code: str | None = Field(default=None, max_length=120)
    catalog_key: str = Field(min_length=1, max_length=160)
    name: str = Field(min_length=1, max_length=250)
    level: str = Field(min_length=1, max_length=80)
    availability: Literal["available", "unavailable", "retiring", "retired"] = "available"


class AdminExamQuestionIn(RequestModel):
    topic_id: str | None = Field(default=None, max_length=100)
    domain: str | None = Field(default=None, max_length=200)
    prompt: str = Field(min_length=1, max_length=10000)
    explanation: str | None = Field(default=None, max_length=10000)
    concept: str = Field(min_length=1, max_length=500)
    difficulty: Literal["easy", "medium", "hard"] = "medium"
    source_page: int | None = Field(default=None, ge=1)
    source_question_number: int | None = Field(default=None, ge=1)
    options: list[AdminQuestionOptionIn] = Field(min_length=2, max_length=10)

    @model_validator(mode="after")
    def require_one_correct_option(self):
        if sum(item.is_correct for item in self.options) != 1:
            raise ValueError("Each question must have exactly one correct option")
        return self


class AdminExamQuestionSetIn(RequestModel):
    source_document: str = Field(min_length=1, max_length=255)
    questions: list[AdminExamQuestionIn] = Field(min_length=1, max_length=500)


class TopicIn(RequestModel):
    id: str = Field(min_length=1, max_length=100)
    slug: str = Field(min_length=1, max_length=150)
    title: str = Field(min_length=1, max_length=200)
    duration_minutes: int = Field(gt=0, le=100000)
    summary: str = Field(min_length=1, max_length=2000)
    example: str = Field(min_length=1, max_length=10000)
    simple_explanation: str = Field(min_length=1, max_length=10000)
    simple_example: str = Field(min_length=1, max_length=10000)


class TopicCreate(RequestModel):
    """Admin-friendly topic creation; detailed lesson text can be added later."""
    id: str | None = Field(default=None, min_length=1, max_length=100)
    slug: str = Field(min_length=1, max_length=150)
    title: str = Field(min_length=1, max_length=200)
    duration_minutes: int = Field(default=60, gt=0, le=100000)
    summary: str | None = Field(default=None, max_length=2000)
    example: str | None = Field(default=None, max_length=10000)
    simple_explanation: str | None = Field(default=None, max_length=10000)
    simple_example: str | None = Field(default=None, max_length=10000)

    @model_validator(mode="after")
    def fill_starter_lesson_content(self):
        self.id = self.id or self.slug
        self.summary = self.summary or f"Learning material about {self.title}."
        self.example = self.example or f"Review the supplied materials and apply the concepts about {self.title}."
        self.simple_explanation = self.simple_explanation or self.summary
        self.simple_example = self.simple_example or self.example
        return self


class BlogFields(RequestModel):
    topic_id: str = Field(min_length=1, max_length=100)
    title: str = Field(min_length=1, max_length=250)
    slug: str = Field(min_length=1, max_length=180)
    summary: str = Field(min_length=1, max_length=2000)
    body: str = Field(min_length=1, max_length=200000)
    content_format: Literal["markdown", "html", "text"] = "markdown"


class BlogCreate(BlogFields):
    status: Literal["draft", "published"] = "draft"


class BlogUpdate(BlogFields):
    status: Literal["draft", "published", "archived"] = "draft"


# Kept as a compatibility alias for clients importing the earlier schema name.
BlogIn = BlogUpdate


class LinkIn(RequestModel):
    topic_id: str = Field(min_length=1, max_length=100)
    provider_id: str = Field(min_length=1, max_length=50)
    title: str = Field(min_length=1, max_length=250)
    topic_label: str = Field(min_length=1, max_length=200)
    url: HttpUrl
    is_sample: bool = False
    position: int = Field(default=0, ge=0, le=10000)
