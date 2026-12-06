import uuid
from datetime import date, datetime, time, timedelta, timezone
from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from sqlalchemy import select, not_, exists
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session
from app import models as m
from app.services.topic_access import graded_topic_ids, require_topic_unlocked
from app.core.config import settings
from app.database.session import get_db
from app.schemas import ActivityEventIn, LearnerCreate, LearnerOut, ProgressUpdate
from app.api.dependencies import (
    learner_or_404, page, require_owned_learner_request, write_enabled,
)
from app.services.auth import get_current_user
from app.services.auth import get_current_auth_session
from app.schemas.responses import (
    ActivePathResponse,
    ActivityResponse,
    ActivityDayResponse,
    DashboardTopicResponse,
    DashboardActivityResponse,
    LearnerProgressResponse,
    LearnerProviderCertificationResponse,
    LearnerDashboardResponse,
    SavedTopicResponse,
    SavedTopicToggleResponse,
    TopicInsightResponse,
    ProgressUpdateResponse,
    WeeklyStreakResponse,
)
from app.schemas.roadmaps import LearnerCredentialIn, ProviderCertificationIn

router = APIRouter(dependencies=[Depends(require_owned_learner_request)])


def require_session_cookie(
    request: Request,
    _session: m.AuthSession = Depends(get_current_auth_session),
):
    """This endpoint is cookie-authenticated; bearer tokens alone are not accepted."""
    if not request.cookies.get("cloudpath_session"):
        raise HTTPException(401, "Authentication required")

@router.post(
    "/api/v1/learners", response_model=LearnerOut, tags=["learners"], status_code=201
)
def create_learner(payload: LearnerCreate, db: Session = Depends(get_db),
                   user: m.CloudpathUser = Depends(get_current_user)):
    write_enabled()
    existing = db.scalar(select(m.Learner).where(m.Learner.user_id == user.id))
    if existing is not None:
        return existing
    x = m.Learner(user_id=user.id, display_name=payload.display_name)
    db.add(x)
    db.commit()
    db.refresh(x)
    return x


@router.get("/api/v1/learners/{learner_id}", response_model=LearnerOut, tags=["learners"])
def get_learner(learner_id: uuid.UUID, db: Session = Depends(get_db)):
    return learner_or_404(db, learner_id)


@router.get(
    "/api/v1/learners/{learner_id}/certifications",
    tags=["learners"],
    summary="List external provider certifications",
    description="Requires the cloudpath_session cookie and learner ownership. This list is independent of certification recommendations and excludes Cloudpath course awards.",
    response_model=list[LearnerProviderCertificationResponse],
    dependencies=[Depends(require_session_cookie)],
)
def list_provider_certifications(learner_id: uuid.UUID, db: Session = Depends(get_db)):
    """Return external provider certifications, independent of roadmap recommendations."""
    rows = db.scalars(
        select(m.LearnerCredential)
        .where(m.LearnerCredential.learner_id == learner_id)
        .order_by(
            m.LearnerCredential.earned_at.desc(),
            m.LearnerCredential.provider,
            m.LearnerCredential.exam_code,
        )
    ).all()
    return [_provider_certification_output(db, row) for row in rows]


def _provider_certification_output(db: Session, row: m.LearnerCredential) -> dict:
    credential = db.get(m.Credential, row.credential_id) if row.credential_id else None
    category = db.get(m.CredentialCategory, credential.category_id) if credential else None
    effective_provider_id = row.provider_id or (category.provider_id if category else None)
    provider_row = db.get(m.Provider, effective_provider_id) if effective_provider_id else None
    return {
        "id": row.id,
        "provider_id": row.provider_id or (category.provider_id if category else None),
        "credential_id": row.credential_id,
        "provider": row.provider or (provider_row.name if provider_row else ""),
        "credential_name": row.credential_name or (credential.name if credential else ""),
        "exam_code": row.exam_code or (credential.code if credential else ""),
        "earned_at": row.earned_at,
        "expires_at": row.expires_at,
        "verification_status": row.verification_status,
        "source": row.source,
    }


def _resolve_provider_certification(db: Session, payload: ProviderCertificationIn) -> dict:
    provider_id = payload.provider_id
    provider_name = payload.provider.strip() if payload.provider else None
    credential_name = payload.credential_name.strip() if payload.credential_name else None
    exam_code = payload.exam_code.strip().upper() if payload.exam_code else None
    if provider_id:
        provider_row = db.get(m.Provider, provider_id)
        if provider_row is None:
            raise HTTPException(422, "Unknown provider_id")
        if provider_name and provider_name.casefold() != provider_row.name.casefold():
            raise HTTPException(422, "provider does not match provider_id")
        provider_name = provider_row.name
    credential = db.get(m.Credential, payload.credential_id) if payload.credential_id else None
    if payload.credential_id and credential is None:
        raise HTTPException(422, "Unknown credential_id")
    if credential:
        category = db.get(m.CredentialCategory, credential.category_id)
        catalog_provider = db.get(m.Provider, category.provider_id) if category else None
        if provider_id and category and provider_id != category.provider_id:
            raise HTTPException(422, "credential_id does not belong to provider_id")
        if (
            provider_name and catalog_provider
            and provider_name.casefold() != catalog_provider.name.casefold()
        ):
            raise HTTPException(422, "provider does not match credential_id")
        provider_id = category.provider_id if category else provider_id
        provider_name = catalog_provider.name if catalog_provider else provider_name
        credential_name = credential_name or credential.name
        exam_code = exam_code or (credential.code.upper() if credential.code else None)
    if not provider_name or not credential_name or not exam_code:
        raise HTTPException(422, "Provide provider, credential_name, and exam_code, or link a catalog credential")
    return {
        "provider_id": provider_id,
        "credential_id": credential.id if credential else None,
        "provider": provider_name,
        "credential_name": credential_name,
        "exam_code": exam_code,
        "earned_at": payload.earned_at,
        "expires_at": payload.expires_at,
    }


@router.post(
    "/api/v1/learners/{learner_id}/certifications",
    tags=["learners"], status_code=201,
    summary="Record a self-reported provider certification",
    description="Requires the cloudpath_session cookie and learner ownership. Send provider, credential_name, exam_code, and earned_at, or link an existing credential_id. New records are unverified and marked self_reported. A duplicate achievement returns 409.",
    response_model=LearnerProviderCertificationResponse,
    dependencies=[Depends(require_session_cookie)],
)
def add_provider_certification(
    learner_id: uuid.UUID,
    payload: ProviderCertificationIn,
    db: Session = Depends(get_db),
):
    write_enabled()
    learner_or_404(db, learner_id)
    row = m.LearnerCredential(
        learner_id=learner_id,
        **_resolve_provider_certification(db, payload),
        verification_status="unverified",
        source="self_reported",
    )
    db.add(row)
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(409, "This certification achievement is already recorded") from exc
    db.refresh(row)
    return _provider_certification_output(db, row)


@router.put(
    "/api/v1/learners/{learner_id}/certifications/{certification_id}",
    tags=["learners"],
    summary="Update a self-reported provider certification",
    description="Requires the cloudpath_session cookie and learner ownership. The record remains unverified and self-reported.",
    response_model=LearnerProviderCertificationResponse,
    dependencies=[Depends(require_session_cookie)],
)
def update_provider_certification(
    learner_id: uuid.UUID,
    certification_id: uuid.UUID,
    payload: ProviderCertificationIn,
    db: Session = Depends(get_db),
):
    write_enabled()
    row = db.scalar(select(m.LearnerCredential).where(
        m.LearnerCredential.id == certification_id,
        m.LearnerCredential.learner_id == learner_id,
    ))
    if row is None:
        raise HTTPException(404, "Certification not found")
    for key, value in _resolve_provider_certification(db, payload).items():
        setattr(row, key, value)
    row.verification_status = "unverified"
    row.source = "self_reported"
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(409, "This certification achievement is already recorded") from exc
    db.refresh(row)
    return _provider_certification_output(db, row)


@router.delete(
    "/api/v1/learners/{learner_id}/certifications/{certification_id}",
    tags=["learners"], status_code=204, response_model=None,
    summary="Delete a learner certification",
    description="Requires the cloudpath_session cookie and learner ownership. Only the specified learner's certification can be removed.",
    dependencies=[Depends(require_session_cookie)],
)
def delete_provider_certification(
    learner_id: uuid.UUID,
    certification_id: uuid.UUID,
    db: Session = Depends(get_db),
):
    write_enabled()
    row = db.scalar(select(m.LearnerCredential).where(
        m.LearnerCredential.id == certification_id,
        m.LearnerCredential.learner_id == learner_id,
    ))
    if row is None:
        raise HTTPException(404, "Certification not found")
    db.delete(row)
    db.commit()


def _credential_detail(db: Session, credential: m.Credential) -> dict:
    category = db.get(m.CredentialCategory, credential.category_id)
    provider = db.get(m.Provider, category.provider_id) if category else None
    return {
        "id": credential.id,
        "provider_id": category.provider_id if category else None,
        "provider_name": provider.name if provider else None,
        "exam_code": credential.code,
        "name": credential.name,
        "official_url": credential.url,
        "status": credential.status,
    }


def _credential_learning_paths(db: Session, credential_id: uuid.UUID) -> list[dict]:
    rows = db.execute(
        select(m.CertificationPath, m.PathCredential.position)
        .join(m.PathCredential, m.PathCredential.path_id == m.CertificationPath.id)
        .where(
            m.PathCredential.credential_id == credential_id,
            m.CertificationPath.is_published.is_(True),
        )
        .order_by(m.CertificationPath.name, m.CertificationPath.id)
    ).all()
    return [
        {"id": path.id, "provider_id": path.provider_id, "slug": path.slug,
         "name": path.name, "level": path.level, "description": path.description}
        for path, _position in rows
    ]


@router.get("/api/v1/learners/{learner_id}/learning-paths", tags=["progress"])
def learner_learning_paths(learner_id: uuid.UUID, db: Session = Depends(get_db)):
    """Return active continuation candidates, newest learner activity first."""
    learner_or_404(db, learner_id)
    has_certificate = exists(
        select(1).where(
            m.LearnerCertificate.learner_id == learner_id,
            m.LearnerCertificate.path_id == m.LearnerPath.path_id,
        )
    )
    rows = db.execute(
        select(m.LearnerPath, m.CertificationPath)
        .join(m.CertificationPath, m.CertificationPath.id == m.LearnerPath.path_id)
        .where(
            m.LearnerPath.learner_id == learner_id,
            m.LearnerPath.status == "in_progress",
            m.LearnerPath.completed_at.is_(None),
            m.CertificationPath.is_published.is_(True),
            ~has_certificate,
        )
        .order_by(m.LearnerPath.last_activity_at.desc().nulls_last(), m.LearnerPath.path_id)
    ).all()
    from app.api.routes.catalog import _path_credentials
    return [
        {
            "path_id": enrollment.path_id,
            "status": enrollment.status,
            "started_at": enrollment.started_at,
            "last_activity_at": enrollment.last_activity_at,
            "completed_at": enrollment.completed_at,
            "path": {
                "id": path.id, "provider_id": path.provider_id, "slug": path.slug,
                "name": path.name, "level": path.level, "description": path.description,
                "estimated_hours": path.estimated_hours,
                "credentials": _path_credentials(db, path.id),
            },
        }
        for enrollment, path in rows
    ]


@router.get("/api/v1/learners/{learner_id}/earned-credentials", tags=["roadmaps"])
def list_earned_credentials(learner_id: uuid.UUID, db: Session = Depends(get_db)):
    learner_or_404(db, learner_id)
    rows = db.scalars(
        select(m.LearnerCredential)
        .where(
            m.LearnerCredential.learner_id == learner_id,
            m.LearnerCredential.credential_id.is_not(None),
        )
        .order_by(m.LearnerCredential.earned_at.desc(), m.LearnerCredential.id)
    ).all()
    return [
        {"id": row.id, "credential": _credential_detail(db, row.credential),
         "earned_at": row.earned_at, "verification_status": row.verification_status,
         "source": row.source}
        for row in rows
    ]


@router.post("/api/v1/learners/{learner_id}/earned-credentials", tags=["roadmaps"], status_code=201)
def add_earned_credential(
    learner_id: uuid.UUID, payload: LearnerCredentialIn, db: Session = Depends(get_db)
):
    write_enabled()
    learner_or_404(db, learner_id)
    credential = db.get(m.Credential, payload.credential_id)
    if not credential:
        raise HTTPException(404, "Credential not found")
    if db.scalar(select(m.LearnerCredential.id).where(
        m.LearnerCredential.learner_id == learner_id,
        m.LearnerCredential.credential_id == payload.credential_id,
        m.LearnerCredential.earned_at == payload.earned_at,
    )):
        raise HTTPException(409, "Credential is already recorded for this learner")
    row = m.LearnerCredential(
        learner_id=learner_id, credential_id=payload.credential_id,
        earned_at=payload.earned_at, source=payload.source,
        verification_status="unverified",
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    return {"id": row.id, "credential": _credential_detail(db, credential),
            "earned_at": row.earned_at, "verification_status": row.verification_status,
            "source": row.source}


@router.get("/api/v1/learners/{learner_id}/certification-recommendations", tags=["roadmaps"])
@router.get("/api/v1/learners/{learner_id}/credential-recommendations", tags=["roadmaps"], include_in_schema=False)
def credential_recommendations(learner_id: uuid.UUID, db: Session = Depends(get_db)):
    learner_or_404(db, learner_id)
    earned_vendor_ids = select(m.LearnerCredential.credential_id).where(
        m.LearnerCredential.learner_id == learner_id,
        m.LearnerCredential.credential_id.is_not(None),
        m.LearnerCredential.verification_status != "rejected",
    )
    # A Cloudpath course certificate may link to one or more catalog credentials.
    # Treat those as completed inputs to the same curated roadmap without recording
    # them as externally issued vendor certifications.
    earned_course_credential_ids = select(m.PathCredential.credential_id).join(
        m.LearnerCertificate, m.LearnerCertificate.path_id == m.PathCredential.path_id
    ).where(
        m.LearnerCertificate.learner_id == learner_id,
        m.LearnerCertificate.status == "issued",
    )
    earned_ids = earned_vendor_ids.union(earned_course_credential_ids)
    course_source_ids = select(m.PathCredential.credential_id).join(
        m.LearnerCertificate, m.LearnerCertificate.path_id == m.PathCredential.path_id
    ).where(
        m.LearnerCertificate.learner_id == learner_id,
        m.LearnerCertificate.status == "issued",
    )
    source_ids = earned_vendor_ids.union(course_source_ids)
    rows = db.scalars(
        select(m.CredentialRecommendation)
        .where(
            m.CredentialRecommendation.source_credential_id.in_(source_ids),
            ~m.CredentialRecommendation.recommended_credential_id.in_(earned_ids),
        )
        .order_by(m.CredentialRecommendation.position,
                  m.CredentialRecommendation.recommended_credential_id)
    ).all()
    result = []
    for recommendation in rows:
        source = db.get(m.Credential, recommendation.source_credential_id)
        target = db.get(m.Credential, recommendation.recommended_credential_id)
        if source is None or target is None:
            continue
        source_certificate = db.scalar(select(m.LearnerCertificate).join(
            m.PathCredential, m.PathCredential.path_id == m.LearnerCertificate.path_id
        ).where(
            m.LearnerCertificate.learner_id == learner_id,
            m.LearnerCertificate.status == "issued",
            m.PathCredential.credential_id == recommendation.source_credential_id,
        ).order_by(m.LearnerCertificate.issued_at.desc()).limit(1))
        category = db.get(m.CredentialCategory, target.category_id)
        target_provider = db.get(m.Provider, category.provider_id) if category else None
        rationale = recommendation.rationale
        if source_certificate:
            rationale = (
                f"Based on your Cloudpath course certificate for "
                f"{source_certificate.course_title_snapshot}: {rationale}"
            )
        result.append({
            "id": str(target.id),
            "provider": target_provider.name if target_provider else "",
            "credential_name": target.name,
            "exam_code": target.code or "",
            "summary": recommendation.rationale,
            "rationale": rationale,
            "url": target.url,
            "journey_id": None,
            "based_on_course_certificate": ({
                "course_title": source_certificate.course_title_snapshot,
                "certificate_number": source_certificate.certificate_number,
                "issued_at": source_certificate.issued_at,
            } if source_certificate else None),
            "source_credential": _credential_detail(db, source),
            "learning_paths": _credential_learning_paths(db, target.id),
            "position": recommendation.position,
            "basis": "completed_cloudpath_course" if source_certificate else "earned_vendor_credential",
        })
    return result


@router.put("/api/v1/learners/{learner_id}/active-path", tags=["progress"], response_model=ActivePathResponse)
def set_active(learner_id: uuid.UUID, path_id: str, db: Session = Depends(get_db)):
    write_enabled()
    learner_or_404(db, learner_id)
    if not db.get(m.CertificationPath, path_id):
        raise HTTPException(404, "Path not found")
    previous_active_path_id = db.scalar(
        select(m.LearnerPath.path_id).where(
            m.LearnerPath.learner_id == learner_id,
            m.LearnerPath.is_active.is_(True),
        )
    )
    db.query(m.LearnerPath).filter_by(learner_id=learner_id).update(
        {"is_active": False}
    )
    row = db.get(m.LearnerPath, (learner_id, path_id))
    now = datetime.now(timezone.utc)
    if row:
        row.is_active = True
        row.last_activity_at = now
    else:
        db.add(m.LearnerPath(
            learner_id=learner_id, path_id=path_id, is_active=True,
            last_activity_at=now,
        ))
    if previous_active_path_id != path_id:
        db.add(
            m.LearningActivity(
                learner_id=learner_id,
                path_id=path_id,
                event_type="path_activated",
                label="Started learning path",
            )
        )
    db.commit()
    return {"learner_id": str(learner_id), "active_path_id": path_id}


@router.get("/api/v1/learners/{learner_id}/progress", tags=["progress"], response_model=LearnerProgressResponse)
def get_progress(
    learner_id: uuid.UUID, path_id: str | None = None, db: Session = Depends(get_db)
):
    learner_or_404(db, learner_id)
    q = select(m.TopicProgress).where(m.TopicProgress.learner_id == learner_id)
    if path_id:
        q = q.where(m.TopicProgress.path_id == path_id)
    active = db.scalar(
        select(m.LearnerPath.path_id).where(
            m.LearnerPath.learner_id == learner_id, m.LearnerPath.is_active.is_(True)
        )
    )
    graded = graded_topic_ids(db, learner_id)
    return {
        "active_path_id": active,
        "topic_status": {
            f"{x.path_id}:{x.topic_id}": (
                "mastered" if x.topic_id in graded and x.status != "not_started"
                else "learning" if x.status == "mastered" else x.status
            )
            for x in db.scalars(q)
        },
        "paths": [
            {
                "path_id": x.path_id,
                "is_active": x.is_active,
                "started_at": x.started_at,
                "status": x.status,
                "last_activity_at": x.last_activity_at,
                "completed_at": x.completed_at,
            }
            for x in db.scalars(
                select(m.LearnerPath).where(m.LearnerPath.learner_id == learner_id)
            )
        ],
    }


@router.put(
    "/api/v1/learners/{learner_id}/progress/{path_id}/{topic_id}", tags=["progress"], response_model=ProgressUpdateResponse
)
def update_progress(
    learner_id: uuid.UUID,
    path_id: str,
    topic_id: str,
    payload: ProgressUpdate,
    db: Session = Depends(get_db),
):
    write_enabled()
    learner_or_404(db, learner_id)
    if payload.status not in {"not_started", "learning", "needs_review", "mastered"}:
        raise HTTPException(422, "Invalid progress status")
    if not db.get(m.CertificationPath, path_id):
        raise HTTPException(404, "Path not found")
    if not db.get(m.PathTopic, (path_id, topic_id)):
        raise HTTPException(404, "Topic is not part of the requested learning path")
    if payload.status != "not_started":
        require_topic_unlocked(db, learner_id, path_id, topic_id)
    passed = topic_id in graded_topic_ids(db, learner_id)
    if payload.status == "mastered" and not passed:
        raise HTTPException(409, "Pass this topic's quiz to complete this stop.")
    enrollment = db.get(m.LearnerPath, (learner_id, path_id))
    now = datetime.now(timezone.utc)
    if enrollment is None:
        enrollment = m.LearnerPath(
            learner_id=learner_id, path_id=path_id, last_activity_at=now
        )
        db.add(enrollment)
    else:
        enrollment.last_activity_at = now
    row = db.get(m.TopicProgress, (learner_id, path_id, topic_id))
    status = "mastered" if row and passed and payload.status in {"learning", "needs_review"} else payload.status
    changed = row is None or row.status != status
    if row:
        row.status = status
    else:
        db.add(
            m.TopicProgress(
                learner_id=learner_id,
                path_id=path_id,
                topic_id=topic_id,
                status=status,
            )
        )
    if changed:
        db.add(
            m.LearningActivity(
                learner_id=learner_id,
                path_id=path_id,
                topic_id=topic_id,
                event_type="progress_updated",
                label=f"Updated topic progress: {status}",
            )
        )
    db.commit()
    return {"path_id": path_id, "topic_id": topic_id, "status": status}


@router.get("/api/v1/learners/{learner_id}/saved-topics", tags=["progress"], response_model=list[SavedTopicResponse])
def saved(learner_id: uuid.UUID, db: Session = Depends(get_db)):
    learner_or_404(db, learner_id)
    return db.scalars(
        select(m.SavedTopic).where(m.SavedTopic.learner_id == learner_id)
    ).all()


@router.put("/api/v1/learners/{learner_id}/saved-topics/{topic_id}", tags=["progress"], response_model=SavedTopicToggleResponse)
def toggle_saved(learner_id: uuid.UUID, topic_id: str, db: Session = Depends(get_db)):
    write_enabled()
    learner_or_404(db, learner_id)
    key = (learner_id, topic_id)
    row = db.get(m.SavedTopic, key)
    if row:
        db.delete(row)
        saved = False
    else:
        db.add(m.SavedTopic(learner_id=learner_id, topic_id=topic_id))
        saved = True
    db.commit()
    return {"topic_id": topic_id, "saved": saved}


@router.get("/api/v1/learners/{learner_id}/activity", tags=["progress"], response_model=list[ActivityResponse])
def activity(
    learner_id: uuid.UUID,
    limit: int = Query(50, ge=1, le=100),
    offset: int = Query(0, ge=0),
    from_date: date | None = None,
    to_date: date | None = None,
    timezone_offset_minutes: int = Query(0, ge=-840, le=840),
    db: Session = Depends(get_db),
):
    learner_or_404(db, learner_id)
    if not 1 <= limit <= 100 or offset < 0:
        raise HTTPException(422, "limit must be 1-100 and offset must be nonnegative")
    if from_date and to_date and from_date > to_date:
        raise HTTPException(422, "from_date must be on or before to_date")
    tz_offset = timedelta(minutes=timezone_offset_minutes)
    query = select(m.LearningActivity).where(
        m.LearningActivity.learner_id == learner_id
    )
    if from_date:
        start_utc = datetime.combine(from_date, time.min, timezone.utc) - tz_offset
        query = query.where(m.LearningActivity.occurred_at >= start_utc)
    if to_date:
        end_utc = datetime.combine(to_date + timedelta(days=1), time.min, timezone.utc) - tz_offset
        query = query.where(m.LearningActivity.occurred_at < end_utc)
    return db.scalars(
        page(
            query.order_by(m.LearningActivity.occurred_at.desc()),
            limit,
            offset,
        )
    ).all()


@router.post(
    "/api/v1/learners/{learner_id}/activity",
    tags=["progress"],
    response_model=ActivityResponse,
    status_code=201,
)
def record_activity(
    learner_id: uuid.UUID,
    payload: ActivityEventIn,
    response: Response,
    db: Session = Depends(get_db),
):
    """Record a small allowlisted learner event, idempotent by event ID."""
    write_enabled()
    learner_or_404(db, learner_id)

    existing = db.scalar(
        select(m.LearningActivity).where(
            m.LearningActivity.learner_id == learner_id,
            m.LearningActivity.event_id == payload.event_id,
        )
    )
    if existing is not None:
        if (
            existing.event_type != payload.event_type
            or existing.path_id != payload.path_id
            or existing.topic_id != payload.topic_id
        ):
            raise HTTPException(409, "event_id was already used for a different activity")
        response.status_code = 200
        return existing

    topic = db.scalar(
        select(m.Topic)
        .join(m.PathTopic, m.PathTopic.topic_id == m.Topic.id)
        .where(
            m.PathTopic.path_id == payload.path_id,
            m.PathTopic.topic_id == payload.topic_id,
        )
    )
    if topic is None:
        raise HTTPException(404, "Topic is not part of the requested learning path")

    label_prefix = {
        "lesson_opened": "Opened lesson",
        "quiz_attempted": "Attempted quiz",
    }[payload.event_type]
    event = m.LearningActivity(
        learner_id=learner_id,
        path_id=payload.path_id,
        topic_id=payload.topic_id,
        event_id=payload.event_id,
        event_type=payload.event_type,
        label=f"{label_prefix}: {topic.title}",
    )
    enrollment = db.get(m.LearnerPath, (learner_id, payload.path_id))
    now = datetime.now(timezone.utc)
    if enrollment is None:
        enrollment = m.LearnerPath(
            learner_id=learner_id, path_id=payload.path_id,
            last_activity_at=now,
        )
        db.add(enrollment)
    else:
        enrollment.last_activity_at = now
    db.add(event)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        # A concurrent retry may have won the unique (learner_id, event_id) race.
        existing = db.scalar(
            select(m.LearningActivity).where(
                m.LearningActivity.learner_id == learner_id,
                m.LearningActivity.event_id == payload.event_id,
            )
        )
        if existing is None:
            raise
        if (
            existing.event_type != payload.event_type
            or existing.path_id != payload.path_id
            or existing.topic_id != payload.topic_id
        ):
            raise HTTPException(409, "event_id was already used for a different activity")
        response.status_code = 200
        return existing
    db.refresh(event)
    return event


@router.get("/api/v1/learners/{learner_id}/insights", tags=["progress"], response_model=list[TopicInsightResponse])
def insights(learner_id: uuid.UUID, db: Session = Depends(get_db)):
    learner_or_404(db, learner_id)
    return db.scalars(
        select(m.LearnerTopicInsight)
        .where(m.LearnerTopicInsight.learner_id == learner_id)
        .order_by(m.LearnerTopicInsight.topic_id)
    ).all()


def _weekly_streak(
    db: Session,
    learner_id: uuid.UUID,
    week_start: date | None,
    timezone_offset_minutes: int,
    goal_days: int,
) -> WeeklyStreakResponse:
    """Count unique active local dates; the current streak ends today or yesterday."""
    if not 1 <= goal_days <= 7:
        raise HTTPException(422, "goal_days must be between 1 and 7")
    if not -840 <= timezone_offset_minutes <= 840:
        raise HTTPException(422, "timezone_offset_minutes must be between -840 and 840")
    offset = timedelta(minutes=timezone_offset_minutes)
    local_now = datetime.now(timezone.utc) + offset
    local_today = local_now.date()
    start = week_start or (local_today - timedelta(days=(local_today.weekday() + 1) % 7))
    end = start + timedelta(days=6)
    timestamps = db.scalars(
        select(m.LearningActivity.occurred_at).where(
            m.LearningActivity.learner_id == learner_id,
        )
    ).all()
    active_dates = {(stamp + offset).date() for stamp in timestamps}
    week_days = [start + timedelta(days=i) for i in range(7)]
    week_active_dates = active_dates.intersection(week_days)

    streak = 0
    cursor = local_today if local_today in active_dates else local_today - timedelta(days=1)
    while cursor in active_dates:
        streak += 1
        cursor -= timedelta(days=1)

    return WeeklyStreakResponse(
        week_start=start,
        week_end=end,
        goal_days=goal_days,
        active_days_count=len(week_active_dates),
        current_streak_days=streak,
        days=[ActivityDayResponse(date=day, is_active=day in active_dates) for day in week_days],
    )


@router.get(
    "/api/v1/learners/{learner_id}/activity/summary",
    tags=["progress"],
    response_model=WeeklyStreakResponse,
)
def activity_summary(
    learner_id: uuid.UUID,
    week_start: date | None = None,
    timezone_offset_minutes: int = Query(0, ge=-840, le=840),
    goal_days: int = Query(4, ge=1, le=7),
    db: Session = Depends(get_db),
):
    learner_or_404(db, learner_id)
    return _weekly_streak(db, learner_id, week_start, timezone_offset_minutes, goal_days)


@router.get(
    "/api/v1/learners/{learner_id}/dashboard",
    tags=["progress"],
    response_model=LearnerDashboardResponse,
)
def dashboard(
    learner_id: uuid.UUID,
    week_start: date | None = None,
    timezone_offset_minutes: int = Query(0, ge=-840, le=840),
    goal_days: int = Query(4, ge=1, le=7),
    activity_limit: int = Query(10, ge=1, le=50),
    db: Session = Depends(get_db),
):
    learner_or_404(db, learner_id)
    active_path_id = db.scalar(
        select(m.LearnerPath.path_id).where(
            m.LearnerPath.learner_id == learner_id,
            m.LearnerPath.is_active.is_(True),
        )
    )
    up_next = None
    revisit = None
    if active_path_id:
        topic_rows = db.execute(
            select(m.PathTopic, m.Topic)
            .join(m.Topic, m.Topic.id == m.PathTopic.topic_id)
            .where(m.PathTopic.path_id == active_path_id)
            .order_by(m.PathTopic.position)
        ).all()
        statuses = {
            row.topic_id: row.status
            for row in db.scalars(
                select(m.TopicProgress).where(
                    m.TopicProgress.learner_id == learner_id,
                    m.TopicProgress.path_id == active_path_id,
                )
            )
        }
        topic_insights = db.scalars(
            select(m.LearnerTopicInsight).where(
                m.LearnerTopicInsight.learner_id == learner_id
            )
        ).all()
        insight_by_topic: dict[str, list[m.LearnerTopicInsight]] = {}
        for insight in topic_insights:
            insight_by_topic.setdefault(insight.topic_id, []).append(insight)

        topic_recommendations = []
        for _, topic in topic_rows:
            status = statuses.get(topic.id, "not_started")
            item = DashboardTopicResponse(
                path_id=active_path_id,
                topic_id=topic.id,
                title=topic.title,
                slug=topic.slug,
                summary=topic.summary,
                duration_minutes=topic.duration_minutes,
                status=status,
            )
            topic_recommendations.append((topic, item))

        needs_review = [
            (topic, item)
            for topic, item in topic_recommendations
            if item.status == "needs_review"
        ]
        if needs_review:
            _, item = needs_review[0]
            revisit = item.model_copy(update={"reason": "needs_review"})

        if revisit is None:
            candidates = []
            for position, (_, topic) in enumerate(topic_rows):
                rows = insight_by_topic.get(topic.id, [])
                if rows:
                    weakest = min(rows, key=lambda insight: float(insight.mastery_score))
                    if float(weakest.mastery_score) < 70:
                        candidates.append((float(weakest.mastery_score), position, topic))
            if candidates:
                _, _, topic = min(candidates)
                item = next(
                    item
                    for candidate_topic, item in topic_recommendations
                    if candidate_topic.id == topic.id
                )
                revisit = item.model_copy(update={"reason": "low_mastery"})

        revisit_topic_id = revisit.topic_id if revisit else None
        up_next = next(
            (
                item
                for _, item in topic_recommendations
                if item.status not in {"mastered", "needs_review"}
                and item.topic_id != revisit_topic_id
            ),
            None,
        )

    activity_rows = db.execute(
        select(m.LearningActivity, m.Topic.title, m.CertificationPath.name)
        .outerjoin(m.Topic, m.Topic.id == m.LearningActivity.topic_id)
        .outerjoin(
            m.CertificationPath,
            m.CertificationPath.id == m.LearningActivity.path_id,
        )
        .where(m.LearningActivity.learner_id == learner_id)
        .order_by(m.LearningActivity.occurred_at.desc())
        .limit(activity_limit)
    ).all()
    recent_activity = [
        DashboardActivityResponse.model_validate(activity).model_copy(
            update={"topic_title": topic_title, "path_name": path_name}
        )
        for activity, topic_title, path_name in activity_rows
    ]
    return LearnerDashboardResponse(
        active_path_id=active_path_id,
        up_next=up_next,
        revisit=revisit,
        weekly_streak=_weekly_streak(
            db, learner_id, week_start, timezone_offset_minutes, goal_days
        ),
        recent_activity=recent_activity,
    )
