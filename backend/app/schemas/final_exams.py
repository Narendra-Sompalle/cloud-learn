"""Contracts for course final exams and certificates."""

from datetime import datetime
from typing import Literal
from uuid import UUID
from pydantic import BaseModel, Field, model_validator
from app.schemas.common import RequestModel


class FinalExamStartRequest(RequestModel):
    question_count: int = Field(ge=1, le=100)
    supervised: bool = False


class FinalExamAnswerIn(RequestModel):
    question_id: UUID
    selected_option_id: UUID


class FinalExamSubmitRequest(RequestModel):
    answers: list[FinalExamAnswerIn] = Field(max_length=100)

    @model_validator(mode="after")
    def unique_questions(self):
        ids = [item.question_id for item in self.answers]
        if len(ids) != len(set(ids)):
            raise ValueError("Each question may only be answered once")
        return self


class FinalExamOption(BaseModel):
    id: UUID
    text: str


class FinalExamQuestion(BaseModel):
    id: UUID
    prompt: str
    concept: str
    difficulty: str
    options: list[FinalExamOption]


class FinalExamStartResponse(BaseModel):
    attempt_id: UUID
    path_id: str
    status: str
    total_questions: int
    questions: list[FinalExamQuestion]


class CertificateSummary(BaseModel):
    id: UUID
    path_id: str
    certificate_number: str
    course_title: str
    provider_name: str
    learner_display_name: str
    score: int
    total_questions: int
    score_percentage: float
    issued_at: datetime
    expires_at: datetime
    download_url: str
    status: Literal["issued", "revoked"]
    validity_status: Literal["valid", "expired", "revoked"]
    completion_source: Literal["final_exam", "topic_quizzes"] = "final_exam"


class FinalExamAnswerResult(BaseModel):
    question_id: UUID
    selected_option_id: UUID | None = None
    is_correct: bool
    correct_option_id: UUID
    explanation: str


class FinalExamSubmitResponse(BaseModel):
    attempt_id: UUID
    status: str
    score: int | None
    total_questions: int
    completed_at: datetime
    pass_threshold: int
    passed: bool | None
    certificate: CertificateSummary | None
    answers: list[FinalExamAnswerResult]
    review_available: bool
    summary_available: bool
    active_path_id: str | None = None


class CertificateDetail(CertificateSummary):
    course_version: int
    final_exam_attempt_id: UUID | None
    pass_threshold: int


class CertificateVerification(BaseModel):
    certificate_number: str
    course_title: str
    provider_name: str
    learner_display_name: str
    issued_at: datetime
    expires_at: datetime
    validity_status: Literal["valid", "expired", "revoked"]

