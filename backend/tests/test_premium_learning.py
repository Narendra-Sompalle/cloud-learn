from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient
from google import genai
from sqlalchemy import select

from app import models as m
from app.core.config import settings
from app.database.session import get_db
from app.main import create_app
from app.services.ai_usage import reserve_usage, settle_usage, usage_snapshot
from app.services.auth import issue_session
from conftest import record_test_subscription_payment
from test_practice_test_api import seed_practice_bank


@pytest.fixture
def premium_app(db_factory, monkeypatch):
    learner_id, path_id, exam_id, _, bank = seed_practice_bank(db_factory)
    monkeypatch.setattr(settings, "ai_generation_enabled", True)
    monkeypatch.setattr(settings, "public_writes_enabled", True)
    monkeypatch.setattr(settings, "google_api_key", "test-provider-key")
    with db_factory() as db:
        accounts = [m.CloudpathUser(email=f"premium{index}@example.com", password_hash="unused") for index in range(2)]
        db.add_all(accounts)
        db.flush()
        db.get(m.Learner, learner_id).user_id = accounts[0].id
        other = m.Learner(user_id=accounts[1].id, display_name="Separate account")
        plan = m.SubscriptionPlan(code="monthly", name="Monthly", interval_months=1, amount_minor=10000)
        db.add_all([other, plan])
        db.flush()
        quiz = m.Quiz(topic_id=bank[0][3], title="Stored quiz", status="published", version=3)
        db.add(quiz)
        db.flush()
        questions = []
        for index in range(2):
            question = m.Question(quiz_id=quiz.id, topic_id=quiz.topic_id, kind="multiple_choice",
                prompt=f"Original quiz question {index + 1}", concept="Cloud", explanation="Original explanation.",
                position=index, status="published")
            db.add(question)
            db.flush()
            correct = m.QuestionOption(question_id=question.id, option_text="Correct", position=0, is_correct=True)
            wrong = m.QuestionOption(question_id=question.id, option_text="Wrong", position=1, is_correct=False)
            db.add_all([correct, wrong])
            db.flush()
            questions.append((question.id, correct.id, wrong.id))
        users = [(account.id, issue_session(db, account)[0]) for account in accounts]
        ids = (learner_id, path_id, exam_id, quiz.id, plan.id)
        db.commit()

    def session():
        with db_factory() as db:
            yield db

    app = create_app()
    app.dependency_overrides[get_db] = session
    clients = [TestClient(app, cookies={"cloudpath_session": token},
        headers={"Origin": "http://localhost:5173"}) for _, token in users]
    return ids, users, clients, bank, questions


def activate(db_factory, user_id, plan_id, *, paid=True):
    now = datetime.now(timezone.utc)
    with db_factory() as db:
        subscription = m.UserSubscription(user_id=user_id, plan_id=plan_id, status="active",
            started_at=now - timedelta(hours=1), expires_at=now + timedelta(days=30))
        db.add(subscription)
        if paid:
            record_test_subscription_payment(db, subscription)
        db.commit()
        return subscription.id


def test_free_submission_hides_answers_and_upgrade_unlocks_saved_snapshot(premium_app, db_factory):
    (learner_id, _, exam_id, quiz_id, plan_id), users, (client, other), bank, questions = premium_app
    activate(db_factory, users[0][0], plan_id, paid=False)
    assert client.get("/api/v1/payments/subscriptions/me").json()["current"] is None
    assert client.get(f"/api/v1/learners/{learner_id}/ai-usage").json()["premium_active"] is False
    public_quiz = client.get(f"/api/v1/quizzes/{quiz_id}").json()["questions"][0]
    assert "explanation" not in public_quiz and "is_correct" not in public_quiz["options"][0]
    quiz_payload = {"answers": [
        {"question_id": str(question), "option_id": str(wrong if index else correct)}
        for index, (question, correct, wrong) in enumerate(questions)
    ]}
    graded = client.post(f"/api/v1/quizzes/{quiz_id}/attempts?learner_id={learner_id}", json=quiz_payload)
    assert graded.status_code == 201, graded.text
    quiz_result = graded.json()
    assert quiz_result["score"] == 1 and quiz_result["answers"] == [] and not quiz_result["review_available"]

    start = client.post(f"/api/v1/learners/{learner_id}/practice-tests",
        json={"mode": "exam", "exam_id": str(exam_id), "question_count": 2})
    assert start.status_code == 201, start.text
    attempt_id = start.json()["id"]
    submit_path = f"/api/v1/practice-tests/{attempt_id}/submit"
    payload = {"answers": [{"question_id": str(question), "selected_option_id": str(correct)} for question, correct, _, _ in bank[:2]]}
    result = client.post(submit_path, json=payload).json()
    assert result["score"] == 2 and result["passed"] and result["answers"] == []
    assert client.post(submit_path, json=payload).json()["score"] is None
    assert client.get(f"/api/v1/learners/{learner_id}/quiz-attempts").status_code == 403
    assert client.get(f"/api/v1/learners/{learner_id}/practice-tests/{attempt_id}").status_code == 403
    assert client.get("/api/v1/assessment-history/practice").status_code == 403
    assert client.post(f"/api/v1/assessment-history/practice/{attempt_id}/questions/{bank[0][0]}/explain").status_code == 403
    assert client.post("/api/v1/ai/tutor", json={
        "path_id": "aws-learning", "topic_id": bank[0][3], "message": "Give the answer", "purpose": "exam_review",
    }).status_code == 403

    paid_id = activate(db_factory, users[0][0], plan_id)
    activate(db_factory, users[1][0], plan_id)
    with db_factory() as db:
        db.get(m.Question, questions[0][0]).prompt = "Later edited prompt"
        db.commit()
    quiz_review = client.get(f"/api/v1/assessment-history/quiz/{quiz_result['attempt_id']}").json()
    assert quiz_review["questions"][0]["prompt"] == "Original quiz question 1"
    assert quiz_review["questions"][0]["correct_response"] == str(questions[0][1])
    practice_review = client.get(f"/api/v1/assessment-history/practice/{attempt_id}").json()
    assert practice_review["questions"][0]["correct_response"] == str(bank[0][1])
    assert other.get(f"/api/v1/assessment-history/practice/{attempt_id}").status_code == 404
    with db_factory() as db:
        sub = db.get(m.UserSubscription, paid_id)
        sub.expires_at = datetime.now(timezone.utc) - timedelta(seconds=1)
        db.commit()
    assert client.get(f"/api/v1/assessment-history/practice/{attempt_id}").status_code == 403


def test_single_question_score_is_private_and_same_version_scores_are_comparable(premium_app, db_factory):
    (learner_id, _, exam_id, _, plan_id), users, (client, _), _, _ = premium_app
    endpoint = f"/api/v1/learners/{learner_id}/practice-tests"

    def submit(count):
        started = client.post(endpoint, json={"mode": "exam", "exam_id": str(exam_id), "question_count": count})
        return client.post(f"/api/v1/practice-tests/{started.json()['id']}/submit", json={"answers": []}).json()

    hidden = submit(1)
    assert hidden["score"] is None and hidden["passed"] is None and not hidden["summary_available"]
    activate(db_factory, users[0][0], plan_id)
    matching = submit(1)
    different = submit(2)
    history = {item["id"]: item for item in client.get("/api/v1/assessment-history/practice").json()["items"]}
    assert history[hidden["attempt_id"]]["comparison_key"] == history[matching["attempt_id"]]["comparison_key"]
    assert history[hidden["attempt_id"]]["comparison_key"] != history[different["attempt_id"]]["comparison_key"]


def test_paid_ai_uses_separate_allowances_and_reuses_saved_explanations(premium_app, db_factory, monkeypatch):
    (learner_id, _, exam_id, _, plan_id), users, (client, _), bank, _ = premium_app
    with db_factory() as db:
        learner = db.get(m.Learner, learner_id)
        with pytest.raises(HTTPException) as denied:
            reserve_usage(db, learner, "cartoon_sprite", 6144)
        assert denied.value.detail["code"] == "PREMIUM_REQUIRED"
        db.rollback()
    activate(db_factory, users[0][0], plan_id)
    with db_factory() as db:
        learner = db.get(m.Learner, learner_id)
        event = reserve_usage(db, learner, "lesson_tutor", 30000)
        settle_usage(db, event, 29900, 100, "test", True)
        avatar = reserve_usage(db, learner, "cartoon_sprite", 6144)
        settle_usage(db, avatar, 0, 0, "test", False)
        assert usage_snapshot(db, learner_id)["avatar_generations_remaining"] == 2
    started = client.post(f"/api/v1/learners/{learner_id}/practice-tests",
        json={"mode": "exam", "exam_id": str(exam_id), "question_count": 1}).json()
    attempt_id = started["id"]
    explain = f"/api/v1/assessment-history/practice/{attempt_id}/questions/{bank[0][0]}/explain"
    assert client.post(explain).status_code == 404
    assert client.post(f"/api/v1/practice-tests/{attempt_id}/submit", json={"answers": []}).status_code == 200
    provider_calls = []

    async def count_tokens(**kwargs):
        assert str(bank[0][1]) in kwargs["contents"]
        return SimpleNamespace(total_tokens=100)

    async def generate_content_stream(**kwargs):
        provider_calls.append(kwargs)

        async def chunks():
            yield SimpleNamespace(text="Saved premium explanation.", usage_metadata=None, candidates=[])

        return chunks()

    async def close():
        pass

    provider = SimpleNamespace(aio=SimpleNamespace(
        models=SimpleNamespace(count_tokens=count_tokens, generate_content_stream=generate_content_stream), aclose=close))
    monkeypatch.setattr(genai, "Client", lambda **_: provider)
    first = client.post(explain)
    assert first.status_code == 200, first.text
    assert "Saved premium explanation" in first.text
    monkeypatch.setattr(settings, "google_api_key", None)
    assert "Saved premium explanation" in client.post(explain).text
    assert len(provider_calls) == 1
    with db_factory() as db:
        summary = usage_snapshot(db, learner_id)
        assert summary["included_tokens_remaining"] == 0
        assert 0 < summary["review_tokens_remaining"] < settings.premium_review_tokens
        assert db.scalar(select(m.AssessmentExplanation)).answer == "Saved premium explanation."
