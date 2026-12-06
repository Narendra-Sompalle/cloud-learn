from typing import Annotated, Literal
import unicodedata
from fastapi import APIRouter, Depends, HTTPException, Path, Query, Response
from pydantic import Field, field_validator
from sqlalchemy.orm import Session
from app.api.dependencies import write_enabled
from app.api.routes.quiz_challenges import current_learner
from app.database.session import get_db
from app.schemas.common import RequestModel
from app.services import learner_follows as service


def no_store(response: Response):
    response.headers['Cache-Control'] = 'no-store'


router = APIRouter(prefix='/api/v1/learner-profiles', tags=['learner profiles'], dependencies=[Depends(no_store)])
ProfileKey = Annotated[str, Path(pattern=r'^[a-f0-9]{32}$')]


class FollowResponse(RequestModel):
    accept: bool


class DisplayNameUpdate(RequestModel):
    display_name: str = Field(min_length=1, max_length=80)

    @field_validator('display_name')
    @classmethod
    def valid_name(cls, value):
        if '@' in value:
            raise ValueError('Use a display name rather than an email address')
        if any(unicodedata.category(character) == 'Cc' for character in value):
            raise ValueError('Display names cannot contain control characters')
        name = ' '.join(value.split())
        if not name:
            raise ValueError('Enter a display name')
        return name


@router.get('/me')
def me(actor=Depends(current_learner), db: Session = Depends(get_db)):
    return service.profile(db, actor, actor)


@router.patch('/me', dependencies=[Depends(write_enabled)])
def update_me(payload: DisplayNameUpdate, actor=Depends(current_learner), db: Session = Depends(get_db)):
    return service.update_display_name(db, actor, payload.display_name)


@router.get('/requests')
def requests(limit: int = Query(20, ge=1, le=50), offset: int = Query(0, ge=0, le=10000),
             actor=Depends(current_learner), db: Session = Depends(get_db)):
    return service.requests(db, actor, limit, offset)


@router.get('/me/{kind}')
def connections(kind: Literal['followers', 'following'], limit: int = Query(20, ge=1, le=50),
                offset: int = Query(0, ge=0, le=10000), actor=Depends(current_learner), db: Session = Depends(get_db)):
    return service.connections(db, actor, kind, limit, offset)


@router.get('/{key}')
def profile(key: ProfileKey, actor=Depends(current_learner), db: Session = Depends(get_db)):
    return service.profile(db, actor, service.target(db, key))


@router.get('/{key}/avatar', responses={200: {'content': {'image/png': {}}}})
def avatar(key: ProfileKey, actor=Depends(current_learner), db: Session = Depends(get_db)):
    from app.services.profile_artwork import selected_picture
    return Response(selected_picture(db, actor, service.target(db, key)), media_type='image/png',
        headers={'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff'})


@router.get('/public/{key}/avatar', responses={200: {'content': {'image/png': {}}}})
def public_avatar(key: ProfileKey, db: Session = Depends(get_db)):
    from sqlalchemy import select
    from app import models as m
    from app.services.profile_artwork import selected_public_picture
    person = db.scalar(select(m.Learner).join(m.CloudpathUser).where(
        m.Learner.profile_key == key, m.Learner.is_demo.is_(False)))
    if person is None:
        raise HTTPException(404, 'Profile picture not available', headers={'Cache-Control': 'public, max-age=60'})
    return Response(selected_public_picture(db, person), media_type='image/png',
        headers={'Cache-Control': 'public, max-age=60', 'X-Content-Type-Options': 'nosniff'})


@router.get('/{key}/{kind}')
def profile_connections(key: ProfileKey, kind: Literal['followers', 'following'],
                        limit: int = Query(20, ge=1, le=50), offset: int = Query(0, ge=0, le=10000),
                        actor=Depends(current_learner), db: Session = Depends(get_db)):
    return service.connections(db, actor, kind, limit, offset, profile_key=key)


@router.post('/{key}/follow', dependencies=[Depends(write_enabled)])
def follow(key: ProfileKey, actor=Depends(current_learner), db: Session = Depends(get_db)):
    return service.request_follow(db, actor, key)


@router.delete('/{key}/follow', dependencies=[Depends(write_enabled)])
def unfollow(key: ProfileKey, actor=Depends(current_learner), db: Session = Depends(get_db)):
    return service.unfollow(db, actor, key)


@router.post('/{key}/respond', dependencies=[Depends(write_enabled)])
def respond(key: ProfileKey, payload: FollowResponse, actor=Depends(current_learner), db: Session = Depends(get_db)):
    return service.respond(db, actor, key, payload.accept)
