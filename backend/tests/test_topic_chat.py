import asyncio
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest
from fastapi import HTTPException
from google import genai
from google.genai import errors
from sqlalchemy import select

from app import models as m
from app.core.config import settings
from app.schemas.chat import TopicTutorRequest
from app.services.topic_chat import stream_topic_tutor
from test_practice_test_api import seed_practice_bank


@pytest.fixture
def gemini(monkeypatch):
    client = SimpleNamespace(
        models=SimpleNamespace(count_tokens=AsyncMock(return_value=SimpleNamespace(total_tokens=60)),
                               generate_content_stream=AsyncMock()),
        aclose=AsyncMock(),
    )
    monkeypatch.setattr(settings, "google_api_key", "test-gemini-key")
    monkeypatch.setattr(settings, "ai_generation_enabled", True)
    monkeypatch.setattr(genai, "Client", lambda **kwargs: SimpleNamespace(aio=client))
    return client


@pytest.fixture
def tutor_request(db_factory):
    learner_id, path_id, _, _, questions = seed_practice_bank(db_factory)
    return learner_id, TopicTutorRequest(path_id=path_id, topic_id=questions[0][3], message="Explain this concept.")


@pytest.mark.parametrize("provider_status, status, code", [
    (403, 503, "AI_PROVIDER_REQUEST_REJECTED"),
    (404, 503, "AI_PROVIDER_MODEL_UNAVAILABLE"),
    (429, 429, "AI_PROVIDER_QUOTA_EXCEEDED"),
])
def test_provider_failure_before_stream_returns_actionable_error(
    db_factory, gemini, tutor_request, provider_status, status, code,
):
    learner_id, request = tutor_request
    gemini.models.count_tokens.side_effect = errors.ClientError(
        provider_status, {"error": {"message": "private provider details"}},
    )
    with db_factory() as db:
        with pytest.raises(HTTPException) as raised:
            asyncio.run(stream_topic_tutor(db, request, db.get(m.Learner, learner_id)))
        assert raised.value.status_code == status
        assert raised.value.detail["code"] == code
        assert "private provider details" not in str(raised.value.detail)
        assert db.scalar(select(m.AIUsageEvent.id)) is None
    gemini.aclose.assert_awaited_once()


@pytest.mark.parametrize("stream_fails", [False, True])
def test_tutor_stream_settles_usage_on_completion_or_provider_failure(db_factory, gemini, tutor_request, stream_fails):
    learner_id, request = tutor_request

    async def provider_stream():
        yield SimpleNamespace(text="Cloud resources are provided on demand.", candidates=[])
        if stream_fails:
            raise errors.ClientError(429, {"error": {"message": "private provider details"}})

    async def collect_events(db):
        gemini.models.generate_content_stream.return_value = provider_stream()
        events = await stream_topic_tutor(db, request, db.get(m.Learner, learner_id))
        return [event async for event in events]

    with db_factory() as db:
        events = asyncio.run(collect_events(db))
        assert events[0].startswith("event: meta")
        assert events[1].startswith("event: delta")
        usage = db.scalar(select(m.AIUsageEvent))
        run = db.scalar(select(m.AIGenerationRun))
        if stream_fails:
            assert events[2].startswith("event: error")
            assert "AI_PROVIDER_QUOTA_EXCEEDED" in events[2]
            assert "private provider details" not in events[2]
            assert usage.status == run.status == "failed"
            assert db.get(m.AIUsagePeriod, usage.usage_period_id).included_tokens_used == 0
        else:
            assert events[2].startswith("event: done")
            assert usage.status == run.status == "succeeded"
            assert usage.total_tokens > 0
    gemini.aclose.assert_awaited_once()
