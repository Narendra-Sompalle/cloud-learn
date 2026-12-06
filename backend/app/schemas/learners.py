"""Learner request and response schemas."""

from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import Field

from app.schemas.common import ORM, RequestModel


class LearnerCreate(RequestModel):
    display_name: str | None = Field(default=None, min_length=1, max_length=100)


class LearnerOut(ORM):
    id: UUID
    display_name: str | None
    created_at: datetime


class ActivityEventIn(RequestModel):
    event_id: UUID
    event_type: Literal["lesson_opened", "quiz_attempted"]
    path_id: str = Field(min_length=1, max_length=200)
    topic_id: str = Field(min_length=1, max_length=200)
