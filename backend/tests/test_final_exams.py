from datetime import date
from uuid import UUID
from pathlib import Path

import pytest
from fastapi import HTTPException
from pydantic import ValidationError
from sqlalchemy import select

from app import models as m
from app.api.routes.final_exams import (
    download_certificate, get_certificate, list_certificates, start_final_exam,
    submit_final_exam,
)
from app.api.routes.learners import credential_recommendations
from app.schemas.final_exams import FinalExamStartRequest, FinalExamSubmitRequest
from conftest import grant_test_premium


def final_exam_fixture(db_factory, all_mastered=True, learner_id=None):
    with db_factory() as db:
        provider = m.Provider(id="aws", slug="aws", name="Amazon Web Services")
        path = m.CertificationPath(id="course-final", provider_id="aws", slug="course-final",
            name="Cloud Foundations", level="beginner", description="Course", estimated_hours=4)
        learner = db.get(m.Learner, learner_id) if learner_id else None
        if learner is None:
            learner = m.Learner(display_name="Taylor Learner")
        topics = [m.Topic(id=f"final-topic-{i}", slug=f"final-topic-{i}", title=f"Topic {i}",
            duration_minutes=5, summary="Summary", example="Example", simple_explanation="Plain",
            simple_example="Sample") for i in range(2)]
        exam = m.CertificationExam(provider_id="aws", exam_code="SYNTH-FINAL", name="Final bank",
            level="Demo", availability="available")
        db.add_all([provider, path, *topics, exam])
        if learner.id is None:
            db.add(learner)
        db.flush()
        db.add(m.LearnerPath(learner_id=learner.id, path_id=path.id, is_active=True))
        db.add_all([m.PathTopic(path_id=path.id, topic_id=t.id, position=i, is_required=True)
                    for i, t in enumerate(topics)])
        for topic in topics[:2 if all_mastered else 1]:
            db.add(m.TopicProgress(learner_id=learner.id, path_id=path.id,
                topic_id=topic.id, status="mastered"))
        question_set = m.ExamQuestionSet(exam_id=exam.id, version=1, status="published", source="synthetic")
        db.add(question_set); db.flush()
        items = []
        for i in range(10):
            q = m.ExamQuestion(question_set_id=question_set.id, topic_id=topics[i % 2].id,
                position=i, prompt=f"Question {i}", explanation=f"Why {i}",
                concept="Cloud", difficulty="easy")
            db.add(q); db.flush()
            correct = m.ExamQuestionOption(question_id=q.id, option_text="Correct", position=0, is_correct=True)
            wrong = m.ExamQuestionOption(question_id=q.id, option_text="Wrong", position=1, is_correct=False)
            db.add_all([correct, wrong]); items.append((q.id, correct, wrong))
        bank = m.PathFinalExamBank(path_id=path.id, question_set_id=question_set.id,
            version=1, status="published")
        db.add(bank); db.commit()
        return learner.id, path.id, [(q, c.id, w.id) for q, c, w in items]


def start(db_factory, fixture):
    learner_id, path_id, _ = fixture
    with db_factory() as db:
        return start_final_exam(learner_id, path_id,
            FinalExamStartRequest(question_count=10), db)


def test_final_exam_requires_all_required_topics(db_factory):
    fixture = final_exam_fixture(db_factory, all_mastered=False)
    learner_id, path_id, _ = fixture
    with db_factory() as db, pytest.raises(HTTPException) as error:
        start_final_exam(learner_id, path_id, FinalExamStartRequest(question_count=5), db)
    assert error.value.status_code == 422


@pytest.mark.parametrize("pass_exam", [True, False])
def test_final_exam_grades_server_side_and_issues_once(db_factory, tmp_path, monkeypatch, pass_exam):
    from app.core.config import settings
    monkeypatch.setattr(settings, "storage_local_dir", str(tmp_path))
    fixture = final_exam_fixture(db_factory)
    started = start(db_factory, fixture)
    _learner_id, _path_id, correct_options = fixture
    correct = {q: c for q, c, _w in correct_options}
    wrong = {q: w for q, _c, w in correct_options}
    answers = []
    for question in started.questions:
        option = correct[question.id] if pass_exam or len(answers) >= 4 else wrong[question.id]
        answers.append({"question_id": question.id, "selected_option_id": option})
    payload = FinalExamSubmitRequest(answers=answers)
    with db_factory() as db:
        grant_test_premium(db, db.get(m.Learner, fixture[0]))
        result = submit_final_exam(started.attempt_id, payload, db)
    assert result.passed is pass_exam
    assert result.pass_threshold == 70
    assert bool(result.certificate) is pass_exam
    with db_factory() as db:
        replay = submit_final_exam(started.attempt_id, payload, db)
        certs = list_certificates(fixture[0], db)
    assert replay.certificate == result.certificate
    assert len(certs) == int(pass_exam)
    if pass_exam:
        assert certs[0].learner_display_name == "Taylor Learner"
        second = start(db_factory, fixture)
        second_answers = [{"question_id": question.id,
            "selected_option_id": correct[question.id]} for question in second.questions]
        with db_factory() as db:
            second_result = submit_final_exam(second.attempt_id,
                FinalExamSubmitRequest(answers=second_answers), db)
        assert second_result.certificate.id == result.certificate.id
        with db_factory() as db:
            detail = get_certificate(fixture[0], certs[0].id, db)
        assert detail.course_title == "Cloud Foundations"
        assert detail.certificate_number == certs[0].certificate_number
        with db_factory() as db:
            response = download_certificate(fixture[0], certs[0].id, db)
        assert response.headers["content-disposition"].endswith('.pdf"')
        pdf = response.body
        assert pdf.startswith(b"%PDF-")
        from io import BytesIO
        from pypdf import PdfReader
        text = PdfReader(BytesIO(pdf)).pages[0].extract_text()
        assert result.certificate.certificate_number in text
        assert str(result.certificate.expires_at.year) in text


def test_completed_final_exam_rejects_changed_answers(db_factory, tmp_path, monkeypatch):
    from app.core.config import settings
    monkeypatch.setattr(settings, "storage_local_dir", str(tmp_path))
    fixture = final_exam_fixture(db_factory)
    started = start(db_factory, fixture)
    answers = [{"question_id": q.id, "selected_option_id": next(o.id for o in q.options if o.text == "Correct")}
               for q in started.questions]
    with db_factory() as db:
        submit_final_exam(started.attempt_id, FinalExamSubmitRequest(answers=answers), db)
    changed = [dict(item, selected_option_id=fixture[2][0][2]) for item in answers]
    with db_factory() as db, pytest.raises(HTTPException) as error:
        submit_final_exam(started.attempt_id, FinalExamSubmitRequest(answers=changed), db)
    assert error.value.status_code == 409


def test_certificate_expiry_and_pass_fields_are_not_accepted_as_input():
    with pytest.raises(ValidationError):
        FinalExamSubmitRequest.model_validate({
            "answers": [], "passed": True, "score": 10,
            "expires_at": "2099-01-01T00:00:00Z",
        })


def test_passing_attempt_rechecks_course_completion_before_issuing(db_factory, tmp_path, monkeypatch):
    from app.core.config import settings
    monkeypatch.setattr(settings, "storage_local_dir", str(tmp_path))
    fixture = final_exam_fixture(db_factory)
    started = start(db_factory, fixture)
    correct = {q: c for q, c, _w in fixture[2]}
    answers = [{"question_id": question.id, "selected_option_id": correct[question.id]}
        for question in started.questions]
    with db_factory() as db:
        progress = db.get(m.TopicProgress, (fixture[0], fixture[1], "practice-topic-0"))
        if progress is None:
            progress = db.scalar(select(m.TopicProgress).where(
                m.TopicProgress.learner_id == fixture[0],
                m.TopicProgress.path_id == fixture[1],
            ))
        progress.status = "needs_review"
        db.commit()
    with db_factory() as db, pytest.raises(HTTPException) as error:
        submit_final_exam(started.attempt_id, FinalExamSubmitRequest(answers=answers), db)
    assert error.value.status_code == 422
    with db_factory() as db:
        assert db.scalar(select(m.LearnerCertificate.id).where(
            m.LearnerCertificate.learner_id == fixture[0]
        )) is None


def test_course_certificate_drives_curated_recommendations_and_filters_earned_credentials(
    db_factory, tmp_path, monkeypatch,
):
    from app.core.config import settings
    monkeypatch.setattr(settings, "storage_local_dir", str(tmp_path))
    fixture = final_exam_fixture(db_factory)
    learner_id, path_id, question_options = fixture
    with db_factory() as db:
        category = m.CredentialCategory(
            provider_id="aws", area="Learning", level="Foundations", position=0
        )
        db.add(category)
        db.flush()
        source = m.Credential(category_id=category.id, code="CLOUDPATH-FOUNDATIONS",
            name="Cloudpath Cloud Foundations", position=0, status="current")
        next_credential = m.Credential(category_id=category.id, code="NEXT-101",
            name="Next Credential", position=1, status="current")
        already_earned = m.Credential(category_id=category.id, code="EARNED-202",
            name="Already Earned", position=2, status="current")
        db.add_all([source, next_credential, already_earned])
        db.flush()
        db.add(m.PathCredential(path_id=path_id, credential_id=source.id, position=0))
        db.add_all([
            m.CredentialRecommendation(source_credential_id=source.id,
                recommended_credential_id=next_credential.id, position=0,
                rationale="Builds on the Cloudpath course foundations."),
            m.CredentialRecommendation(source_credential_id=source.id,
                recommended_credential_id=already_earned.id, position=1,
                rationale="This credential is already recorded."),
        ])
        db.add(m.LearnerCredential(learner_id=learner_id, credential_id=already_earned.id,
            earned_at=date(2026, 1, 1), verification_status="unverified", source="learner_reported"))
        db.commit()

    started = start(db_factory, fixture)
    correct = {question: option for question, option, _wrong in question_options}
    answers = [{"question_id": question.id, "selected_option_id": correct[question.id]}
        for question in started.questions]
    with db_factory() as db:
        result = submit_final_exam(started.attempt_id,
            FinalExamSubmitRequest(answers=answers), db)
        assert result.passed and result.certificate is not None
        recommendations = credential_recommendations(learner_id, db)
    assert [row["exam_code"] for row in recommendations] == ["NEXT-101"]
    assert recommendations[0]["basis"] == "completed_cloudpath_course"
    assert recommendations[0]["based_on_course_certificate"]["course_title"] == "Cloud Foundations"
    assert "Cloudpath course certificate" in recommendations[0]["rationale"]
    assert "Builds on the Cloudpath course foundations." in recommendations[0]["rationale"]
