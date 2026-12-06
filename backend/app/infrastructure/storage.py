"""Local filesystem storage for development."""

from pathlib import Path
from typing import Protocol

from app.core.config import settings


class ObjectStorage(Protocol):
    provider: str

    def put(self, key: str, body: bytes, content_type: str) -> str: ...

    def delete(self, key: str) -> None: ...


def local_object_url(key: str) -> str:
    return f"{settings.storage_public_base_url.rstrip('/')}/{key}"


class LocalStorage:
    provider = "local"

    def put(self, key: str, body: bytes, content_type: str) -> str:
        del content_type  # The API validates MIME type before calling storage.
        target = Path(settings.storage_local_dir) / key
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(body)
        return local_object_url(key)

    def delete(self, key: str) -> None:
        target = Path(settings.storage_local_dir) / key
        target.unlink(missing_ok=True)


def get_storage() -> ObjectStorage:
    if settings.storage_provider != "local":
        raise ValueError("Only local filesystem storage is configured")
    return LocalStorage()


def validate_image(data: bytes, declared_type: str) -> bool:
    signatures = {
        "image/png": data.startswith(b"\x89PNG\r\n\x1a\n"),
        "image/jpeg": data.startswith(b"\xff\xd8\xff"),
        "image/webp": len(data) >= 12
        and data[:4] == b"RIFF"
        and data[8:12] == b"WEBP",
    }
    return signatures.get(declared_type, False)


def validate_video(data: bytes, declared_type: str) -> bool:
    signatures = {
        "video/mp4": len(data) >= 12 and data[4:8] == b"ftyp",
        "video/webm": len(data) >= 4 and data[:4] == b"\x1aE\xdf\xa3",
        "video/ogg": data.startswith(b"OggS"),
    }
    return signatures.get(declared_type, False)
