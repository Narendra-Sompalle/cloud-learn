"""Shared Pydantic bases and standard error response contracts."""

from typing import Any
from pydantic import BaseModel, ConfigDict, Field


class ORM(BaseModel):
    """Allow response models to validate SQLAlchemy model instances."""

    model_config = ConfigDict(from_attributes=True)


class RequestModel(BaseModel):
    """Reject unknown request fields and normalize surrounding whitespace."""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class ValidationIssue(BaseModel):
    loc: list[str | int]
    type: str
    msg: str


class ErrorInfo(BaseModel):
    code: str
    message: str
    details: dict[str, Any] = Field(default_factory=dict)


class ErrorResponse(BaseModel):
    error: ErrorInfo
