from datetime import datetime, timedelta, timezone
import importlib
import importlib.util
from pathlib import Path
import uuid
from types import SimpleNamespace
from sqlalchemy import select
from sqlalchemy import create_engine, text
from alembic.migration import MigrationContext
from alembic.operations import Operations

from app import models as m
from app.api.routes.final_exams import verify_certificate
from app.api.routes.learners import dashboard
from app.services.certificates import certificate_validity_status, select_next_active_path
from app.api.routes.final_exams import start_final_exam
from app.schemas.final_exams import FinalExamStartRequest


def final_exam_fixture(db_factory):
    with db_factory() as db:
        provider = m.Provider(id="aws", slug="aws", name="Amazon Web Services")
        path = m.CertificationPath(id="course-final", provider_id="aws", slug="course-final",
            name="Cloud Foundations", level="beginner", description="Course", estimated_hours=4)
        learner = m.Learner(display_name="Taylor Learner")
        topics = [m.Topic(id=f"progress-topic-{i}", slug=f"progress-topic-{i}",
            title=f"Topic {i}", duration_minutes=5, summary="Summary", example="Example",
            simple_explanation="Plain", simple_example="Sample") for i in range(2)]
        exam = m.CertificationExam(provider_id="aws", exam_code="SYNTH-PROGRESS",
            name="Final bank", level="Demo", availability="available")
        db.add_all([provider, path, learner, *topics, exam]); db.flush()
        db.add(m.LearnerPath(learner_id=learner.id, path_id=path.id, is_active=True))
        for index, topic in enumerate(topics):
            db.add(m.PathTopic(path_id=path.id, topic_id=topic.id, position=index, is_required=True))
            db.add(m.TopicProgress(learner_id=learner.id, path_id=path.id,
                topic_id=topic.id, status="mastered"))
        question_set = m.ExamQuestionSet(exam_id=exam.id, version=1, status="published", source="synthetic")
        db.add(question_set); db.flush()
        questions = []
        for index in range(10):
            question = m.ExamQuestion(question_set_id=question_set.id,
                topic_id=topics[index % 2].id, position=index, prompt=f"Question {index}",
                explanation="Explanation", concept="Cloud", difficulty="easy")
            db.add(question); db.flush()
            correct = m.ExamQuestionOption(question_id=question.id, option_text="Correct",
                position=0, is_correct=True)
            wrong = m.ExamQuestionOption(question_id=question.id, option_text="Wrong",
                position=1, is_correct=False)
            db.add_all([correct, wrong]); db.flush()
            questions.append((question.id, correct.id, wrong.id))
        db.add(m.PathFinalExamBank(path_id=path.id, question_set_id=question_set.id,
            version=1, status="published"))
        db.commit()
        return learner.id, path.id, questions


def start(db_factory, fixture):
    learner_id, path_id, _ = fixture
    with db_factory() as db:
        return start_final_exam(learner_id, path_id,
            FinalExamStartRequest(question_count=10), db)


def test_one_calendar_year_backfill_handles_leap_day():
    migration_path = Path(__file__).parents[1] / "migrations/versions/0006_certificate_expiry.py"
    spec = importlib.util.spec_from_file_location("certificate_expiry_migration", migration_path)
    migration = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(migration)
    issued = datetime(2024, 2, 29, 12, 30, tzinfo=timezone.utc)
    assert migration.add_calendar_year(issued) == datetime(2025, 2, 28, 12, 30, tzinfo=timezone.utc)
    assert migration.revision == "0006_certificate_expiry"


def test_expiry_migration_backfills_existing_certificate_rows():
    migration_path = Path(__file__).parents[1] / "migrations/versions/0006_certificate_expiry.py"
    spec = importlib.util.spec_from_file_location("certificate_expiry_backfill_migration", migration_path)
    migration = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(migration)
    engine = create_engine("sqlite://")
    with engine.begin() as connection:
        connection.execute(text(
            "CREATE TABLE learner_certificates (id CHAR(36) PRIMARY KEY, issued_at DATETIME NOT NULL)"
        ))
        connection.execute(text(
            "INSERT INTO learner_certificates (id, issued_at) VALUES (:id, :issued_at)"
        ), {"id": uuid.uuid4().hex,
            "issued_at": "2024-02-29 12:30:00+00:00"})
        migration.op = Operations(MigrationContext.configure(connection))
        migration.upgrade()
        row = connection.execute(text(
            "SELECT issued_at, expires_at FROM learner_certificates"
        )).one()
        assert str(row.expires_at).startswith("2025-02-28 12:30:00")
        expires_column = next(column for column in connection.execute(
            text("PRAGMA table_info(learner_certificates)")
        ) if column.name == "expires_at")
        assert expires_column.notnull == 1
    engine.dispose()


def test_certificate_validity_boundary_and_revocation(db_factory):
    issued = datetime(2026, 1, 1, tzinfo=timezone.utc)
    expires = datetime(2027, 1, 1, tzinfo=timezone.utc)
    certificate = SimpleNamespace(status="issued", expires_at=expires)
    assert certificate_validity_status(certificate, expires - timedelta(microseconds=1)) == "valid"
    assert certificate_validity_status(certificate, expires) == "expired"
    certificate.status = "revoked"
    assert certificate_validity_status(certificate, issued) == "revoked"


def _add_path(db, learner_id, path_id, topic_count, mastered_count=0):
    path = m.CertificationPath(id=path_id, provider_id="aws", slug=path_id,
        name=path_id, level="beginner", description="Progression path", estimated_hours=2)
    topics = [m.Topic(id=f"{path_id}-topic-{i}", slug=f"{path_id}-topic-{i}",
        title=f"{path_id} Topic {i}", duration_minutes=5, summary="s", example="e",
        simple_explanation="s", simple_example="e") for i in range(topic_count)]
    db.add_all([path, *topics]); db.flush()
    db.add(m.LearnerPath(learner_id=learner_id, path_id=path_id))
    for index, topic in enumerate(topics):
        db.add(m.PathTopic(path_id=path_id, topic_id=topic.id, position=index, is_required=True))
        if index < mastered_count:
            db.add(m.TopicProgress(learner_id=learner_id, path_id=path_id,
                topic_id=topic.id, status="mastered"))
    db.flush()
    return topics


def test_certificate_expiry_verify_and_auto_select_next_path(db_factory, tmp_path, monkeypatch):
    from app.core.config import settings
    monkeypatch.setattr(settings, "storage_local_dir", str(tmp_path))
    learner_id, path_id, question_options = final_exam_fixture(db_factory)
    with db_factory() as db:
        _add_path(db, learner_id, "path-older-tie", 4, 2)
        _add_path(db, learner_id, "path-recent-tie", 2, 1)
        # When completion percentages tie, more recent path activity wins.
        db.add(m.LearningActivity(learner_id=learner_id, path_id="path-older-tie",
            event_type="topic_mastered", label="older", occurred_at=datetime(2026, 1, 1, tzinfo=timezone.utc)))
        db.add(m.LearningActivity(learner_id=learner_id, path_id="path-recent-tie",
            event_type="topic_mastered", label="recent", occurred_at=datetime(2026, 2, 1, tzinfo=timezone.utc)))
        db.commit()

    started = start(db_factory, (learner_id, path_id, question_options))
    correct = {question: option for question, option, _wrong in question_options}
    submission = [{"question_id": question.id, "selected_option_id": correct[question.id]}
        for question in started.questions]
    from app.api.routes.final_exams import submit_final_exam, list_certificates, get_certificate
    from app.schemas.final_exams import FinalExamSubmitRequest
    with db_factory() as db:
        result = submit_final_exam(started.attempt_id,
            FinalExamSubmitRequest(answers=submission), db)
        certificates = list_certificates(learner_id, db)
        cert = db.get(m.LearnerCertificate, certificates[0].id)
        assert result.active_path_id == "path-recent-tie"
        assert result.certificate.expires_at == cert.issued_at.replace(
            year=cert.issued_at.year + 1, tzinfo=timezone.utc
        )
        assert result.certificate.validity_status == "valid"
        assert result.certificate.status == "issued"
        detail = get_certificate(learner_id, cert.id, db)
        assert detail.path_id == path_id
        assert detail.provider_name == "Amazon Web Services"
        verification = verify_certificate(cert.certificate_number, db)
        assert set(verification.model_dump()) == {
            "certificate_number", "course_title", "provider_name", "learner_display_name",
            "issued_at", "expires_at", "validity_status",
        }
        assert verification.validity_status == "valid"
        assert "learner_id" not in verification.model_dump()

        # Dashboard reads the active row committed along with issuance.
        dashboard_data = dashboard(learner_id, None, 0, 4, 10, db)
        assert dashboard_data.active_path_id == "path-recent-tie"

        cert.expires_at = datetime.now(timezone.utc)
        db.flush()
        assert get_certificate(learner_id, cert.id, db).validity_status == "expired"
        assert verify_certificate(cert.certificate_number, db).validity_status == "expired"
        cert.status = "revoked"
        db.flush()
        assert verify_certificate(cert.certificate_number, db).validity_status == "revoked"


def test_progression_breaks_equal_activity_ties_by_path_id(db_factory):
    learner_id, _path_id, _questions = final_exam_fixture(db_factory)
    with db_factory() as db:
        _add_path(db, learner_id, "tie-b", 2, 1)
        _add_path(db, learner_id, "tie-a", 4, 2)
        same_time = datetime(2026, 3, 1, tzinfo=timezone.utc)
        for path_id in ("tie-a", "tie-b"):
            db.add(m.LearningActivity(learner_id=learner_id, path_id=path_id,
                event_type="topic_mastered", label="same time", occurred_at=same_time))
        assert select_next_active_path(db, learner_id) == "tie-a"


def test_progression_uses_stable_fallback_or_null(db_factory):
    learner_id, _path_id, _questions = final_exam_fixture(db_factory)
    with db_factory() as db:
        # The fixture's enrolled course is complete, so no in-progress enrollment qualifies.
        _add_path(db, learner_id, "stable-z", 1)
        _add_path(db, learner_id, "stable-a", 1)
        assert select_next_active_path(db, learner_id) == "stable-a"
        db.commit()
        assert db.get(m.LearnerPath, (learner_id, "stable-a")).is_active
        assert not db.get(m.LearnerPath, (learner_id, "stable-z")).is_active


def test_progression_leaves_null_when_no_published_candidate(db_factory):
    learner_id, path_id, _questions = final_exam_fixture(db_factory)
    with db_factory() as db:
        path = db.get(m.CertificationPath, path_id)
        path.is_published = False
        assert select_next_active_path(db, learner_id) is None
        db.commit()
        assert db.scalar(select(m.LearnerPath.path_id).where(
            m.LearnerPath.learner_id == learner_id,
            m.LearnerPath.is_active.is_(True),
        )) is None
