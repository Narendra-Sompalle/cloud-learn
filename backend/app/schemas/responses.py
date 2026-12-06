"""Validated response contracts for API endpoints."""

from datetime import date, datetime
from typing import Any, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field
from app.schemas.final_exams import CertificateSummary


class ORMModel(BaseModel):
    model_config = ConfigDict(from_attributes=True)


class HealthLiveResponse(BaseModel):
    status: Literal["ok"]


class HealthReadyResponse(BaseModel):
    status: Literal["ready"]
    database: Literal["ok"]


class ProviderResponse(ORMModel):
    id: str
    slug: str
    name: str


class LearnerProviderCertificationResponse(BaseModel):
    id: UUID
    provider_id: str | None = None
    credential_id: UUID | None = None
    provider: str
    credential_name: str
    exam_code: str
    earned_at: date
    expires_at: date | None = None
    verification_status: Literal["unverified", "pending", "verified", "rejected"]
    source: str


class JourneyStepResponse(BaseModel):
    id: UUID
    credential_id: UUID | None = None
    name: str
    exam: str
    exam_code: str | None = None
    note: str
    url: str
    optional: bool
    required: bool


class JourneyResponse(BaseModel):
    id: str
    provider_id: str
    area: str | None = None
    role: str
    title: str
    summary: str
    steps: list[JourneyStepResponse]


class CredentialResponse(BaseModel):
    id: UUID
    provider_id: str
    code: str | None
    name: str
    url: str | None
    note: str | None
    kind: str | None
    status: Literal["check_availability", "current", "retiring", "retired"]
    status_note: str | None
    status_effective_at: date | None = None
    prerequisite_credential_ids: list[UUID] = []


class CredentialGroupResponse(BaseModel):
    provider_id: str | None = None
    area: str
    level: str
    position: int
    items: list[CredentialResponse]


class PaginationResponse(BaseModel):
    limit: int
    offset: int
    total: int


class CredentialDirectoryResponse(BaseModel):
    items: list[CredentialGroupResponse]
    pagination: PaginationResponse


class CredentialPathwayResponse(BaseModel):
    title: str
    steps: list[str]


class PathSummaryResponse(BaseModel):
    id: str
    provider_id: str
    slug: str
    name: str
    level: str
    description: str
    estimated_hours: int
    position: int
    is_published: bool
    topics_count: int
    credentials: list["PathCredentialResponse"] = []


class PathCredentialResponse(BaseModel):
    id: UUID
    provider_id: str
    provider_name: str
    exam_code: str | None
    name: str
    official_url: str | None
    status: Literal["check_availability", "current", "retiring", "retired"]


class DocumentationLinkResponse(BaseModel):
    title: str
    provider_id: str
    topic_label: str
    url: str
    is_sample: bool


class PublishedBlogResponse(BaseModel):
    id: UUID
    title: str
    slug: str
    summary: str
    body: str
    version: int
    published_at: datetime | None


class TopicResponse(BaseModel):
    id: str
    slug: str
    title: str
    duration_minutes: int
    summary: str
    example: str
    simple_explanation: str
    simple_example: str
    content_html: str | None = None
    terms: list[str]
    documentation_links: list[DocumentationLinkResponse]
    published_blogs: list[PublishedBlogResponse]


class PathTopicResponse(TopicResponse):
    position: int
    is_required: bool


class PathDetailResponse(BaseModel):
    id: str
    provider_id: str
    slug: str
    name: str
    level: str
    description: str
    estimated_hours: int
    position: int
    is_published: bool
    credentials: list[PathCredentialResponse] = []
    topics: list[PathTopicResponse]


class AssetResponse(ORMModel):
    id: UUID
    certification_path_id: str
    asset_type: str
    storage_provider: str
    storage_key: str
    public_url: str | None
    mime_type: str
    alt_text: str
    is_primary: bool
    created_at: datetime
    updated_at: datetime


class ActivePathResponse(BaseModel):
    learner_id: UUID
    active_path_id: str


class LearnerPathResponse(ORMModel):
    path_id: str
    is_active: bool
    started_at: datetime
    status: Literal["in_progress", "completed"] = "in_progress"
    last_activity_at: datetime | None = None
    completed_at: datetime | None


class LearnerProgressResponse(BaseModel):
    active_path_id: str | None
    topic_status: dict[str, str]
    paths: list[LearnerPathResponse]


class ProgressUpdateResponse(BaseModel):
    path_id: str
    topic_id: str
    status: Literal["not_started", "learning", "needs_review", "mastered"]


class SavedTopicResponse(ORMModel):
    learner_id: UUID
    topic_id: str
    created_at: datetime


class SavedTopicToggleResponse(BaseModel):
    topic_id: str
    saved: bool


class ActivityResponse(ORMModel):
    id: UUID
    learner_id: UUID
    path_id: str | None
    topic_id: str | None
    event_id: UUID | None = None
    event_type: str
    label: str
    occurred_at: datetime


class DashboardActivityResponse(ActivityResponse):
    topic_title: str | None = None
    path_name: str | None = None


class ActivityDayResponse(BaseModel):
    date: date
    is_active: bool


class WeeklyStreakResponse(BaseModel):
    week_start: date
    week_end: date
    goal_days: int
    active_days_count: int
    current_streak_days: int
    days: list[ActivityDayResponse]


class DashboardTopicResponse(BaseModel):
    path_id: str
    topic_id: str
    title: str
    slug: str
    summary: str
    duration_minutes: int
    status: str
    reason: str | None = None


class LearnerDashboardResponse(BaseModel):
    active_path_id: str | None
    up_next: DashboardTopicResponse | None
    revisit: DashboardTopicResponse | None
    weekly_streak: WeeklyStreakResponse
    recent_activity: list[DashboardActivityResponse]


class TopicInsightResponse(ORMModel):
    id: UUID
    learner_id: UUID
    topic_id: str
    concept: str
    incorrect_count: int
    total_count: int
    mastery_score: float
    last_assessed_at: datetime
    updated_at: datetime


class AttemptAnswerReviewResponse(BaseModel):
    question_id: UUID
    concept: str
    correct: bool
    selected_option_id: UUID
    correct_option_id: UUID
    explanation: str | None = None
    choice_feedback: list[dict[str, str | None]] = []


class QuizAttemptResponse(BaseModel):
    xp_awarded: int = Field(default=0, ge=0)
    level_reward: dict[str, Any] | None = None
    attempt_id: UUID
    path_id: str | None
    score: int | None
    total: int
    passed: bool | None
    pass_percent: int
    answers: list[AttemptAnswerReviewResponse]
    review_available: bool
    summary_available: bool
    certificate: CertificateSummary | None = None


class QuizAttemptHistoryResponse(ORMModel):
    id: UUID
    learner_id: UUID
    quiz_id: UUID
    topic_id: str
    score: int
    total_questions: int
    passed: bool
    attempted_at: datetime


class AIQuizGenerationResponse(BaseModel):
    run_id: UUID
    quiz_id: UUID
    status: Literal["succeeded"]
    title: str
    questions_count: int


class AIInsufficientSourceResponse(BaseModel):
    status: Literal["insufficient_source"]
    run_id: UUID
    message: str


class AIGeneratedQuestionSummary(BaseModel):
    kind: Literal["multiple_choice", "scenario"]
    prompt: str
    concept: str
    difficulty: str | None
    options: list[str]


class AIGenerationOutputResponse(BaseModel):
    title: str
    questions: list[AIGeneratedQuestionSummary]


class AIExplanationOutputResponse(BaseModel):
    explanation: str
    analogy: str
    example: str
    key_takeaways: list[str]


class AIChatOutputResponse(BaseModel):
    answer: str
    conversation_id: str


class AITopicExplanationResponse(AIExplanationOutputResponse):
    run_id: UUID
    topic_id: str
    status: Literal["succeeded"]


class AIGenerationRunResponse(BaseModel):
    id: UUID
    topic_id: str
    status: Literal["queued", "running", "succeeded", "failed", "insufficient_source"]
    error_message: str | None
    output: AIGenerationOutputResponse | AIExplanationOutputResponse | AIChatOutputResponse | None
    created_at: datetime
    finished_at: datetime | None


class IDSlugResponse(BaseModel):
    id: str
    slug: str


class IDUpdatedResponse(BaseModel):
    id: str
    updated: Literal[True]


class UUIDResponse(BaseModel):
    id: UUID


class BlogWriteResponse(BaseModel):
    id: UUID
    version: int
    status: Literal["draft", "published", "archived"]


class QuizStatusResponse(BaseModel):
    id: UUID
    status: Literal["reviewed", "published", "archived"]


class TopicContentStatusResponse(BaseModel):
    id: str
    status: Literal["draft", "reviewed", "published", "archived"]


class ReplacePathTopicsResponse(BaseModel):
    path_id: str
    topics_count: int


class BlogResponse(ORMModel):
    id: UUID
    topic_id: str
    title: str
    slug: str
    summary: str
    body: str
    content_format: str
    version: int
    status: Literal["draft", "published", "archived"]
    author_type: Literal["human", "ai"]
    published_at: datetime | None


class AssetUpdatedResponse(BaseModel):
    id: UUID
    alt_text: str
    is_primary: bool


class AssetUploadedResponse(BaseModel):
    id: UUID
    storage_key: str
    public_url: str | None
    mime_type: str
