import asyncio

import pytest
from fastapi import HTTPException

from app import models as m
from app.api.routes import ai as ai_routes
from app.schemas.ai import GeneratedTopicExplanation
from app.schemas.responses import AIGenerationRunResponse, AITopicExplanationResponse
from app.services import topic_explanation as explanation_service


def seed_topic(db_factory, *, rich_source=True):
    with db_factory() as db:
        topic = m.Topic(
            id="storage-basics",
            slug="storage-basics",
            title="Storage basics",
            duration_minutes=10,
            summary=("Cloud storage keeps data in services built for different jobs."
                     if rich_source else ""),
            example=("A library can keep books on shelves or a notebook on your desk."
                     if rich_source else ""),
            simple_explanation=("Objects are good for files, while disks act more like a drive."
                                if rich_source else ""),
            simple_example=("Keep photos in a library and active notes on your desk."
                            if rich_source else ""),
        )
        db.add(topic)
        db.commit()
        return topic.id


def generated_explanation():
    return GeneratedTopicExplanation(
        explanation=(
            "Cloud storage is a way to keep information on computers managed over the internet. "
            "Different storage types are designed for different kinds of work."
        ),
        analogy="Think of it like choosing a shelf or a desk drawer for different belongings.",
        example="Store photos as files, and use a disk when a running computer needs a drive.",
        key_takeaways=["Choose storage based on how data will be used.", "Files and disks serve different needs."],
    )


def test_explanation_agent_persists_plain_language_output(db_factory, monkeypatch):
    topic_id = seed_topic(db_factory)
    received = {}

    async def fake_explainer(source, focus, model_id):
        received.update(source=source, focus=focus, model_id=model_id)
        return generated_explanation()

    monkeypatch.setattr(explanation_service, "explain_topic", fake_explainer)
    with db_factory() as db:
        result = asyncio.run(explanation_service.explain_topic_for_page(
            db, topic_id, "Compare object and block storage"
        ))
        assert result["status"] == "succeeded"
        assert result["topic_id"] == topic_id
        assert result["analogy"].startswith("Think of it")
        response = AITopicExplanationResponse.model_validate(result)
        run = db.get(m.AIGenerationRun, response.run_id)
        assert run.run_type == "topic_explanation"
        assert run.status == "succeeded"
        assert run.output_snapshot["key_takeaways"]
        assert received["focus"] == "Compare object and block storage"

        run_result = ai_routes.generation_run(run.id, db)
        run_response = AIGenerationRunResponse.model_validate(run_result)
        assert run_response.output.explanation == response.explanation


def test_explanation_generation_handles_missing_topic_and_disabled_ai(db_factory, monkeypatch):
    topic_id = seed_topic(db_factory)
    with db_factory() as db:
        with pytest.raises(HTTPException) as missing:
            asyncio.run(explanation_service.explain_topic_for_page(db, "absent-topic"))
        assert missing.value.status_code == 404

        monkeypatch.setattr(explanation_service.settings, "ai_generation_enabled", False)
        with pytest.raises(HTTPException) as disabled:
            asyncio.run(explanation_service.explain_topic_for_page(db, topic_id))
        assert disabled.value.status_code == 503


def test_insufficient_topic_material_is_recorded(db_factory, monkeypatch):
    topic_id = seed_topic(db_factory, rich_source=False)

    async def insufficient(_source, _focus, _model_id):
        raise explanation_service.InsufficientTopicSource("Not enough topic material.")

    monkeypatch.setattr(explanation_service, "explain_topic", insufficient)
    with db_factory() as db:
        with pytest.raises(HTTPException) as error:
            asyncio.run(explanation_service.explain_topic_for_page(db, topic_id))
        assert error.value.status_code == 422
        run = db.query(m.AIGenerationRun).filter_by(topic_id=topic_id).one()
        assert run.run_type == "topic_explanation"
        assert run.status == "insufficient_source"
