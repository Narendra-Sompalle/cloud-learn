import re
from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import and_, false, func, or_, select, exists
from sqlalchemy.orm import Session
from typing import Literal
from app import models as m
from app.database.session import get_db
from app.api.routes.quiz_challenges import current_learner
from app.api.dependencies import page, topic_detail
from app.infrastructure.storage import local_object_url
from app.services.roadmap_links import roadmap_step_credential_id
from app.schemas.responses import (
    CredentialDirectoryResponse,
    CredentialPathwayResponse,
    JourneyResponse,
    PathDetailResponse,
    PathSummaryResponse,
    ProviderResponse,
    TopicResponse,
)

router = APIRouter()


def _asset_url(asset: m.CertificationAsset) -> str | None:
    if asset.storage_provider == "local":
        return local_object_url(asset.storage_key)
    return asset.public_url


def _expired_credential_condition(as_of):
    return or_(
        m.Credential.status == "retired",
        and_(
            m.Credential.status == "retiring",
            m.Credential.status_effective_at.is_not(None),
            m.Credential.status_effective_at <= as_of,
        ),
    )


def _normalised_catalog_text(value: str | None) -> str:
    return re.sub(r"[^A-Z0-9]", "", (value or "").upper())


def _expired_catalog_items(db: Session, provider_id: str, as_of):
    return db.execute(
        select(m.Credential.code, m.Credential.name)
        .join(m.CredentialCategory, m.CredentialCategory.id == m.Credential.category_id)
        .where(
            m.CredentialCategory.provider_id == provider_id,
            _expired_credential_condition(as_of),
        )
    ).all()


def _matches_expired_credential(value: str, name: str, expired_items) -> bool:
    normalized_value = _normalised_catalog_text(value)
    normalized_name = _normalised_catalog_text(name)
    return any(
        (code and _normalised_catalog_text(code) in normalized_value)
        or (
            bool(_normalised_catalog_text(expired_name))
            and (
                _normalised_catalog_text(expired_name) in normalized_name
                or _normalised_catalog_text(expired_name) in normalized_value
            )
        )
        for code, expired_name in expired_items
    )

@router.get("/api/v1/providers", tags=["catalog"], response_model=list[ProviderResponse])
def providers(db: Session = Depends(get_db)):
    return db.scalars(select(m.Provider).order_by(m.Provider.name)).all()


@router.get("/api/v1/catalog", tags=["catalog"])
def learning_catalog(actor=Depends(current_learner), db: Session = Depends(get_db)):
    """Return the learner catalog in one request for the browse screen."""
    provider_rows = db.scalars(select(m.Provider).order_by(m.Provider.name)).all()
    paths = db.scalars(
        select(m.CertificationPath)
        .where(
            m.CertificationPath.is_published.is_(True),
            exists(select(1).where(m.PathCredential.path_id == m.CertificationPath.id)),
        )
        .order_by(m.CertificationPath.position, m.CertificationPath.name)
    ).all()
    result = []
    for path in paths:
        detail = path_detail(path.id, db)
        assets = db.scalars(
            select(m.CertificationAsset)
            .where(m.CertificationAsset.certification_path_id == path.id)
            .order_by(
                m.CertificationAsset.is_primary.desc(),
                m.CertificationAsset.created_at,
                m.CertificationAsset.id,
            )
        ).all()
        detail["provider_name"] = path.provider.name
        detail["assets"] = [
            {
                "id": str(asset.id),
                "asset_type": asset.asset_type,
                "public_url": _asset_url(asset),
                "alt_text": asset.alt_text,
                "is_primary": asset.is_primary,
                "mime_type": asset.mime_type,
            }
            for asset in assets
        ]
        result.append(detail)
    return {
        "providers": [{"id": item.id, "name": item.name} for item in provider_rows],
        "paths": result,
    }


@router.get("/api/v1/public/catalog", tags=["catalog"])
def public_learning_catalog(db: Session = Depends(get_db)):
    """Course discovery metadata only; lessons and learning content require sign in."""
    paths = db.execute(select(m.CertificationPath, m.Provider.name,
        select(func.count()).select_from(m.PathTopic).where(
            m.PathTopic.path_id == m.CertificationPath.id).scalar_subquery().label('topic_count'))
        .join(m.Provider, m.Provider.id == m.CertificationPath.provider_id)
        .where(m.CertificationPath.is_published.is_(True), exists(select(1).where(
            m.PathCredential.path_id == m.CertificationPath.id)))
        .order_by(m.CertificationPath.position, m.CertificationPath.name)).all()
    assets = db.scalars(select(m.CertificationAsset)
        .where(m.CertificationAsset.certification_path_id.in_([path.id for path, _, _ in paths]),
               m.CertificationAsset.asset_type.in_(['cover', 'logo']))
        .order_by(m.CertificationAsset.is_primary.desc(), m.CertificationAsset.created_at)).all() if paths else []
    credentials_by_path: dict[str, list[dict[str, str | None]]] = {}
    if paths:
        credential_rows = db.execute(
            select(m.PathCredential.path_id, m.Credential.id, m.Credential.name, m.Credential.code)
            .join(m.Credential, m.Credential.id == m.PathCredential.credential_id)
            .where(m.PathCredential.path_id.in_([path.id for path, _, _ in paths]))
            .order_by(m.PathCredential.path_id, m.PathCredential.position)
        ).all()
        for path_id, credential_id, name, code in credential_rows:
            credentials_by_path.setdefault(path_id, []).append(
                {"id": str(credential_id), "name": name, "code": code}
            )
    cover_by_path = {}
    for asset in assets:
        current = cover_by_path.get(asset.certification_path_id)
        if current is None or (asset.asset_type == 'cover' and current.asset_type != 'cover'):
            cover_by_path[asset.certification_path_id] = asset
    return {'items': [{'id': path.id, 'provider': provider, 'name': path.name,
        'level': path.level, 'hours': path.estimated_hours, 'description': path.description,
        'topic_count': count,
        'image_url': _asset_url(cover_by_path[path.id]) if path.id in cover_by_path else None,
        'image_alt': cover_by_path[path.id].alt_text if path.id in cover_by_path else path.name,
        'credentials': credentials_by_path.get(path.id, [])}
        for path, provider, count in paths]}


@router.get("/api/v1/certification-journeys", tags=["catalog"], response_model=list[JourneyResponse])
def certification_journeys(
    provider_id: str | None = None,
    provider: str | None = None,
    area: str | None = None,
    role: str | None = None,
    search: str | None = None,
    limit: int = Query(50, ge=1, le=100),
    offset: int = Query(0, ge=0),
    db: Session = Depends(get_db),
):
    q = select(m.CertificationJourney)
    if provider_id:
        q = q.where(m.CertificationJourney.provider_id == provider_id)
    elif provider:
        # The frontend sends its selected display name as `provider`; keep the
        # stable-ID query parameter available for API consumers as well.
        q = q.join(m.Provider).where(m.Provider.name.ilike(provider))
    if area:
        q = q.where(m.CertificationJourney.area.ilike(f"%{area}%"))
    if role:
        q = q.where(m.CertificationJourney.role.ilike(f"%{role}%"))
    if search:
        q = q.where(
            m.CertificationJourney.title.ilike(f"%{search}%")
            | m.CertificationJourney.summary.ilike(f"%{search}%")
        )
    as_of = datetime.now(timezone.utc).date()
    rows = db.scalars(
        page(q.order_by(m.CertificationJourney.title), limit, offset)
    ).all()
    result = []
    for journey in rows:
        expired_items = _expired_catalog_items(db, journey.provider_id, as_of)
        steps = db.scalars(
            select(m.CertificationJourneyStep)
            .where(m.CertificationJourneyStep.journey_id == journey.id)
            .order_by(m.CertificationJourneyStep.position)
        ).all()
        active_steps = [
            step for step in steps
            if not _matches_expired_credential(step.exam, step.name, expired_items)
        ]
        if not active_steps:
            continue
        result.append({
            "id": journey.id,
            "provider_id": journey.provider_id,
            "area": journey.area,
            "role": journey.role,
            "title": journey.title,
            "summary": journey.summary,
            "steps": [
                {
                    "id": step.id,
                    "credential_id": roadmap_step_credential_id(db, step.id),
                    "name": step.name,
                    "exam": step.exam,
                    "exam_code": step.exam if re.fullmatch(r"[A-Z]{2,}-[A-Z0-9-]+", step.exam) else None,
                    "note": step.note,
                    "url": step.url,
                    "optional": step.is_optional,
                    "required": step.is_required,
                }
                for step in active_steps
            ],
        })
    return result


@router.get("/api/v1/credential-directory", tags=["catalog"], response_model=CredentialDirectoryResponse)
def credential_directory(
    provider_id: str | None = None,
    area: str | None = None,
    level: str | None = None,
    search: str | None = None,
    status: Literal["check_availability", "current", "retiring", "retired"] | None = None,
    limit: int = Query(100, ge=1, le=200),
    offset: int = Query(0, ge=0),
    db: Session = Depends(get_db),
):
    provider_id = provider_id.strip() if provider_id and provider_id.strip() else None
    category_query = select(m.CredentialCategory)
    if provider_id:
        category_query = category_query.where(
            m.CredentialCategory.provider_id == provider_id
        )
    if area:
        category_query = category_query.where(m.CredentialCategory.area == area)
    if level:
        category_query = category_query.where(m.CredentialCategory.level == level)
    categories = db.scalars(
        category_query.order_by(
            m.CredentialCategory.position, m.CredentialCategory.level
        )
    ).all()
    q = select(m.Credential).where(
        m.Credential.category_id.in_([c.id for c in categories])
    )
    if search:
        q = q.where(
            m.Credential.name.ilike(f"%{search}%")
            | m.Credential.code.ilike(f"%{search}%")
            | m.Credential.note.ilike(f"%{search}%")
        )
    as_of = datetime.now(timezone.utc).date()
    q = q.where(~_expired_credential_condition(as_of))
    if status == "retired":
        # Expired credentials are retained for admin history but never shown
        # through the public directory.
        q = q.where(false())
    elif status == "retiring":
        q = q.where(
            m.Credential.status == "retiring",
            (m.Credential.status_effective_at.is_(None))
            | (m.Credential.status_effective_at > as_of),
        )
    elif status:
        q = q.where(m.Credential.status == status)
    total = db.scalar(select(func.count()).select_from(q.subquery())) or 0
    items = db.scalars(
        page(q.order_by(m.Credential.category_id, m.Credential.position), limit, offset)
    ).all()
    category_by_id = {c.id: c for c in categories}
    groups = {}
    for item in items:
        cat = category_by_id[item.category_id]
        key = (cat.provider_id, cat.area, cat.level)
        group = groups.setdefault(
            key,
            {
                "provider_id": cat.provider_id,
                "area": cat.area,
                "level": cat.level,
                "position": cat.position,
                "items": [],
            },
        )
        group["items"].append(
            {
                "id": item.id,
                "provider_id": cat.provider_id,
                "code": item.code,
                "name": item.name,
                "url": item.url,
                "note": item.note,
                "kind": item.kind,
                "status": (
                    "retired"
                    if item.status == "retiring"
                    and item.status_effective_at is not None
                    and item.status_effective_at <= as_of
                    else item.status
                ),
                "status_note": item.status_note,
                "status_effective_at": item.status_effective_at,
                "prerequisite_credential_ids": db.scalars(select(m.CredentialPrerequisite.prerequisite_credential_id).where(
                    m.CredentialPrerequisite.credential_id == item.id
                )).all(),
            }
        )
    return {
        "items": sorted(groups.values(), key=lambda x: (x["position"], x["provider_id"], x["level"])),
        "pagination": {"limit": limit, "offset": offset, "total": total},
    }


@router.get("/api/v1/credential-pathways", tags=["catalog"], response_model=list[CredentialPathwayResponse])
def credential_pathways(provider_id: str, db: Session = Depends(get_db)):
    as_of = datetime.now(timezone.utc).date()
    expired_items = _expired_catalog_items(db, provider_id, as_of)
    rows = db.scalars(
        select(m.CredentialPathway)
        .where(m.CredentialPathway.provider_id == provider_id)
        .order_by(m.CredentialPathway.position)
    ).all()
    result = []
    for pathway in rows:
        steps = db.scalars(
            select(m.CredentialPathwayStep)
            .where(m.CredentialPathwayStep.pathway_id == pathway.id)
            .order_by(m.CredentialPathwayStep.position)
        ).all()
        active_steps = [
            step.label for step in steps
            if not _matches_expired_credential(step.label, step.label, expired_items)
        ]
        if active_steps:
            result.append({"title": pathway.title, "steps": active_steps})
    return result


@router.get("/api/v1/paths", tags=["catalog"], response_model=list[PathSummaryResponse])
def paths(
    provider_id: str | None = None,
    level: str | None = None,
    search: str | None = None,
    limit: int = Query(50, ge=1, le=100),
    offset: int = Query(0, ge=0),
    db: Session = Depends(get_db),
):
    q = select(m.CertificationPath).where(
        m.CertificationPath.is_published.is_(True),
        exists(select(1).where(m.PathCredential.path_id == m.CertificationPath.id)),
    )
    if provider_id:
        q = q.where(m.CertificationPath.provider_id == provider_id)
    if level:
        q = q.where(m.CertificationPath.level == level)
    if search:
        linked_credential_match = exists(
            select(1)
            .select_from(m.PathCredential)
            .join(m.Credential, m.Credential.id == m.PathCredential.credential_id)
            .where(
                m.PathCredential.path_id == m.CertificationPath.id,
                (m.Credential.code.ilike(f"%{search}%"))
                | m.Credential.name.ilike(f"%{search}%"),
            )
        )
        q = q.where(
            m.CertificationPath.name.ilike(f"%{search}%")
            | m.CertificationPath.description.ilike(f"%{search}%")
            | linked_credential_match
        )
    rows = db.scalars(
        page(q.order_by(m.CertificationPath.position, m.CertificationPath.name), limit, offset)
    ).all()
    return [
        {
            "id": x.id,
            "provider_id": x.provider_id,
            "slug": x.slug,
            "name": x.name,
            "level": x.level,
            "description": x.description,
            "estimated_hours": x.estimated_hours,
            "position": x.position,
            "is_published": x.is_published,
            "topics_count": db.scalar(
                select(func.count())
                .select_from(m.PathTopic)
                .where(m.PathTopic.path_id == x.id)
            ),
            "credentials": _path_credentials(db, x.id),
        }
        for x in rows
    ]


@router.get("/api/v1/paths/{path_id}", tags=["catalog"], response_model=PathDetailResponse, dependencies=[Depends(current_learner)])
def path_detail(path_id: str, db: Session = Depends(get_db)):
    path = db.get(m.CertificationPath, path_id)
    has_linked_credential = db.scalar(
        select(m.PathCredential.path_id).where(m.PathCredential.path_id == path_id).limit(1)
    ) if path else None
    if not path or not path.is_published or has_linked_credential is None:
        raise HTTPException(404, "Path not found")
    rows = db.execute(
        select(m.PathTopic, m.Topic)
        .join(m.Topic, m.Topic.id == m.PathTopic.topic_id)
        .where(m.PathTopic.path_id == path_id)
        .order_by(m.PathTopic.position)
    ).all()
    return {
        "id": path.id,
        "provider_id": path.provider_id,
        "slug": path.slug,
        "name": path.name,
        "level": path.level,
        "description": path.description,
        "estimated_hours": path.estimated_hours,
        "position": path.position,
        "is_published": path.is_published,
        "credentials": _path_credentials(db, path_id),
        "topics": [
            {
                **topic_detail(db, t),
                "position": pt.position,
                "is_required": pt.is_required,
            }
            for pt, t in rows
        ],
    }


def _path_credentials(db: Session, path_id: str) -> list[dict]:
    rows = db.execute(
        select(m.Credential, m.CredentialCategory.provider_id, m.Provider.name)
        .join(m.PathCredential, m.PathCredential.credential_id == m.Credential.id)
        .join(m.CredentialCategory, m.CredentialCategory.id == m.Credential.category_id)
        .join(m.Provider, m.Provider.id == m.CredentialCategory.provider_id)
        .where(m.PathCredential.path_id == path_id)
        .order_by(m.PathCredential.position, m.Credential.name)
    ).all()
    return [
        {
            "id": credential.id,
            "provider_id": provider_id,
            "provider_name": provider_name,
            "exam_code": credential.code,
            "name": credential.name,
            "official_url": credential.url,
            "status": credential.status,
        }
        for credential, provider_id, provider_name in rows
    ]


@router.get("/api/v1/topics/{topic_id}", tags=["catalog"], response_model=TopicResponse, dependencies=[Depends(current_learner)])
def get_topic(topic_id: str, db: Session = Depends(get_db)):
    topic = db.get(m.Topic, topic_id)
    if not topic:
        raise HTTPException(404, "Topic not found")
    return topic_detail(db, topic)
