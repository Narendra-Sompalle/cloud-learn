"""HTTP middleware and API exception handlers."""

import re
import structlog
from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from slowapi.errors import RateLimitExceeded

from app.core.config import settings
from app.schemas import ErrorResponse

log = structlog.get_logger("cloudpath.api")


async def request_limit(request: Request, call_next):
    content_length = request.headers.get("content-length")
    is_zip_inspection = request.url.path == "/api/v1/content/certificates/inspect-zip"
    is_certificate_submission = (
        request.url.path.startswith("/api/v1/content/certificates/")
        and request.url.path.endswith("/onboard")
    )
    is_course_image_upload = (
        request.method == "POST"
        and request.url.path.startswith("/api/v1/content/paths/")
        and request.url.path.endswith("/assets")
    )
    limit = (
        settings.max_certificate_zip_bytes if is_zip_inspection
        else settings.max_certificate_onboarding_bytes if is_certificate_submission
        else settings.max_logo_bytes + 64 * 1024 if is_course_image_upload
        else settings.max_request_bytes
    )
    if content_length and int(content_length) > limit:
        return JSONResponse(
            status_code=413,
            content=ErrorResponse(
                error={
                    "code": "request_too_large",
                    "message": "Request exceeds configured size limit.",
                }
            ).model_dump(mode="json", exclude_none=True),
        )

    response = await call_next(request)
    log.info(
        "http_request",
        method=request.method,
        path=request.url.path,
        status_code=response.status_code,
    )
    return response


async def protect_cookie_writes(request: Request, call_next):
    """Reject cross-origin unsafe requests that could use the session cookie."""
    # Apple's cross-site form POST is protected by a single use, browser-bound OAuth state.
    if request.method == "POST" and request.url.path == "/api/v1/auth/oauth/apple/callback":
        return await call_next(request)
    if request.method not in {"GET", "HEAD", "OPTIONS", "TRACE"}:
        origin = request.headers.get("origin")
        allowed = {
            value.strip().rstrip("/")
            for value in settings.cors_allowed_origins.split(",")
            if value.strip()
        }
        local_origin = bool(origin and re.fullmatch(
            r"https?://(localhost|127\.0\.0\.1)(:\d+)?", origin
        ))
        has_cookie = any(name in request.cookies for name in (
            "cloudpath_session", "cloudpath_google_signup", "cloudpath_email_signup",
        ))
        if (origin and origin.rstrip("/") not in allowed and not local_origin) or (
            has_cookie and (not origin or (origin.rstrip("/") not in allowed and not local_origin))
        ):
            return JSONResponse(
                status_code=403,
                content=ErrorResponse(error={
                    "code": "origin_not_allowed",
                    "message": "This request origin is not allowed.",
                }).model_dump(mode="json", exclude_none=True),
            )
    return await call_next(request)


async def http_error(request: Request, exc: HTTPException):
    if isinstance(exc.detail, dict) and exc.detail.get("code") and exc.detail.get("message"):
        error = {
            "code": exc.detail["code"],
            "message": exc.detail["message"],
            "details": exc.detail.get("details") or {},
        }
    else:
        error = {"code": "request_error", "message": str(exc.detail), "details": {}}
    return JSONResponse(
        status_code=exc.status_code,
        headers=exc.headers,
        content=ErrorResponse(
            error=error
        ).model_dump(mode="json", exclude_none=True),
    )


async def validation_error(request: Request, exc: RequestValidationError):
    details = {
        ".".join(str(part) for part in error.get("loc", ())): error.get("msg", "Invalid value")
        for error in exc.errors()
    }
    return JSONResponse(
        status_code=422,
        content=ErrorResponse(
            error={
                "code": "validation_error",
                "message": "Request validation failed",
                "details": details,
            }
        ).model_dump(mode="json", exclude_none=True),
    )


async def unexpected_error(request: Request, exc: Exception):
    log.exception(
        "unhandled_request_error", path=request.url.path, error_type=type(exc).__name__
    )
    return JSONResponse(
        status_code=500,
        content=ErrorResponse(
            error={
                "code": "internal_error",
                "message": "An unexpected error occurred",
            }
        ).model_dump(mode="json", exclude_none=True),
    )


async def rate_limit_error(request: Request, exc: RateLimitExceeded):
    return JSONResponse(
        status_code=429,
        content=ErrorResponse(
            error={
                "code": "rate_limit_exceeded",
                "message": "Request rate limit exceeded.",
            }
        ).model_dump(mode="json", exclude_none=True),
    )


def register_api_middleware(app: FastAPI) -> None:
    app.middleware("http")(request_limit)
    app.middleware("http")(protect_cookie_writes)
    app.add_exception_handler(HTTPException, http_error)
    app.add_exception_handler(RequestValidationError, validation_error)
    app.add_exception_handler(Exception, unexpected_error)
    app.add_exception_handler(RateLimitExceeded, rate_limit_error)
