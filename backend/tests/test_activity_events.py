import uuid

import pytest
from fastapi import HTTPException, Response
from pydantic import ValidationError
from starlette.requests import Request

from app import models as m
from app.api.dependencies import require_owned_learner_request
from app.api.routes import learners as learner_routes
from app.schemas import ActivityEventIn
from app.services.auth import get_current_auth_session


def activity_fixture(db_factory):
    with db_factory() as db:
        db.add(m.Provider(id="aws", slug="aws", name="AWS"))
        path = m.CertificationPath(
            id="aws-fundamentals",
            provider_id="aws",
            slug="aws-fundamentals",
            name="AWS Fundamentals",
            level="beginner",
            description="Test path",
            estimated_hours=3,
            is_published=True,
        )
        topic = m.Topic(
            id="topic-storage",
            slug="storage",
            title="Storage Basics",
            duration_minutes=10,
            summary="Storage summary",
            example="Example",
            simple_explanation="Simple explanation",
            simple_example="Simple example",
        )
        db.add_all([path, topic])
        learner = m.Learner(display_name="Activity learner")
        user = m.CloudpathUser(email="activity@example.com", password_hash="hashed")
        db.add_all([learner, user])
        db.flush()
        learner.user_id = user.id
        db.add_all([
            m.PathTopic(path_id=path.id, topic_id=topic.id, position=0, is_required=True),
            m.LearnerPath(learner_id=learner.id, path_id=path.id, is_active=True),
        ])
        db.commit()
        return learner.id, user.id, path.id, topic.id


def event_body(event_id=None, event_type="lesson_opened", path_id="aws-fundamentals",
               topic_id="topic-storage"):
    return ActivityEventIn(
        event_id=event_id or uuid.uuid4(),
        event_type=event_type,
        path_id=path_id,
        topic_id=topic_id,
    )


def test_recorded_event_is_deduplicated_and_shows_in_feed_dashboard(db_factory):
    learner_id, _, path_id, topic_id = activity_fixture(db_factory)
    event_id = uuid.uuid4()
    payload = event_body(event_id=event_id, event_type="quiz_attempted")

    with db_factory() as db:
        first = learner_routes.record_activity(learner_id, payload, Response(), db)
        replay_response = Response()
        replay = learner_routes.record_activity(learner_id, payload, replay_response, db)
        assert first.id == replay.id
        assert replay_response.status_code == 200
        assert first.event_id == event_id
        assert first.label == "Attempted quiz: Storage Basics"
        assert db.query(m.LearningActivity).filter_by(
            learner_id=learner_id, event_id=event_id
        ).count() == 1

        feed = learner_routes.activity(learner_id, 50, 0, None, None, 0, db)
        dashboard = learner_routes.dashboard(learner_id, None, 0, 4, 10, db)

    assert feed[0].id == first.id
    assert dashboard.recent_activity[0].id == first.id
    assert dashboard.recent_activity[0].topic_title == "Storage Basics"
    assert dashboard.recent_activity[0].path_name == "AWS Fundamentals"
    assert dashboard.weekly_streak.active_days_count >= 1
    assert (path_id, topic_id) == (first.path_id, first.topic_id)


def test_event_id_cannot_be_reused_for_different_event(db_factory):
    learner_id, _, _, _ = activity_fixture(db_factory)
    event_id = uuid.uuid4()
    with db_factory() as db:
        learner_routes.record_activity(
            learner_id, event_body(event_id=event_id), Response(), db
        )
        with pytest.raises(HTTPException) as conflict:
            learner_routes.record_activity(
                learner_id,
                event_body(event_id=event_id, event_type="quiz_attempted"),
                Response(),
                db,
            )
    assert conflict.value.status_code == 409


def test_invalid_event_and_nonmember_topic_are_rejected(db_factory):
    learner_id, _, _, _ = activity_fixture(db_factory)
    with pytest.raises(ValidationError):
        event_body(event_type="certificate_downloaded")
    with db_factory() as db:
        with pytest.raises(HTTPException) as invalid_topic:
            learner_routes.record_activity(
                learner_id,
                event_body(topic_id="not-in-this-path"),
                Response(),
                db,
            )
    assert invalid_topic.value.status_code == 404


def test_event_endpoint_requires_owner_and_authenticated_learner(db_factory):
    learner_id, user_id, path_id, topic_id = activity_fixture(db_factory)
    with db_factory() as db:
        owner = db.get(m.CloudpathUser, user_id)
        scope = {
            "type": "http",
            "method": "POST",
            "path": f"/api/v1/learners/{learner_id}/activity",
            "query_string": b"",
            "headers": [],
            "path_params": {"learner_id": str(learner_id)},
        }
        request = Request(scope)
        assert require_owned_learner_request(request, db, owner) is None

        another_user = m.CloudpathUser(
            email="other-activity@example.com", password_hash="hashed"
        )
        db.add(another_user)
        db.commit()
        with pytest.raises(HTTPException) as denied:
            require_owned_learner_request(request, db, another_user)
        assert denied.value.status_code == 404

        with pytest.raises(HTTPException) as missing_auth:
            get_current_auth_session(request, None, db)
        assert missing_auth.value.status_code == 401

        assert (path_id, topic_id) == ("aws-fundamentals", "topic-storage")


def test_write_disabled_blocks_activity_event(db_factory, monkeypatch):
    learner_id, _, _, _ = activity_fixture(db_factory)
    monkeypatch.setattr(learner_routes.settings, "public_writes_enabled", False)
    with db_factory() as db:
        with pytest.raises(HTTPException) as disabled:
            learner_routes.record_activity(
                learner_id, event_body(), Response(), db
            )
    assert disabled.value.status_code == 503
