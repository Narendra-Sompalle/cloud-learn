from datetime import datetime, timedelta, timezone
from fastapi import HTTPException
from starlette.requests import Request
import pytest
from sqlalchemy import select

from app import models as m
from app.api.routes.final_exams import submit_final_exam
from app.api.routes.learners import set_active
from app.api.routes.learner_profile import (
    ProgressShareIn, certificate_share_card, create_progress_share,
    read_progress_share, revoke_progress_share,
)
from app.schemas.final_exams import FinalExamSubmitRequest
from test_final_exams import final_exam_fixture, start


def issue_certificate(db_factory, tmp_path, monkeypatch):
    from app.core.config import settings
    monkeypatch.setattr(settings, "storage_local_dir", str(tmp_path))
    fixture = final_exam_fixture(db_factory)
    attempt = start(db_factory, fixture)
    correct = {q: answer for q, answer, _ in fixture[2]}
    payload = FinalExamSubmitRequest(answers=[
        {"question_id": question.id, "selected_option_id": correct[question.id]}
        for question in attempt.questions
    ])
    with db_factory() as db:
        result = submit_final_exam(attempt.attempt_id, payload, db)
        m.ProgressShare.__table__.create(db.get_bind(), checkfirst=True)
    return fixture, result.certificate


def share_request():
    return Request({"type": "http", "scheme": "https", "server": ("cloudpath.example", 443),
                    "path": "/", "headers": []})


def test_completed_course_can_be_reopened_without_losing_certificate(db_factory, tmp_path, monkeypatch):
    fixture, certificate = issue_certificate(db_factory, tmp_path, monkeypatch)
    learner_id, path_id, _ = fixture
    with db_factory() as db:
        set_active(learner_id, path_id, db)
        enrollment = db.get(m.LearnerPath, (learner_id, path_id))
        assert enrollment.status == "completed"
        assert enrollment.completed_at is not None
        assert db.get(m.LearnerCertificate, certificate.id).status == "issued"
        assert len(db.scalars(select(m.LearnerCertificate)).all()) == 1


def test_certificate_share_card_exposes_only_selected_fields_and_can_be_revoked(db_factory, tmp_path, monkeypatch):
    fixture, certificate = issue_certificate(db_factory, tmp_path, monkeypatch)
    with db_factory() as db:
        share = create_progress_share(fixture[0], ProgressShareIn(certificate_id=certificate.id,
            fields={"course_title": True, "certificate_number": True, "learner_display_name": False}), share_request(), db)
        assert share["page_url"] == share["url"] + "/card"
        token = share["url"].rsplit("/", 1)[1]
        snapshot = read_progress_share(token, db)
        assert set(snapshot) == {"course_title", "certificate_number"}
        response = certificate_share_card(token, db)
        html = response.body.decode()
        assert "Cloud Foundations" in html and certificate.certificate_number in html
        assert "Taylor Learner" not in html and "learner_id" not in html and "@" not in html
        assert response.headers["cache-control"] == "no-store"
        revoke_progress_share(fixture[0], share["id"], db)
        with pytest.raises(HTTPException) as error:
            certificate_share_card(token, db)
        assert error.value.status_code == 404


def test_certificate_shares_enforce_ownership_and_expiry(db_factory, tmp_path, monkeypatch):
    fixture, certificate = issue_certificate(db_factory, tmp_path, monkeypatch)
    with db_factory() as db:
        other = m.Learner(display_name="Another learner")
        db.add(other); db.commit()
        payload = ProgressShareIn(certificate_id=certificate.id, fields={"course_title": True})
        with pytest.raises(HTTPException) as error:
            create_progress_share(other.id, payload, share_request(), db)
        assert error.value.status_code == 404
        share = create_progress_share(fixture[0], payload, share_request(), db)
        token = share["url"].rsplit("/", 1)[1]
        with pytest.raises(HTTPException):
            revoke_progress_share(other.id, share["id"], db)
        row = db.get(m.ProgressShare, share["id"])
        row.expires_at = datetime.now(timezone.utc) - timedelta(minutes=1)
        db.commit()
        with pytest.raises(HTTPException):
            read_progress_share(token, db)


def test_public_card_escapes_content_and_stops_serving_revoked_certificates(db_factory, tmp_path, monkeypatch):
    fixture, certificate = issue_certificate(db_factory, tmp_path, monkeypatch)
    with db_factory() as db:
        cert = db.get(m.LearnerCertificate, certificate.id)
        cert.course_title_snapshot = '<script>alert("test")</script>'
        cert.learner_name_snapshot = '<img src=x onerror="alert(1)">'
        db.commit()
        share = create_progress_share(fixture[0], ProgressShareIn(certificate_id=cert.id,
            fields={"course_title": True, "learner_display_name": True}), share_request(), db)
        token = share["url"].rsplit("/", 1)[1]
        html = certificate_share_card(token, db).body.decode()
        assert "<script>" not in html and "<img src=x" not in html
        assert "&lt;script&gt;" in html
        cert.status = "revoked"; db.commit()
        with pytest.raises(HTTPException):
            certificate_share_card(token, db)


def test_passing_retake_replays_the_original_certificate(db_factory, tmp_path, monkeypatch):
    fixture, certificate = issue_certificate(db_factory, tmp_path, monkeypatch)
    attempt = start(db_factory, fixture)
    correct = {q: answer for q, answer, _ in fixture[2]}
    payload = FinalExamSubmitRequest(answers=[
        {"question_id": question.id, "selected_option_id": correct[question.id]}
        for question in attempt.questions
    ])
    with db_factory() as db:
        result = submit_final_exam(attempt.attempt_id, payload, db)
        replay = submit_final_exam(attempt.attempt_id, payload, db)
        assert result.certificate.id == replay.certificate.id == certificate.id
        assert len(db.scalars(select(m.LearnerCertificate)).all()) == 1
