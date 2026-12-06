"""Server-owned certificate validity and learner course progression rules."""

from datetime import datetime, timezone

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app import models as m


def add_calendar_year(value: datetime) -> datetime:
    """Add one calendar year, clamping leap day to the final day of February."""
    try:
        return value.replace(year=value.year + 1)
    except ValueError:
        return value.replace(year=value.year + 1, month=2, day=28)


def certificate_validity_status(certificate: m.LearnerCertificate,
                                now: datetime | None = None) -> str:
    if certificate.status == "revoked":
        return "revoked"
    now = now or datetime.now(timezone.utc)
    if now.tzinfo is None:
        now = now.replace(tzinfo=timezone.utc)
    expires_at = certificate.expires_at
    if expires_at.tzinfo is None:
        expires_at = expires_at.replace(tzinfo=timezone.utc)
    return "valid" if now < expires_at else "expired"


def _path_topic_state(db: Session, learner_id, path_id: str):
    required = set(db.scalars(select(m.PathTopic.topic_id).where(
        m.PathTopic.path_id == path_id,
        m.PathTopic.is_required.is_(True),
    )).all())
    mastered = set(db.scalars(select(m.TopicProgress.topic_id).where(
        m.TopicProgress.learner_id == learner_id,
        m.TopicProgress.path_id == path_id,
        m.TopicProgress.status == "mastered",
        m.TopicProgress.topic_id.in_(required) if required else False,
    )).all())
    return required, mastered


def select_next_active_path(db: Session, learner_id) -> str | None:
    """Prefer the most complete unfinished enrollment, then a stable catalog path."""
    issued_path_ids = set(db.scalars(select(m.LearnerCertificate.path_id).where(
        m.LearnerCertificate.learner_id == learner_id,
        m.LearnerCertificate.status == "issued",
    )).all())
    enrollments = db.execute(
        select(m.LearnerPath, m.CertificationPath)
        .join(m.CertificationPath, m.CertificationPath.id == m.LearnerPath.path_id)
        .where(m.LearnerPath.learner_id == learner_id,
               m.CertificationPath.is_published.is_(True))
    ).all()
    enrolled_ids = {path.id for _, path in enrollments}
    candidates = []
    completed_enrollment_ids = set()
    for _, path in enrollments:
        if path.id in issued_path_ids:
            continue
        required, mastered = _path_topic_state(db, learner_id, path.id)
        if not required:
            continue
        if required <= mastered:
            completed_enrollment_ids.add(path.id)
            continue
        last_activity = db.scalar(select(func.max(m.LearningActivity.occurred_at)).where(
            m.LearningActivity.learner_id == learner_id,
            m.LearningActivity.path_id == path.id,
        ))
        candidates.append((len(mastered) / len(required), last_activity, path.id))

    if candidates:
        # Recent activity sorts ahead of older activity; null activity sorts last.
        candidates.sort(key=lambda row: (
            -row[0], row[1] is None,
            -row[1].timestamp() if row[1] is not None else 0,
            row[2],
        ))
        chosen_path_id = candidates[0][2]
    else:
        paths = db.scalars(select(m.CertificationPath).where(
            m.CertificationPath.is_published.is_(True),
        ).order_by(m.CertificationPath.id)).all()
        chosen_path_id = None
        for path in paths:
            if path.id in issued_path_ids or path.id in completed_enrollment_ids:
                continue
            required, mastered = _path_topic_state(db, learner_id, path.id)
            if not required or (path.id in enrolled_ids and required <= mastered):
                continue
            chosen_path_id = path.id
            break

    db.query(m.LearnerPath).filter_by(learner_id=learner_id).update(
        {"is_active": False}, synchronize_session=False
    )
    if chosen_path_id is not None:
        enrollment = db.get(m.LearnerPath, (learner_id, chosen_path_id))
        if enrollment is None:
            enrollment = m.LearnerPath(learner_id=learner_id, path_id=chosen_path_id)
            db.add(enrollment)
        enrollment.is_active = True
    return chosen_path_id


def certificate_pdf(cert) -> bytes:
    from app.services.certificate_artwork import artwork_pdf, certificate_values
    return artwork_pdf(certificate_values(cert))
