import re
from pydantic import Field, field_validator
from app.schemas.common import RequestModel


class DiscussionQuestionWrite(RequestModel):
    title: str = Field(min_length=5, max_length=200)
    body: str = Field(min_length=10, max_length=10000)
    course_id: str | None = Field(default=None, min_length=1, max_length=100)
    tags: list[str] = Field(default_factory=list, max_length=10)

    @field_validator('tags')
    @classmethod
    def valid_tags(cls, values):
        tags = list(dict.fromkeys(value.strip().lower() for value in values))
        if any(not re.fullmatch(r'[a-z0-9][a-z0-9+.#-]{0,29}', tag) for tag in tags):
            raise ValueError('Use tags of 1–30 letters, numbers, +, ., # or hyphens')
        return tags


class DiscussionAnswerWrite(RequestModel):
    body: str = Field(min_length=2, max_length=10000)


class DiscussionVoteWrite(RequestModel):
    voted: bool


class DiscussionReportWrite(RequestModel):
    reason: str = Field(min_length=5, max_length=1000)


class DiscussionReportResolution(RequestModel):
    remove_content: bool = False
