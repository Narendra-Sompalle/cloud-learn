from datetime import datetime, timedelta, timezone

import pytest

from app import models as m
from app.api.routes import final_exams, practice_tests
from app.schemas.final_exams import FinalExamStartRequest, FinalExamSubmitRequest
from app.schemas.practice_tests import PracticeTestStartRequest, PracticeTestSubmitRequest
from app.services.exam_sessions import sweep_expired_exams
from conftest import grant_test_premium
from test_final_exams import final_exam_fixture
from test_practice_test_api import seed_practice_bank


@pytest.mark.parametrize("kind", ["practice", "final"])
@pytest.mark.parametrize("worker", [True, False])
def test_expired_exam_grades_last_checkpoint_only(db_factory, kind, worker):
    if kind == "practice":
        learner_id, _, exam_id, _, options = seed_practice_bank(db_factory)
        correct = {question: right for question, right, _, _ in options}
        payload_type = PracticeTestSubmitRequest
        model = m.PracticeTestAttempt
    else:
        learner_id, path_id, options = final_exam_fixture(db_factory)
        correct = {question: right for question, right, _ in options}
        payload_type = FinalExamSubmitRequest
        model = m.CourseFinalExamAttempt

    def submit(db, attempt_id, payload):
        if kind == "practice":
            return practice_tests.submit_practice_test(attempt_id, payload, learner_id=learner_id, db=db)
        return final_exams.submit_final_exam(attempt_id, payload, db)

    with db_factory() as db:
        grant_test_premium(db, db.get(m.Learner, learner_id))
        if kind == "practice":
            attempt = practice_tests.start_practice_test(learner_id,
                PracticeTestStartRequest(mode="exam", exam_id=exam_id, question_count=2, supervised=True), db)
            attempt_id = attempt.id
            save = practice_tests.checkpoint_practice_test
        else:
            attempt = final_exams.start_final_exam(learner_id, path_id,
                FinalExamStartRequest(question_count=2, supervised=True), db)
            attempt_id = attempt.attempt_id
            save = final_exams.checkpoint_final_exam
        question = attempt.questions[0]
        saved = payload_type(answers=[{"question_id": question.id, "selected_option_id": correct[question.id]}])
        assert save(attempt_id, saved, db) == {"accepting_answers": True}
        checkpoint = db.get(m.ExamSession, (attempt_id, kind))
        checkpoint.expires_at = datetime.now(timezone.utc) - timedelta(seconds=1)
        db.commit()
        assert save(attempt_id, payload_type(answers=[]), db) == {"accepting_answers": False}

    if worker:
        sweep_expired_exams(db_factory)
    with db_factory() as db:
        if worker:
            assert db.get(model, attempt_id).status == "completed"
        submitted = submit(db, attempt_id, payload_type(answers=[]))
        assert submitted.score == 1
        assert submitted.total_questions == 2
        checkpoint = db.get(m.ExamSession, (attempt_id, kind))
        assert checkpoint.closed and checkpoint.auto_submitted and checkpoint.answers == []
        completed_at = db.get(model, attempt_id).completed_at

    sweep_expired_exams(db_factory)
    with db_factory() as db:
        attempt = db.get(model, attempt_id)
        assert attempt.score == 1 and attempt.completed_at == completed_at
