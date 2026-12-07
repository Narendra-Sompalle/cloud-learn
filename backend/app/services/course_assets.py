"""Persist and link course images."""

import uuid

from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app import models as m
from app.infrastructure.storage import get_storage, local_object_url


def asset_url(asset: m.CertificationAsset) -> str | None:
    if asset.storage_provider == "local":
        return local_object_url(asset.storage_key)
    return asset.public_url


def save_course_image(
    db: Session, path_id: str, asset_type: str, data: bytes, mime_type: str, alt_text: str,
) -> tuple[m.CertificationAsset, list[str]]:
    replaced_files: list[str] = []
    if asset_type == "cover":
        # Serialize replacements for this course so the last successful upload wins.
        db.execute(select(m.CertificationPath.id).where(m.CertificationPath.id == path_id).with_for_update())
        old_covers = db.scalars(select(m.CertificationAsset).where(
            m.CertificationAsset.certification_path_id == path_id,
            m.CertificationAsset.asset_type == "cover",
        )).all()
        for old_cover in old_covers:
            if old_cover.storage_provider == "local":
                replaced_files.append(old_cover.storage_key)
            db.delete(old_cover)
        db.execute(update(m.CertificationAsset).where(
            m.CertificationAsset.certification_path_id == path_id,
            m.CertificationAsset.is_primary.is_(True),
        ).values(is_primary=False))

    asset_id = uuid.uuid4()
    extension = {"image/png": ".png", "image/jpeg": ".jpg", "image/webp": ".webp"}[mime_type]
    asset = m.CertificationAsset(
        id=asset_id,
        certification_path_id=path_id,
        asset_type=asset_type,
        storage_provider="database",
        storage_key=f"certifications/{path_id}/{asset_id.hex}{extension}",
        public_url=f"/api/v1/course-assets/{asset_id}",
        content=data,
        mime_type=mime_type,
        alt_text=alt_text,
        is_primary=True,
    )
    db.add(asset)
    return asset, replaced_files


def remove_replaced_course_files(keys: list[str]) -> None:
    for key in keys:
        try:
            get_storage().delete(key)
        except OSError:
            # The replacement is committed. An old local copy can be cleaned up separately.
            pass
