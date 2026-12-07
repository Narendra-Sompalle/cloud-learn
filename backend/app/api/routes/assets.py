import uuid
import re
from fastapi import APIRouter, Depends, File, Header, HTTPException, Query, Response, UploadFile
from sqlalchemy import select
from sqlalchemy.orm import Session
from app import models as m
from app.core.config import settings
from app.database.session import get_db
from app.api.dependencies import write_enabled
from app.infrastructure.storage import get_storage, validate_image
from app.schemas.responses import AssetResponse, AssetUpdatedResponse, AssetUploadedResponse
from app.services.auth import require_admin
from app.services.course_assets import asset_url, remove_replaced_course_files, save_course_image

router = APIRouter()


@router.api_route("/api/v1/course-assets/{asset_id}", methods=["GET", "HEAD"], include_in_schema=False)
def course_image(asset_id: uuid.UUID, db: Session = Depends(get_db)):
    image = db.execute(select(m.CertificationAsset.content, m.CertificationAsset.mime_type).where(
        m.CertificationAsset.id == asset_id,
        m.CertificationAsset.storage_provider == "database",
    )).one_or_none()
    if image is None or image.content is None:
        raise HTTPException(404, "Course image not found")
    return Response(image.content, media_type=image.mime_type, headers={
        "Cache-Control": "public, max-age=3600",
        "X-Content-Type-Options": "nosniff",
    })


@router.get("/api/v1/topic-media/{media_id}", tags=["catalog"], include_in_schema=False)
def topic_video(media_id: uuid.UUID, range_header: str | None = Header(default=None, alias="Range"), db: Session = Depends(get_db)):
    """Serve a published lesson video persisted with its topic."""
    media = db.get(m.TopicMedia, media_id)
    if media is None:
        raise HTTPException(404, "Lesson media not found")
    topic = db.get(m.Topic, media.topic_id)
    if topic is None or topic.content_status != "published":
        raise HTTPException(404, "Lesson media not found")
    data = media.content
    headers = {
        "Accept-Ranges": "bytes",
        "Cache-Control": "public, max-age=3600",
        "X-Content-Type-Options": "nosniff",
    }
    if range_header:
        match = re.fullmatch(r"bytes=(\d*)-(\d*)", range_header.strip())
        if not match or not any(match.groups()):
            return Response(status_code=416, headers={**headers, "Content-Range": f"bytes */{len(data)}"})
        start = int(match.group(1)) if match.group(1) else 0
        end = int(match.group(2)) if match.group(2) else len(data) - 1
        if start >= len(data) or end < start:
            return Response(status_code=416, headers={**headers, "Content-Range": f"bytes */{len(data)}"})
        end = min(end, len(data) - 1)
        body = data[start:end + 1]
        headers.update({"Content-Range": f"bytes {start}-{end}/{len(data)}", "Content-Length": str(len(body))})
        return Response(body, status_code=206, media_type=media.mime_type, headers=headers)
    headers["Content-Length"] = str(len(data))
    return Response(data, media_type=media.mime_type, headers=headers)

@router.get("/api/v1/paths/{path_id}/assets", tags=["assets"], response_model=list[AssetResponse])
def assets(path_id: str, db: Session = Depends(get_db)):
    records = db.scalars(
        select(m.CertificationAsset).where(
            m.CertificationAsset.certification_path_id == path_id
        ).order_by(
            m.CertificationAsset.is_primary.desc(),
            m.CertificationAsset.created_at,
            m.CertificationAsset.id,
        )
    ).all()
    return [AssetResponse.model_validate(asset).model_copy(update={"public_url": asset_url(asset)})
            for asset in records]


@router.patch("/api/v1/content/assets/{asset_id}", tags=["assets"], response_model=AssetUpdatedResponse)
def update_asset(
    asset_id: uuid.UUID,
    alt_text: str | None = None,
    is_primary: bool | None = None,
    _admin: m.CloudpathUser = Depends(require_admin),
    db: Session = Depends(get_db),
):
    write_enabled()
    x = db.get(m.CertificationAsset, asset_id)
    if not x:
        raise HTTPException(404, "Asset not found")
    if alt_text is not None:
        x.alt_text = alt_text
    if is_primary is not None:
        if is_primary:
            db.query(m.CertificationAsset).filter(
                m.CertificationAsset.certification_path_id == x.certification_path_id
            ).update({"is_primary": False})
        x.is_primary = is_primary
    db.commit()
    return {"id": str(x.id), "alt_text": x.alt_text, "is_primary": x.is_primary}


@router.delete("/api/v1/content/assets/{asset_id}", tags=["assets"], status_code=204, response_model=None)
def delete_asset(asset_id: uuid.UUID, db: Session = Depends(get_db), _admin: m.CloudpathUser = Depends(require_admin)):
    write_enabled()
    x = db.get(m.CertificationAsset, asset_id)
    if not x:
        raise HTTPException(404, "Asset not found")
    if x.storage_provider == "local":
        try:
            get_storage().delete(x.storage_key)
        except Exception as exc:
            raise HTTPException(502, "Object storage deletion failed") from exc
    db.delete(x)
    db.commit()


@router.post("/api/v1/content/paths/{path_id}/assets", tags=["assets"], status_code=201, response_model=AssetUploadedResponse)
async def upload_asset(
    path_id: str,
    asset_type: str = Query("logo", pattern="^(cover|logo|badge|other)$"),
    alt_text: str = Query("Certification logo"),
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    _admin: m.CloudpathUser = Depends(require_admin),
):
    write_enabled()
    if not db.get(m.CertificationPath, path_id):
        raise HTTPException(404, "Path not found")
    if file.content_type not in {"image/png", "image/jpeg", "image/webp"}:
        raise HTTPException(415, "Unsupported image type")
    data = await file.read(settings.max_logo_bytes + 1)
    if len(data) > settings.max_logo_bytes:
        raise HTTPException(413, "Image exceeds configured size")
    if not validate_image(data, file.content_type):
        raise HTTPException(415, "File content does not match the declared image type")
    x, replaced_files = save_course_image(db, path_id, asset_type, data, file.content_type, alt_text)
    db.commit()
    remove_replaced_course_files(replaced_files)
    return {
        "id": str(x.id),
        "storage_key": x.storage_key,
        "public_url": x.public_url,
        "mime_type": x.mime_type,
    }
