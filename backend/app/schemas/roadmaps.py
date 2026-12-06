from datetime import date
from uuid import UUID

from pydantic import Field, model_validator

from app.schemas.common import RequestModel


class AdminRoadmapStepIn(RequestModel):
    name: str = Field(min_length=1, max_length=250)
    exam: str = Field(min_length=1, max_length=120)
    note: str = Field(default="", max_length=2000)
    url: str = Field(default="", max_length=2000)
    optional: bool = False
    required: bool = False


class AdminRoadmapIn(RequestModel):
    provider_id: str = Field(min_length=1, max_length=50)
    area: str = Field(min_length=1, max_length=200)
    role: str = Field(min_length=1, max_length=200)
    title: str = Field(min_length=1, max_length=250)
    summary: str = Field(min_length=1, max_length=2000)
    steps: list[AdminRoadmapStepIn] = Field(min_length=1, max_length=50)


class LearnerCredentialIn(RequestModel):
    credential_id: UUID
    earned_at: date
    source: str = Field(default="learner_reported", min_length=1, max_length=40)


class ProviderCertificationIn(RequestModel):
    provider_id: str | None = Field(default=None, min_length=1, max_length=120)
    provider: str | None = Field(default=None, min_length=1, max_length=200)
    credential_id: UUID | None = None
    credential_name: str | None = Field(default=None, min_length=1, max_length=300)
    exam_code: str | None = Field(default=None, min_length=1, max_length=120)
    earned_at: date
    expires_at: date | None = None

    @model_validator(mode="after")
    def validate_certification_identity_and_dates(self):
        if self.expires_at is not None and self.expires_at < self.earned_at:
            raise ValueError("expires_at must be on or after earned_at")
        if self.credential_id is None and not all(
            (self.provider, self.credential_name, self.exam_code)
        ):
            raise ValueError(
                "Provide credential_id or all of provider, credential_name, and exam_code"
            )
        return self
