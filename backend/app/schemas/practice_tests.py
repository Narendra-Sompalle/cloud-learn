"""Request and response contracts for exam-style practice tests."""

from datetime import datetime
from typing import Any, Literal
from uuid import UUID

from pydantic import BaseModel, Field, model_validator

from app.schemas.common import RequestModel


class ExamResponse(BaseModel):
    id: UUID
    provider_id: str
    provider_name: str
    exam_code: str | None
    catalog_key: str
    name: str
    level: str
    availability: Literal["available", "unavailable", "retiring", "retired"]
    question_bank_available: bool
    question_count: int = 0
    question_bank_source: Literal["synthetic", "agent", "curated"] | None


class PracticeTestStartRequest(RequestModel):
    mode: Literal["learning", "exam"]
    learning_path_id: str | None = Field(default=None, min_length=1, max_length=100)
    exam_id: UUID | None = None
    question_count: int = Field(ge=1, le=500)
    question_offset: int = Field(default=0, ge=0, le=500)
    supervised: bool = False

    @model_validator(mode="after")
    def validate_mode_selection(self):
        if self.mode == "learning":
            if not self.learning_path_id or self.exam_id is not None or self.question_offset != 0:
                raise ValueError("learning mode requires learning_path_id and forbids exam_id")
        elif self.exam_id is None or self.learning_path_id is not None:
            raise ValueError("exam mode requires exam_id and forbids learning_path_id")
        return self


class PracticeTestAnswerIn(RequestModel):
    question_id: UUID
    selected_option_id: UUID | None = None
    selected_option_ids: list[UUID] = Field(default_factory=list, max_length=10)
    response: Any = None

    @model_validator(mode="after")
    def validate_selection_shape(self):
        if self.response is not None:
            if self.selected_option_id is not None or self.selected_option_ids:
                raise ValueError("Provide response or option IDs, not both")
            return self
        if self.selected_option_id is not None and self.selected_option_ids:
            raise ValueError("Provide selected_option_id or selected_option_ids, not both")
        if self.selected_option_id is None and not self.selected_option_ids:
            raise ValueError("An answer selection is required")
        if len(self.selected_option_ids) != len(set(self.selected_option_ids)):
            raise ValueError("Selected option IDs must be unique")
        return self


class PracticeTestSubmitRequest(RequestModel):
    answers: list[PracticeTestAnswerIn] = Field(min_length=0, max_length=500)

    @model_validator(mode="after")
    def validate_unique_questions(self):
        ids = [answer.question_id for answer in self.answers]
        if len(ids) != len(set(ids)):
            raise ValueError("Each question may only be answered once")
        return self


class PracticeTestOptionResponse(BaseModel):
    id: UUID
    text: str
    label: str | None = None


class PracticeTestQuestionResponse(BaseModel):
    id: UUID
    source_question_number: int | None = None
    source_page: int | None = None
    question_type: str = "single_choice"
    prompt: str
    instructions: str | None = None
    note: str | None = None
    content: dict = Field(default_factory=dict)
    question_html: str | None = None
    concept: str
    difficulty: str
    options: list[PracticeTestOptionResponse]


class PracticeTestStartResponse(BaseModel):
    id: UUID
    mode: Literal["learning", "exam"]
    status: Literal["in_progress"]
    question_set_id: UUID
    total_questions: int
    questions: list[PracticeTestQuestionResponse]


class PracticeTestAnswerResult(BaseModel):
    question_id: UUID
    is_correct: bool
    selected_option_ids: list[UUID] = Field(default_factory=list)
    response: object | None = None
    correct_option_ids: list[UUID] = Field(default_factory=list)
    correct_response: object | None = None
    explanation: str | None = None


class PracticeTestSubmitResponse(BaseModel):
    attempt_id: UUID
    mode: Literal["learning", "exam"]
    status: Literal["completed"]
    score: int | None
    total_questions: int
    completed_at: datetime
    answers: list[PracticeTestAnswerResult]
    passed: bool | None
    pass_threshold: int
    review_available: bool
    summary_available: bool


class PracticeTestHistoryItem(BaseModel):
    id: UUID
    exam_id: UUID | None
    mode: Literal["learning", "exam"]
    question_set_id: UUID
    question_offset: int
    score: int
    total_questions: int
    score_percentage: float
    passed: bool
    pass_threshold: int
    completed_at: datetime


class PracticeTestReviewResponse(BaseModel):
    id: UUID
    mode: Literal["learning", "exam"]
    status: Literal["completed"]
    question_set_id: UUID
    total_questions: int
    questions: list[PracticeTestQuestionResponse]
    result: PracticeTestSubmitResponse
