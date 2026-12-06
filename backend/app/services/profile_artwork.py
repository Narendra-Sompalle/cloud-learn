"""The selected saved profile picture, without private appearance settings."""
import base64
import binascii

from fastapi import HTTPException

from app import models as m
from app.schemas.appearance import png_size
from app.services.quiz_challenges import blocked


def selected_picture(db, actor, person):
    unavailable = HTTPException(404, 'Profile picture not available', headers={'Cache-Control': 'private, no-store'})
    if person.is_demo or (actor.id != person.id and blocked(db, actor.id, person.id)):
        raise unavailable
    return selected_public_picture(db, person, unavailable)


def selected_public_picture(db, person, unavailable=None):
    unavailable = unavailable or HTTPException(404, 'Profile picture not available', headers={'Cache-Control': 'public, max-age=60'})
    if person.is_demo:
        raise unavailable
    row = db.get(m.LearnerAppearance, person.id)
    saved = row.appearance if row and isinstance(row.appearance, dict) else {}
    # Respect the learner's selected artwork; never reveal the original portrait
    # when they selected an AI sprite instead.
    value = (saved.get('ai_sprite') or {}).get('image') if saved.get('use_ai') else saved.get('portrait_image')
    if not isinstance(value, str):
        raise unavailable
    try:
        png_size(value)
        return base64.b64decode(value.split(',', 1)[1], validate=True)
    except (ValueError, binascii.Error) as error:
        raise unavailable from error
