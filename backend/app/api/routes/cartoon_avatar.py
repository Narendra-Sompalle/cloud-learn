"""Authenticated, metered Gemini avatar generation. API keys stay on the server."""
import asyncio
import base64
import binascii
import json
import re
from typing import Literal

import httpx
import structlog
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app import models as m
from app.api.dependencies import write_enabled
from app.core.config import settings
from app.database.session import get_db
from app.infrastructure.storage import validate_image
from app.schemas.appearance import CartoonTraits
from app.services.ai_usage import owned_learner, reserve_usage, settle_usage
from app.services.subscriptions import require_premium
from app.services.auth import get_current_user

router = APIRouter()
log = structlog.get_logger('cloudpath.cartoon')


class CartoonRequest(BaseModel):
    mode: Literal['runner', 'motorcycle'] = 'runner'
    traits: CartoonTraits
    reference_image: str | None = Field(default=None, max_length=1_500_000)


class ImageGenerationError(Exception):
    def __init__(self, status, code, message):
        super().__init__(message)
        self.status, self.code, self.message = status, code, message


def reference_part(value: str | None):
    if not value:
        return None
    try:
        header, encoded = value.split(',', 1)
        mime = header.removeprefix('data:').removesuffix(';base64')
        if header != f'data:{mime};base64' or mime not in {'image/png', 'image/jpeg', 'image/webp'}:
            raise ValueError('Unsupported image type')
        data = base64.b64decode(encoded, validate=True)
        if len(data) > 1_048_576 or not validate_image(data, mime):
            raise ValueError('Invalid image')
    except (ValueError, binascii.Error) as error:
        raise HTTPException(422, 'Choose a valid PNG, JPEG or WebP reference image.') from error
    return {'inlineData': {'mimeType': mime, 'data': encoded}}


def provider_summary(result):
    """Log only bounded status identifiers, never photos, prompts or response text."""
    def identifier(value):
        return value if isinstance(value, str) and re.fullmatch(r'[A-Za-z0-9_-]{1,128}', value) else None
    if not isinstance(result, dict):
        return {}
    feedback = result.get('promptFeedback')
    rows = result.get('candidates')
    return {
        'provider_request_id': identifier(result.get('responseId')),
        'provider_block_reason': identifier(feedback.get('blockReason')) if isinstance(feedback, dict) else None,
        'provider_finish_reasons': [identifier(row.get('finishReason')) for row in rows[:8] if isinstance(row, dict)] if isinstance(rows, list) else [],
    }


def generated_image(result, has_reference):
    if not isinstance(result, dict) or not isinstance(result.get('candidates', []), list):
        raise ImageGenerationError(502, 'AVATAR_INVALID_RESPONSE', 'Gemini returned an unreadable response. Please try again.')
    summary = provider_summary(result)
    reasons = set(summary['provider_finish_reasons'])
    blocked = summary['provider_block_reason'] not in (None, 'BLOCK_REASON_UNSPECIFIED')
    restricted = {'SAFETY', 'BLOCKLIST', 'PROHIBITED_CONTENT', 'SPII', 'RECITATION',
                  'IMAGE_SAFETY', 'IMAGE_PROHIBITED_CONTENT', 'IMAGE_RECITATION'}
    if blocked or reasons & restricted:
        raise ImageGenerationError(422, 'AVATAR_GENERATION_DECLINED',
            'Gemini declined this image request. Try a different photo, or choose Generate from appearance without sending a photo.'
            if has_reference else 'Gemini declined this image request. Change your appearance settings and try again.')
    # Never silently discard the photo or retry a declined request using another model.
    if not reasons & {'IMAGE_OTHER', 'NO_IMAGE'}:
        for candidate in result.get('candidates', []):
            for part in (candidate.get('content') or {}).get('parts', []):
                image = part.get('inlineData')
                if part.get('thought') or not image:
                    continue
                try:
                    mime, encoded = image['mimeType'], image['data']
                    decoded = base64.b64decode(encoded, validate=True)
                    if mime not in {'image/png', 'image/jpeg', 'image/webp'} or len(decoded) > 8_388_608 or not validate_image(decoded, mime):
                        raise ValueError('Unsupported generated image')
                except (KeyError, TypeError, ValueError, binascii.Error) as error:
                    raise ImageGenerationError(502, 'AVATAR_INVALID_IMAGE',
                        'Gemini returned an unreadable image. Please try again.') from error
                return f'data:{mime};base64,{encoded}'
    raise ImageGenerationError(422 if has_reference else 502, 'AVATAR_NO_IMAGE',
        'Gemini returned no cartoon for this photo. Try a different photo, or choose Generate from appearance without sending a photo.'
        if has_reference else 'Gemini returned no cartoon image. Please try again shortly.')


def generation_failure(error):
    if isinstance(error, ImageGenerationError):
        return error
    if isinstance(error, httpx.TimeoutException):
        return ImageGenerationError(504, 'AVATAR_PROVIDER_TIMEOUT', 'Gemini took too long to generate the cartoon. Please try again.')
    if isinstance(error, httpx.HTTPStatusError):
        status = error.response.status_code
        if status == 429:
            return ImageGenerationError(503, 'AVATAR_PROVIDER_BUSY', 'Gemini image generation is busy. Please try again shortly.')
        if status in (401, 403, 404):
            return ImageGenerationError(503, 'AVATAR_PROVIDER_UNAVAILABLE', 'The configured Gemini image service is unavailable. Please contact support.')
    return ImageGenerationError(502, 'AVATAR_GENERATION_FAILED', 'The cartoon could not be generated. Please try again shortly.')


@router.post('/api/v1/ai/cartoon-sprite', tags=['ai'])
async def cartoon_sprite(payload: CartoonRequest, db: Session = Depends(get_db), user: m.CloudpathUser = Depends(get_current_user)):
    write_enabled()
    learner = owned_learner(db, user)
    require_premium(db, learner.id)
    if not settings.ai_generation_enabled or not settings.google_api_key:
        raise HTTPException(503, 'Gemini image generation is not configured. Your photo-to-vector twin is available without AI.')
    reference = reference_part(payload.reference_image)
    prompt = (
        ('Transform the person in this reference photo into a friendly fully illustrated 2.5D cartoon explorer. '
         'Keep recognizable facial features. ' if reference else
         'Create a friendly fully illustrated 2.5D cartoon explorer. ')
        + 'Show one full-body character with a blue backpack and a study notebook, '
        'centered with generous margins on a plain white background. No text, logos or other characters. '
        + ('Riding a compact motorcycle. ' if payload.mode == 'motorcycle' else 'Use a relaxed walking pose. ')
        + 'Appearance settings: '
        + json.dumps(payload.traits.model_dump(exclude={'skinName', 'hairColorLabel'}))
    )
    parts = ([reference] if reference else []) + [{'text': prompt}]
    event = reserve_usage(db, learner, 'cartoon_sprite', 6144, required_tokens=4096)
    result = {}
    stage = 'provider_request'
    try:
        async with httpx.AsyncClient(timeout=settings.ai_timeout_seconds) as client:
            response = await client.post(
                f'https://generativelanguage.googleapis.com/v1beta/models/{settings.gemini_avatar_model_id}:generateContent',
                headers={'x-goog-api-key': settings.google_api_key},
                json={'contents': [{'role': 'user', 'parts': parts}],
                      'generationConfig': {'responseModalities': ['IMAGE'], 'imageConfig': {'aspectRatio': '1:1'}}},
            )
        response.raise_for_status()
        result = response.json()
        stage = 'image_response'
        image = generated_image(result, reference is not None)
        usage = result.get('usageMetadata', {})
        stage = 'usage_settlement'
        event.provider_request_id = provider_summary(result)['provider_request_id']
        settle_usage(db, event, usage.get('promptTokenCount') or 512,
                     usage.get('candidatesTokenCount') or 1290, settings.gemini_avatar_model_id, True)
        return {'image': image}
    except (Exception, asyncio.CancelledError) as error:
        summary = provider_summary(result) if isinstance(result, dict) else {}
        log.warning('cartoon_generation_failed', model=settings.gemini_avatar_model_id,
                    stage=stage, error_type=type(error).__name__, reference_present=reference is not None, **summary)
        try:
            db.rollback()
            settle_usage(db, event, 0, 0, settings.gemini_avatar_model_id, False)
        except Exception as refund_error:
            db.rollback()
            log.error('cartoon_refund_failed', request_id=event.request_id, error_type=type(refund_error).__name__)
            if isinstance(error, asyncio.CancelledError):
                raise error
            raise HTTPException(503, {'code': 'AVATAR_REFUND_PENDING',
                'message': 'Generation failed and your token reservation could not be released yet. Please contact support before retrying.'}) from refund_error
        if isinstance(error, asyncio.CancelledError):
            raise
        failure = generation_failure(error)
        raise HTTPException(failure.status, {'code': failure.code,
            'message': failure.message + ' Your AI tokens were returned; your saved explorer is unchanged.'}) from error
