from datetime import datetime, timezone
import uuid

import pytest
from fastapi import HTTPException

from app import models as m
from app.api.routes import learners as learner_routes
from app.main import create_app
from app.schemas import ProgressUpdate


def seed_learner(db_factory, with_path=False, topic_count=0):
    with db_factory() as db:
        learner = m.Learner(display_name="Dashboard test")
        db.add(learner)
        db.flush()
        topics = []
        if with_path:
            db.add(m.Provider(id="aws", slug="aws", name="AWS"))
            path = m.CertificationPath(
                id="aws-foundations",
                provider_id="aws",
                slug="aws-foundations",
                name="AWS Foundations",
                level="beginner",
                description="Test path",
                estimated_hours=4,
                is_published=True,
            )
            db.add(path)
            db.flush()
            db.add(
                m.LearnerPath(
                    learner_id=learner.id,
                    path_id=path.id,
                    is_active=True,
                )
            )
            for position in range(topic_count):
                topic = m.Topic(
                    id=f"topic-{position}",
                    slug=f"topic-{position}",
                    title=f"Topic {position}",
                    duration_minutes=10,
                    summary="Topic summary",
                    example="Example",
                    simple_explanation="Simple explanation",
                    simple_example="Simple example",
                )
                db.add(topic)
                db.flush()
                db.add(
                    m.PathTopic(
                        path_id=path.id,
                        topic_id=topic.id,
                        position=position,
                        is_required=True,
                    )
                )
                topics.append(topic)
        db.commit()
        return learner.id, [topic.id for topic in topics]


def add_activity(db_factory, learner_id, occurred_at, path_id=None, topic_id=None, label="Did work"):
    with db_factory() as db:
        db.add(
            m.LearningActivity(
                learner_id=learner_id,
                path_id=path_id,
                topic_id=topic_id,
                event_type="progress_updated",
                label=label,
                occurred_at=occurred_at,
            )
        )
        db.commit()


class FrozenDateTime(datetime):
    @classmethod
    def now(cls, tz=None):
        return cls(2026, 10, 24, 12, tzinfo=timezone.utc if tz else None)


def test_weekly_summary_uses_sunday_and_requested_local_dates(db_factory, monkeypatch):
    monkeypatch.setattr(learner_routes, "datetime", FrozenDateTime)
    learner_id, _ = seed_learner(db_factory)
    local_days_as_utc = [
        "2026-10-19T20:00:00+00:00",  # Oct 20 in India
        "2026-10-20T20:00:00+00:00",  # Oct 21 in India
        "2026-10-22T20:00:00+00:00",  # Oct 23 in India
        "2026-10-23T20:00:00+00:00",  # Oct 24 in India
    ]
    for value in local_days_as_utc:
        add_activity(db_factory, learner_id, datetime.fromisoformat(value))

    with db_factory() as db:
        response = learner_routes.activity_summary(
            learner_id, None, 330, 4, db
        )

    assert response.week_start.isoformat() == "2026-10-18"
    assert response.week_end.isoformat() == "2026-10-24"
    assert response.goal_days == 4
    assert response.active_days_count == 4
    assert response.current_streak_days == 2
    assert [day.date.isoformat() for day in response.days if day.is_active] == [
        "2026-10-20", "2026-10-21", "2026-10-23", "2026-10-24"
    ]


def test_explicit_week_start_and_goal_bounds(db_factory):
    learner_id, _ = seed_learner(db_factory)
    with db_factory() as db:
        response = learner_routes.activity_summary(
            learner_id, datetime.fromisoformat("2026-10-04").date(), 0, 7, db
        )
        assert response.week_start.isoformat() == "2026-10-04"
        assert response.week_end.isoformat() == "2026-10-10"
        for invalid_goal in (0, 8):
            with pytest.raises(HTTPException) as error:
                learner_routes.activity_summary(
                    learner_id, None, 0, invalid_goal, db
                )
            assert error.value.status_code == 422


def test_activity_date_filters_are_inclusive_in_local_timezone(db_factory):
    learner_id, _ = seed_learner(db_factory)
    add_activity(
        db_factory,
        learner_id,
        datetime.fromisoformat("2026-10-19T20:00:00+00:00"),
        label="start of local day",
    )
    add_activity(
        db_factory,
        learner_id,
        datetime.fromisoformat("2026-10-20T18:29:00+00:00"),
        label="end of local day",
    )
    add_activity(
        db_factory,
        learner_id,
        datetime.fromisoformat("2026-10-20T18:31:00+00:00"),
        label="next local day",
    )
    with db_factory() as db:
        response = learner_routes.activity(
            learner_id,
            50,
            0,
            datetime.fromisoformat("2026-10-20").date(),
            datetime.fromisoformat("2026-10-20").date(),
            330,
            db,
        )
    assert [item.label for item in response] == ["end of local day", "start of local day"]

    with db_factory() as db, pytest.raises(HTTPException) as error:
        learner_routes.activity(
            learner_id,
            50,
            0,
            datetime.fromisoformat("2026-10-22").date(),
            datetime.fromisoformat("2026-10-20").date(),
            0,
            db,
        )
    assert error.value.status_code == 422


def test_empty_activity_dashboard_and_missing_learner(db_factory):
    learner_id, _ = seed_learner(db_factory)
    with db_factory() as db:
        response = learner_routes.dashboard(learner_id, None, 0, 4, 10, db)
        assert response.active_path_id is None
        assert response.up_next is None
        assert response.revisit is None
        assert response.recent_activity == []
        assert response.weekly_streak.active_days_count == 0
        with pytest.raises(HTTPException) as error:
            learner_routes.dashboard(uuid.uuid4(), None, 0, 4, 10, db)
        assert error.value.status_code == 404
        with pytest.raises(HTTPException) as error:
            learner_routes.activity_summary(uuid.uuid4(), None, 0, 4, db)
        assert error.value.status_code == 404


def test_dashboard_recommendations_do_not_duplicate_and_include_activity_metadata(db_factory):
    learner_id, topic_ids = seed_learner(db_factory, with_path=True, topic_count=3)
    with db_factory() as db:
        db.add_all(
            [
                m.TopicProgress(
                    learner_id=learner_id,
                    path_id="aws-foundations",
                    topic_id=topic_ids[0],
                    status="needs_review",
                ),
                m.TopicProgress(
                    learner_id=learner_id,
                    path_id="aws-foundations",
                    topic_id=topic_ids[1],
                    status="learning",
                ),
                m.LearnerTopicInsight(
                    learner_id=learner_id,
                    topic_id=topic_ids[1],
                    concept="Concept",
                    incorrect_count=2,
                    total_count=3,
                    mastery_score=33.33,
                ),
            ]
        )
        db.commit()
    add_activity(
        db_factory,
        learner_id,
        datetime.fromisoformat("2026-10-23T10:00:00+00:00"),
        path_id="aws-foundations",
        topic_id=topic_ids[2],
        label="Latest event",
    )
    add_activity(
        db_factory,
        learner_id,
        datetime.fromisoformat("2026-10-22T10:00:00+00:00"),
        path_id="aws-foundations",
        topic_id=topic_ids[1],
        label="Older event",
    )

    with db_factory() as db:
        response = learner_routes.dashboard(learner_id, None, 0, 4, 1, db)
    assert response.revisit.topic_id == topic_ids[0]
    assert response.revisit.reason == "needs_review"
    assert response.up_next.topic_id == topic_ids[1]
    assert response.up_next.topic_id != response.revisit.topic_id
    assert len(response.recent_activity) == 1
    assert response.recent_activity[0].label == "Latest event"
    assert response.recent_activity[0].topic_title == "Topic 2"
    assert response.recent_activity[0].path_name == "AWS Foundations"


def test_dashboard_low_mastery_recommendation_is_not_also_up_next(db_factory):
    learner_id, topic_ids = seed_learner(db_factory, with_path=True, topic_count=3)
    with db_factory() as db:
        db.add(
            m.LearnerTopicInsight(
                learner_id=learner_id,
                topic_id=topic_ids[0],
                concept="Weak concept",
                incorrect_count=2,
                total_count=3,
                mastery_score=40,
            )
        )
        db.commit()
    with db_factory() as db:
        response = learner_routes.dashboard(learner_id, None, 0, 4, 10, db)
    assert response.revisit.topic_id == topic_ids[0]
    assert response.revisit.reason == "low_mastery"
    assert response.up_next.topic_id == topic_ids[1]


def test_progress_retry_does_not_duplicate_activity(db_factory):
    learner_id, topic_ids = seed_learner(db_factory, with_path=True, topic_count=1)
    with db_factory() as db:
        learner_routes.update_progress(
            learner_id,
            "aws-foundations",
            topic_ids[0],
            ProgressUpdate(status="learning"),
            db,
        )
        learner_routes.update_progress(
            learner_id,
            "aws-foundations",
            topic_ids[0],
            ProgressUpdate(status="learning"),
            db,
        )
        activities = db.query(m.LearningActivity).filter_by(learner_id=learner_id).all()
        assert len(activities) == 1


def test_reactivating_same_path_does_not_duplicate_activity(db_factory):
    learner_id, _ = seed_learner(db_factory, with_path=True, topic_count=0)
    with db_factory() as db:
        path = db.get(m.LearnerPath, (learner_id, "aws-foundations"))
        path.is_active = False
        db.commit()
        learner_routes.set_active(learner_id, "aws-foundations", db)
        learner_routes.set_active(learner_id, "aws-foundations", db)
        activities = db.query(m.LearningActivity).filter_by(learner_id=learner_id).all()
        assert len(activities) == 1
        assert activities[0].event_type == "path_activated"


def test_openapi_documents_dashboard_query_bounds():
    schema = create_app().openapi()
    operation = schema["paths"]["/api/v1/learners/{learner_id}/dashboard"]["get"]
    params = {param["name"]: param for param in operation["parameters"]}
    assert params["timezone_offset_minutes"]["schema"]["minimum"] == -840
    assert params["timezone_offset_minutes"]["schema"]["maximum"] == 840
    assert params["goal_days"]["schema"]["minimum"] == 1
    assert params["goal_days"]["schema"]["maximum"] == 7
    assert params["activity_limit"]["schema"]["minimum"] == 1
    assert params["activity_limit"]["schema"]["maximum"] == 50
