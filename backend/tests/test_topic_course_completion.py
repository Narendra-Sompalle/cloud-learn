from pathlib import Path
import pytest
from sqlalchemy import select

from app import models as m
from app.api.routes.quizzes import submit_attempt
from app.api.routes.final_exams import claim_course_completion
from app.schemas.quizzes import AttemptIn
from app.services.course_completion import complete_course


def seed_course(factory):
    with factory() as db:
        provider = m.Provider(id="completion-provider", slug="completion-provider", name="Cloud Provider")
        path = m.CertificationPath(id="topic-course", provider_id=provider.id, slug="topic-course",
            name="Topic Course", level="beginner", description="A course", estimated_hours=1)
        learner = m.Learner(display_name="Course Learner")
        db.add_all([provider, path, learner]); db.flush()
        db.add(m.LearnerPath(learner_id=learner.id, path_id=path.id, is_active=True))
        rows = []
        for index in range(3):
            topic = m.Topic(id=f"completion-topic-{index}", slug=f"completion-topic-{index}",
                title=f"Topic {index}", duration_minutes=5, summary="Summary", example="Example",
                simple_explanation="Plain", simple_example="Sample")
            db.add(topic); db.flush()
            db.add(m.PathTopic(path_id=path.id, topic_id=topic.id, position=index, is_required=index < 2))
            quiz = m.Quiz(topic_id=topic.id, title=f"Quiz {index}", status="published", version=1)
            db.add(quiz); db.flush()
            question = m.Question(quiz_id=quiz.id, topic_id=topic.id, kind="multiple_choice", prompt="A question?",
                explanation="Why", concept="Cloud", status="published", position=0)
            db.add(question); db.flush()
            correct = m.QuestionOption(question_id=question.id, option_text="Correct", position=0, is_correct=True)
            wrong = m.QuestionOption(question_id=question.id, option_text="Wrong", position=1, is_correct=False)
            db.add_all([correct, wrong]); db.flush()
            rows.append((topic.id, quiz.id, question.id, correct.id, wrong.id))
        db.commit()
        return learner.id, path.id, rows


def answer(factory, learner_id, path_id, row, correct=True):
    _, quiz_id, question_id, right, wrong = row
    with factory() as db:
        return submit_attempt(quiz_id, learner_id, AttemptIn(path_id=path_id,
            answers=[{"question_id": question_id, "option_id": right if correct else wrong}]), db)


def test_last_required_quiz_automatically_issues_certificate_without_final_exam(db_factory, tmp_path, monkeypatch):
    from app.core.config import settings
    monkeypatch.setattr(settings, "storage_local_dir", str(tmp_path))
    learner_id, path_id, rows = seed_course(db_factory)
    assert answer(db_factory, learner_id, path_id, rows[0])["certificate"] is None
    assert answer(db_factory, learner_id, path_id, rows[1], False)["certificate"] is None
    result = answer(db_factory, learner_id, path_id, rows[1])
    assert result["passed"] is None and not result["summary_available"]
    certificate = result["certificate"]
    assert certificate.completion_source == "topic_quizzes"
    assert certificate.learner_display_name == "Course Learner"
    assert certificate.score == certificate.total_questions == 2
    with db_factory() as db:
        enrollment = db.get(m.LearnerPath, (learner_id, path_id))
        assert enrollment.status == "completed" and enrollment.completed_at
        saved = db.get(m.LearnerCertificate, certificate.id)
        assert saved.final_exam_attempt_id is None and saved.bank_id is None
        assert (Path(tmp_path) / saved.storage_key).read_bytes().startswith(b"%PDF-")
        assert db.get(m.TopicProgress, (learner_id, path_id, rows[2][0])) is None
        assert claim_course_completion(learner_id, path_id, db).id == certificate.id
    # Re-reading/retaking never removes the earned certificate or issues a duplicate.
    answer(db_factory, learner_id, path_id, rows[1], False)
    with db_factory() as db:
        assert claim_course_completion(learner_id, path_id, db).id == certificate.id
        assert len(db.scalars(select(m.LearnerCertificate)).all()) == 1


def test_manually_mastered_topics_without_passing_quizzes_do_not_issue_certificate(db_factory):
    learner_id, path_id, rows = seed_course(db_factory)
    with db_factory() as db:
        for row in rows[:2]:
            db.add(m.TopicProgress(learner_id=learner_id, path_id=path_id, topic_id=row[0], status="mastered"))
        db.commit()
        assert complete_course(db, learner_id, path_id) is None


def test_certificate_cannot_be_claimed_using_another_learners_quiz_results(db_factory, tmp_path, monkeypatch):
    from app.core.config import settings
    monkeypatch.setattr(settings, "storage_local_dir", str(tmp_path))
    learner_id, path_id, rows = seed_course(db_factory)
    for row in rows[:2]: answer(db_factory, learner_id, path_id, row)
    with db_factory() as db:
        other = m.Learner(display_name="Other"); db.add(other); db.flush()
        db.add(m.LearnerPath(learner_id=other.id, path_id=path_id)); db.commit()
        assert complete_course(db, other.id, path_id) is None
        assert len(db.scalars(select(m.LearnerCertificate)).all()) == 1


def test_revoked_topic_certificate_cannot_be_reissued_by_claiming_again(db_factory, tmp_path, monkeypatch):
    from app.core.config import settings
    monkeypatch.setattr(settings, "storage_local_dir", str(tmp_path))
    learner_id, path_id, rows = seed_course(db_factory)
    for row in rows[:2]: answer(db_factory, learner_id, path_id, row)
    with db_factory() as db:
        certificate = db.scalar(select(m.LearnerCertificate)); certificate.status = "revoked"; db.commit()
        assert complete_course(db, learner_id, path_id) is None
