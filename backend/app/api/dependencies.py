import uuid
import hashlib
from datetime import datetime, timezone
from fastapi import Depends, HTTPException, Request
from sqlalchemy import select
from sqlalchemy.orm import Session

from app import models as m
from app.core.config import settings
from app.database.session import get_db
from app.services.auth import get_current_user


def write_enabled():
    if not settings.public_writes_enabled:
        raise HTTPException(503, "Public write endpoints are disabled")


def learner_or_404(db: Session, learner_id: uuid.UUID):
    learner = db.get(m.Learner, learner_id)
    if not learner:
        raise HTTPException(404, "Learner not found")
    return learner


def require_owned_learner_request(
    request: Request,
    db: Session = Depends(get_db),
    user: m.CloudpathUser = Depends(get_current_user),
):
    """Authorize a learner or attempt identifier from a protected route."""
    learner_key = request.path_params.get("learner_id") or request.query_params.get("learner_id")
    if learner_key:
        try:
            learner_id = uuid.UUID(str(learner_key))
        except ValueError as exc:
            raise HTTPException(404, "Learner not found") from exc
        learner = db.get(m.Learner, learner_id)
        if learner is None or learner.user_id != user.id:
            raise HTTPException(404, "Learner not found")
        return

    attempt_key = request.path_params.get("attempt_id")
    if attempt_key:
        try:
            attempt_id = uuid.UUID(str(attempt_key))
        except ValueError as exc:
            raise HTTPException(404, "Attempt not found") from exc
        attempt = db.get(m.PracticeTestAttempt, attempt_id)
        learner_id = attempt.learner_id if attempt is not None else None
        if learner_id is None:
            final_attempt = db.get(m.CourseFinalExamAttempt, attempt_id)
            learner_id = final_attempt.learner_id if final_attempt is not None else None
        learner = db.get(m.Learner, learner_id) if learner_id else None
        if learner is None or learner.user_id != user.id:
            raise HTTPException(404, "Attempt not found")


def require_cookie_owned_learner_request(
    request: Request,
    db: Session = Depends(get_db),
):
    """Authenticate and authorize exclusively from cloudpath_session cookie."""
    token = request.cookies.get("cloudpath_session")
    if not token:
        raise HTTPException(401, "Authentication required")
    session = db.scalar(select(m.AuthSession).where(
        m.AuthSession.token_hash == hashlib.sha256(token.encode()).hexdigest(),
        m.AuthSession.revoked_at.is_(None),
    ))
    if session is None:
        raise HTTPException(401, "Invalid or expired session")
    expires_at = session.expires_at
    if expires_at.tzinfo is None:
        expires_at = expires_at.replace(tzinfo=timezone.utc)
    if datetime.now(timezone.utc) >= expires_at:
        raise HTTPException(401, "Invalid or expired session")

    learner_key = request.path_params.get("learner_id")
    if not learner_key and "attempt_id" not in request.path_params:
        learner_key = request.query_params.get("learner_id")
    if learner_key:
        try:
            learner_id = uuid.UUID(str(learner_key))
        except ValueError as exc:
            raise HTTPException(404, "Learner not found") from exc
        learner = db.get(m.Learner, learner_id)
    else:
        attempt_key = request.path_params.get("attempt_id")
        try:
            attempt_id = uuid.UUID(str(attempt_key)) if attempt_key else None
        except ValueError as exc:
            raise HTTPException(404, "Attempt not found") from exc
        attempt = db.get(m.PracticeTestAttempt, attempt_id) if attempt_id else None
        if attempt is None and attempt_id:
            attempt = db.get(m.CourseFinalExamAttempt, attempt_id)
        learner = db.get(m.Learner, attempt.learner_id) if attempt else None
    if learner is None or learner.user_id != session.user_id:
        raise HTTPException(404, "Learner not found")


def page(query, limit: int, offset: int):
    return query.limit(limit).offset(offset)


def topic_detail(db: Session, topic: m.Topic):
    terms = db.scalars(
        select(m.TopicTerm)
        .where(m.TopicTerm.topic_id == topic.id)
        .order_by(m.TopicTerm.position)
    ).all()
    links = db.scalars(
        select(m.DocumentationLink)
        .where(m.DocumentationLink.topic_id == topic.id)
        .order_by(m.DocumentationLink.position)
    ).all()
    blogs = db.scalars(
        select(m.BlogPost)
        .where(m.BlogPost.topic_id == topic.id, m.BlogPost.status == "published")
        .order_by(m.BlogPost.published_at.desc())
    ).all()
    return {
        "id": topic.id,
        "slug": topic.slug,
        "title": topic.title,
        "duration_minutes": topic.duration_minutes,
        "summary": topic.summary,
        "example": topic.example,
        "simple_explanation": topic.simple_explanation,
        "simple_example": topic.simple_example,
        "content_html": topic.content_html if topic.content_status == "published" else None,
        "terms": [t.term for t in terms],
        "documentation_links": [
            {
                "title": x.title,
                "provider_id": x.provider_id,
                "topic_label": x.topic_label,
                "url": x.url,
                "is_sample": x.is_sample,
            }
            for x in links
        ],
        "published_blogs": [
            {
                "id": str(b.id),
                "title": b.title,
                "slug": b.slug,
                "summary": b.summary,
                "body": b.body,
                "version": b.version,
                "published_at": b.published_at,
            }
            for b in blogs
        ],
    }
