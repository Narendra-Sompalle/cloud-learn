"""Active Users matchmaking and real-time duel endpoints."""
from uuid import UUID
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import select
from sqlalchemy.orm import Session
from app import models as m
from app.api.dependencies import write_enabled
from app.database.session import get_db
from app.schemas.quiz_challenges import ChallengeCreate, ChallengeDecision, ChallengeAnswer
from app.services import quiz_challenges as duel_service
from app.services.auth import get_current_user

router = APIRouter(prefix='/api/v1/active-duels', tags=['active-duels'])


def active_learner(db: Session = Depends(get_db), user: m.CloudpathUser = Depends(get_current_user)):
    learner = db.scalar(select(m.Learner).where(m.Learner.user_id == user.id))
    if learner is None:
        raise HTTPException(403, 'A learner account is required')
    return learner


@router.post('/presence')
def presence(course_id: str | None = Query(None, min_length=1, max_length=100), actor: m.Learner = Depends(active_learner), db: Session = Depends(get_db)):
    write_enabled()
    return duel_service.heartbeat(db, actor, course_id)


@router.get('/recommendations')
def recommendations(course_id: str | None = Query(None, min_length=1, max_length=100),
                    name: str = Query('', max_length=80), limit: int = Query(24, ge=1, le=48),
                    actor: m.Learner = Depends(active_learner), db: Session = Depends(get_db)):
    return duel_service.recommendations(db, actor, course_id, active_only=True, name=name, limit=limit)


@router.get('/users')
def users(course_id: str = Query(min_length=1, max_length=100), actor: m.Learner = Depends(active_learner), db: Session = Depends(get_db)):
    return duel_service.active_users(db, actor, course_id)


@router.get('/courses')
def courses(actor: m.Learner = Depends(active_learner), db: Session = Depends(get_db)):
    return duel_service.courses(db, actor)


@router.post('', status_code=201)
def create(payload: ChallengeCreate, actor: m.Learner = Depends(active_learner), db: Session = Depends(get_db)):
    write_enabled()
    return duel_service.create(db, actor, payload, active_duel=True)


@router.get('/{challenge_id}')
def detail(challenge_id: UUID, actor: m.Learner = Depends(active_learner), db: Session = Depends(get_db)):
    row = duel_service.owned_challenge(db, challenge_id, actor.id, active_duel=True)
    return duel_service.finish(db, row, actor.id)


@router.post('/{challenge_id}/decision')
def decide(challenge_id: UUID, payload: ChallengeDecision, actor: m.Learner = Depends(active_learner), db: Session = Depends(get_db)):
    write_enabled()
    return duel_service.decide(db, actor, challenge_id, payload.decision, active_duel=True)


@router.post('/{challenge_id}/answer')
def answer(challenge_id: UUID, payload: ChallengeAnswer, actor: m.Learner = Depends(active_learner), db: Session = Depends(get_db)):
    write_enabled()
    return duel_service.answer_live(db, actor, challenge_id, payload)
