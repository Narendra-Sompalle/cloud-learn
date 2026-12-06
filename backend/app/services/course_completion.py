"""Automatic, server-validated course completion from required topic quizzes."""
from datetime import datetime, timezone
import uuid

from sqlalchemy import select
from sqlalchemy.orm import Session

from app import models as m
from app.core.config import settings
from app.infrastructure.storage import get_storage
from app.services.certificates import add_calendar_year, certificate_pdf, select_next_active_path


def complete_course(db: Session, learner_id: uuid.UUID, path_id: str):
    db.flush()
    enrollment = db.scalar(select(m.LearnerPath).where(
        m.LearnerPath.learner_id == learner_id, m.LearnerPath.path_id == path_id,
    ).with_for_update())
    if enrollment is None:
        return None
    existing = db.scalar(select(m.LearnerCertificate).where(
        m.LearnerCertificate.learner_id == learner_id,
        m.LearnerCertificate.path_id == path_id,
        m.LearnerCertificate.status == "issued",
    ).order_by(m.LearnerCertificate.issued_at.desc()))
    if existing:
        return existing
    # Revocation must not be bypassed by repeatedly claiming the same course.
    if db.scalar(select(m.LearnerCertificate.id).where(
        m.LearnerCertificate.learner_id == learner_id,
        m.LearnerCertificate.path_id == path_id,
        m.LearnerCertificate.completion_source == "topic_quizzes",
    )):
        return None
    path = db.get(m.CertificationPath, path_id)
    if path is None or not path.is_published:
        return None
    required = set(db.scalars(select(m.PathTopic.topic_id).where(
        m.PathTopic.path_id == path_id, m.PathTopic.is_required.is_(True),
    )).all())
    if not required:
        return None
    mastered = set(db.scalars(select(m.TopicProgress.topic_id).where(
        m.TopicProgress.learner_id == learner_id, m.TopicProgress.path_id == path_id,
        m.TopicProgress.topic_id.in_(required), m.TopicProgress.status == "mastered",
    )).all())
    if mastered != required:
        return None
    attempts = db.scalars(select(m.QuizAttempt).where(
        m.QuizAttempt.learner_id == learner_id, m.QuizAttempt.topic_id.in_(required),
        m.QuizAttempt.passed.is_(True), m.QuizAttempt.total_questions > 0,
    ).order_by(m.QuizAttempt.attempted_at.desc(), m.QuizAttempt.id.desc())).all()
    latest = {}
    for attempt in attempts:
        latest.setdefault(attempt.topic_id, attempt)
    if set(latest) != required:
        return None
    score = sum(attempt.score for attempt in latest.values())
    total = sum(attempt.total_questions for attempt in latest.values())
    issued_at = datetime.now(timezone.utc)
    learner = db.get(m.Learner, learner_id)
    provider = db.get(m.Provider, path.provider_id)
    certificate = m.LearnerCertificate(
        learner_id=learner_id, path_id=path_id, completion_source="topic_quizzes",
        bank_id=None, final_exam_attempt_id=None, course_version=1,
        learner_name_snapshot=learner.display_name or "Learner",
        course_title_snapshot=path.name, provider_name_snapshot=provider.name,
        score=score, total_questions=total, score_percentage=round(score * 100 / total, 2),
        pass_threshold=settings.pass_percent, certificate_number=f"CP-{uuid.uuid4().hex[:16].upper()}",
        storage_key=f"certificates/{learner_id}/{uuid.uuid4()}.pdf",
        issued_at=issued_at, expires_at=add_calendar_year(issued_at),
    )
    db.add(certificate); db.flush()
    certificate.public_url = get_storage().put(certificate.storage_key, certificate_pdf(certificate), "application/pdf")
    enrollment.status = "completed"; enrollment.completed_at = issued_at
    enrollment.last_activity_at = issued_at
    db.add(m.LearningActivity(learner_id=learner_id, path_id=path_id,
        event_type="course_completed", label=f"Completed {path.name}"))
    select_next_active_path(db, learner_id)
    return certificate
