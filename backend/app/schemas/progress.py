"""Learner progress write schemas."""

from typing import Literal

from app.schemas.common import RequestModel


class ProgressUpdate(RequestModel):
    status: Literal["not_started", "learning", "needs_review", "mastered"]
