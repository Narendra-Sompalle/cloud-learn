from uuid import uuid4

import pytest
from fastapi import HTTPException

from app import models as m
from app.api.routes.practice_tests import (
    get_practice_attempt, list_practice_attempts, start_practice_test, submit_practice_test,
)
from app.schemas.practice_tests import PracticeTestStartRequest, PracticeTestSubmitRequest
from conftest import grant_test_premium
from test_practice_test_api import seed_practice_bank


def test_passed_history_survives_retake_and_review_uses_original_snapshot(db_factory):
    learner_id, _, exam_id, _, questions = seed_practice_bank(db_factory)
    with db_factory() as db:
        grant_test_premium(db, db.get(m.Learner, learner_id))
        request = PracticeTestStartRequest(mode="exam", exam_id=exam_id, question_count=5, question_offset=5)
        first = start_practice_test(learner_id, request, db)
        with pytest.raises(HTTPException) as unfinished:
            get_practice_attempt(learner_id, first.id, db)
        assert unfinished.value.status_code == 404
        correct_ids = {row[0]: row[1] for row in questions}
        wrong_ids = {row[0]: row[2] for row in questions}
        passed = submit_practice_test(first.id, PracticeTestSubmitRequest(answers=[
            {"question_id": row.id, "selected_option_id": correct_ids[row.id]} for row in first.questions
        ]), learner_id, db)
        assert passed.passed
        original_prompt = first.questions[0].prompt
        question = db.get(m.ExamQuestion, first.questions[0].id)
        question.prompt = "Edited question after completion"
        question.explanation = "Edited explanation"
        db.commit()
        second = start_practice_test(learner_id, request, db)
        failed = submit_practice_test(second.id, PracticeTestSubmitRequest(answers=[
            {"question_id": row.id, "selected_option_id": wrong_ids[row.id]} for row in second.questions
        ]), learner_id, db)
        assert not failed.passed
        assert first.id != second.id
    # New session models returning to the app after sign-out or a page reload.
    with db_factory() as db:
        history = list_practice_attempts(learner_id, exam_id, 100, 0, db)
        assert len(history) == 2
        assert {row.question_offset for row in history} == {5}
        assert {row.passed for row in history} == {True, False}
        review = get_practice_attempt(learner_id, first.id, db)
        assert review.questions[0].prompt == original_prompt
        assert review.result.answers[0].explanation == "Synthetic test explanation."
        assert review.result.answers[0].selected_option_ids == review.result.answers[0].correct_option_ids
        assert len(review.questions) == 5


def test_history_excludes_other_learners_and_infers_legacy_subtest(db_factory):
    learner_id, _, exam_id, _, questions = seed_practice_bank(db_factory)
    with db_factory() as db:
        grant_test_premium(db, db.get(m.Learner, learner_id))
        started = start_practice_test(learner_id, PracticeTestStartRequest(
            mode="exam", exam_id=exam_id, question_count=2, question_offset=7,
        ), db)
        correct_ids = {row[0]: row[1] for row in questions}
        submit_practice_test(started.id, PracticeTestSubmitRequest(answers=[
            {"question_id": row.id, "selected_option_id": correct_ids[row.id]} for row in started.questions
        ]), learner_id, db)
        attempt = db.get(m.PracticeTestAttempt, started.id)
        for answer in attempt.answers:
            answer.answer_snapshot = {key: value for key, value in answer.answer_snapshot.items() if key not in {"test_question_offset", "selected_option_ids", "correct_option_ids"}}
        other = m.Learner(display_name="Another learner")
        db.add(other)
        db.flush()
        grant_test_premium(db, other)
        assert list_practice_attempts(other.id, exam_id, 100, 0, db) == []
        with pytest.raises(HTTPException) as forbidden:
            get_practice_attempt(other.id, started.id, db)
        assert forbidden.value.status_code == 404
        assert list_practice_attempts(learner_id, exam_id, 100, 0, db)[0].question_offset == 7
        legacy_review = get_practice_attempt(learner_id, started.id, db)
        assert legacy_review.result.answers[0].selected_option_ids == legacy_review.result.answers[0].correct_option_ids
        assert legacy_review.result.answers[0].selected_option_ids
        assert list_practice_attempts(learner_id, uuid4(), 100, 0, db) == []


def test_history_endpoints_require_authentication_and_learner_ownership(db_factory):
    from types import SimpleNamespace
    from starlette.requests import Request
    from app.api.dependencies import require_owned_learner_request
    from app.api.routes.practice_tests import router
    from app.services.auth import get_current_auth_session

    protected = [route for route in router.routes if route.endpoint in {list_practice_attempts, get_practice_attempt}]
    assert len(protected) == 2
    assert all(any(item.dependency is require_owned_learner_request for item in route.dependencies) for route in protected)
    learner_id, _, _, _, _ = seed_practice_bank(db_factory)
    request = Request({"type": "http", "method": "GET", "path": "/", "headers": [], "query_string": b"", "path_params": {"learner_id": str(learner_id)}})
    with db_factory() as db:
        with pytest.raises(HTTPException) as unauthenticated:
            get_current_auth_session(request, None, db)
        assert unauthenticated.value.status_code == 401
        with pytest.raises(HTTPException) as wrong_owner:
            require_owned_learner_request(request, db, SimpleNamespace(id=uuid4()))
        assert wrong_owner.value.status_code == 404


def test_completely_unanswered_exam_can_submit_and_counts_every_question_incorrect(db_factory):
    learner_id, _, exam_id, _, _ = seed_practice_bank(db_factory)
    with db_factory() as db:
        grant_test_premium(db, db.get(m.Learner, learner_id))
        started = start_practice_test(learner_id, PracticeTestStartRequest(mode='exam', exam_id=exam_id, question_count=3), db)
        result = submit_practice_test(started.id, PracticeTestSubmitRequest(answers=[]), learner_id, db)
        assert result.score == 0
        assert not result.passed
        assert len(result.answers) == 3
        assert all(not answer.is_correct and answer.response is None for answer in result.answers)
