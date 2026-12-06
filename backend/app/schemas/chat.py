"""Contracts for streamed, lesson-grounded tutor conversations."""

from typing import Literal

from pydantic import Field

from app.schemas.common import RequestModel


class ChatMessage(RequestModel):
    role: Literal["user", "assistant"]
    content: str = Field(min_length=1, max_length=3000)


class TopicTutorRequest(RequestModel):
    path_id: str = Field(min_length=1, max_length=160)
    topic_id: str = Field(min_length=1, max_length=160)
    message: str = Field(min_length=1, max_length=16000)
    purpose: Literal["lesson", "exam_review"] = "lesson"
    history: list[ChatMessage] = Field(default_factory=list, max_length=20)
    conversation_id: str | None = Field(default=None, min_length=1, max_length=120)
