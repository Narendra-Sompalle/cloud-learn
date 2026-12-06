from uuid import uuid4

import pytest
from fastapi import HTTPException

from app import models as m
from app.api.routes.mistakes import RetryAnswer, list_mistakes, record_mistake, retry_mistake
from app.api.routes.quizzes import submit_attempt
from app.api.routes.practice_tests import start_practice_test, submit_practice_test
from app.schemas.quizzes import AttemptIn
from app.schemas.practice_tests import PracticeTestStartRequest, PracticeTestSubmitRequest


def setup_review(db):
    provider = m.Provider(id="review-provider", slug="review-provider", name="Review Provider")
    path = m.CertificationPath(id="review-path", provider_id=provider.id, slug="review-path",
        name="Review Path", level="beginner", description="test", estimated_hours=1)
    topic = m.Topic(id="review-topic", slug="review-topic", title="Review Topic",
        duration_minutes=5, summary="summary", example="example",
        simple_explanation="plain", simple_example="sample")
    learner = m.Learner(display_name="Review learner")
    db.add_all([provider, path, topic, learner]); db.flush()
    return learner, path, topic


def add_wrong(db, learner, path, topic, source, question_id, attempt_id=None):
    correct, wrong = uuid4(), uuid4()
    return record_mistake(db, learner_id=learner.id, source=source,
        attempt_id=attempt_id or uuid4(), context_id=uuid4(), question_id=question_id,
        path_id=path.id, topic_id=topic.id,
        snapshot={"prompt": "Which answer?", "explanation": "The reason.",
            "options": [{"id": str(correct), "text": "Correct"}, {"id": str(wrong), "text": "Wrong"}],
            "correct_option_ids": [str(correct)], "learner_answer_option_ids": [str(wrong)]})


def test_repeated_wrong_answers_are_deduplicated_with_history(db_factory):
    with db_factory() as db:
        learner, path, topic = setup_review(db)
        question_id = uuid4()
        add_wrong(db, learner, path, topic, "topic_quiz", question_id)
        add_wrong(db, learner, path, topic, "topic_quiz", question_id)
        db.commit()
        results = list_mistakes(learner.id, db=db)
        assert len(results) == 1
        assert results[0]["attempt_count"] == 2
        # Shared question IDs remain distinct when they belong to different source systems.
        add_wrong(db, learner, path, topic, "practice_exam", question_id)
        db.commit()
        assert len(list_mistakes(learner.id, db=db)) == 2
        assert len(list_mistakes(learner.id, source="topic_quiz", db=db)) == 1
        assert len(list_mistakes(learner.id, path_id=path.id, topic_id=topic.id, db=db)) == 2


def test_retry_uses_saved_source_answer_and_marks_mastered_only_when_correct(db_factory):
    with db_factory() as db:
        learner, path, topic = setup_review(db)
        row = add_wrong(db, learner, path, topic, "practice_exam", uuid4())
        db.flush()
        correct_id = row.snapshot["correct_option_ids"][0]
        wrong_id = row.snapshot["learner_answer_option_ids"][0]
        first = retry_mistake(learner.id, row.id, RetryAnswer(selected_option_ids=[wrong_id]), db)
        assert first["correct"] is False and first["status"] == "needs_review"
        second = retry_mistake(learner.id, row.id, RetryAnswer(selected_option_ids=[correct_id]), db)
        assert second["correct"] is True and second["status"] == "mastered"
        assert len(row.attempt_history) == 3


def test_mistakes_are_scoped_to_learner(db_factory):
    with db_factory() as db:
        learner, path, topic = setup_review(db)
        other = m.Learner(display_name="Other learner")
        db.add(other); db.flush()
        row = add_wrong(db, learner, path, topic, "topic_quiz", uuid4())
        db.commit()
        assert list_mistakes(other.id, db=db) == []
        with pytest.raises(HTTPException) as error:
            retry_mistake(other.id, row.id,
                RetryAnswer(selected_option_ids=[row.snapshot["correct_option_ids"][0]]), db)
        assert error.value.status_code == 404


def test_practice_retry_grades_structured_response_using_exam_snapshot(db_factory):
    with db_factory() as db:
        learner, path, topic = setup_review(db)
        row = add_wrong(db, learner, path, topic, "practice_exam", uuid4())
        row.snapshot = {**row.snapshot, "question_type": "dropdown",
            "structured_answer_key": {"responses": {"blank-1": "option-a"}},
            "learner_answer_option_ids": []}
        db.flush()
        result = retry_mistake(learner.id, row.id,
            RetryAnswer(response={"blank-1": "option-a"}), db)
        assert result["correct"] is True
        assert row.status == "mastered"


def test_topic_quiz_submission_records_only_its_wrong_question_answers(db_factory):
    with db_factory() as db:
        learner, path, topic = setup_review(db)
        db.add(m.LearnerPath(learner_id=learner.id, path_id=path.id, is_active=True))
        db.add(m.PathTopic(path_id=path.id, topic_id=topic.id, position=0))
        quiz = m.Quiz(topic_id=topic.id, title="Published quiz", status="published", version=1)
        db.add(quiz); db.flush()
        questions = [m.Question(quiz_id=quiz.id, topic_id=topic.id, kind="multiple_choice",
            prompt=f"Question {index}", explanation="Because.", concept="Cloud", status="published", position=index)
            for index in range(2)]
        db.add_all(questions); db.flush()
        option_pairs = []
        for question in questions:
            wrong = m.QuestionOption(question_id=question.id, option_text="Wrong", position=0, is_correct=False)
            correct = m.QuestionOption(question_id=question.id, option_text="Right", position=1, is_correct=True)
            db.add_all([wrong, correct]); option_pairs.append((wrong, correct))
        db.flush()
        result = submit_attempt(quiz.id, learner.id, AttemptIn(path_id=path.id, answers=[
            {"question_id": questions[0].id, "option_id": option_pairs[0][0].id},
            {"question_id": questions[1].id, "option_id": option_pairs[1][1].id},
        ]), db)
        assert result["score"] == 1
        rows = list_mistakes(learner.id, source="topic_quiz", db=db)
        assert len(rows) == 1
        assert rows[0]["source_context_id"] == str(quiz.id)
        assert rows[0]["source_question_id"] == str(questions[0].id)


def test_practice_exam_submission_records_separate_source_question(db_factory):
    from test_practice_test_api import seed_practice_bank
    learner_id, _path_id, exam_id, question_set_id, bank_questions = seed_practice_bank(db_factory)
    with db_factory() as db:
        started = start_practice_test(learner_id,
            PracticeTestStartRequest(mode="exam", exam_id=exam_id, question_count=1), db)
        question = started.questions[0]
        _question_id, _correct_id, wrong_id, _topic_id = next(item for item in bank_questions if item[0] == question.id)
        submit_practice_test(started.id, PracticeTestSubmitRequest(answers=[
            {"question_id": question.id, "selected_option_id": wrong_id}
        ]), learner_id, db)
        rows = list_mistakes(learner_id, source="practice_exam", db=db)
        assert len(rows) == 1
        assert rows[0]["source_context_id"] == str(question_set_id)
        assert rows[0]["source_question_id"] == str(question.id)
