from typing import Literal
from uuid import UUID
from pydantic import Field, model_validator
from app.schemas.common import RequestModel


class ChallengeCreate(RequestModel):
    course_id: str = Field(min_length=1, max_length=100)
    recipient_token: str = Field(min_length=32, max_length=128)
    question_count: Literal[5] = 5
    request_id: UUID | None = None


class ChallengeDecision(RequestModel):
    decision: Literal['accept', 'decline']


class ChallengeAnswer(RequestModel):
    question_id: UUID
    selected_option_id: UUID | None = None
    response: str | list[str] | dict[str, str | list[str]] | None = None
    draft: bool = False

    @model_validator(mode='after')
    def bounded_response(self):
        import json
        if self.selected_option_id is not None and self.response is not None:
            raise ValueError('Use a response or a selected option, not both')
        if len(json.dumps(self.response)) > 20000:
            raise ValueError('Answer is too large')
        return self


class ChallengeSubmission(RequestModel):
    answers: list[ChallengeAnswer] = Field(default_factory=list, max_length=10)

    @model_validator(mode='after')
    def unique_questions(self):
        if len({item.question_id for item in self.answers}) != len(self.answers):
            raise ValueError('Answer each question at most once')
        return self


class ChallengeReport(RequestModel):
    reason: str = Field(min_length=5, max_length=1000)
