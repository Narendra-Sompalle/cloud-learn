"""Authenticated private challenge endpoints; all read results are owner-filtered."""
from typing import Annotated, Literal
from uuid import UUID
from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import StreamingResponse
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session
from app import models as m
from app.api.dependencies import write_enabled
from app.database.session import get_db
from app.schemas.quiz_challenges import ChallengeCreate, ChallengeDecision, ChallengeSubmission, ChallengeReport
from app.services import quiz_challenges as service
from app.services.auth import get_current_user, get_current_auth_session
from app.services.challenge_ai import explain_question
from app.services import challenge_notifications as notification_service

router = APIRouter(prefix='/api/v1/quiz-challenges', tags=['quiz-challenges'])


def current_learner(db: Session = Depends(get_db), user: m.CloudpathUser = Depends(get_current_user)):
    learner = db.scalar(select(m.Learner).where(m.Learner.user_id == user.id))
    if learner is None:
        raise HTTPException(403, 'A learner account is required')
    return learner


@router.get('/recommendations')
def recommendations(course_id: str | None = Query(None, min_length=1, max_length=100),
                    name: str = Query('', max_length=80), limit: int = Query(100, ge=1, le=500),
                    actor: m.Learner = Depends(current_learner), db: Session = Depends(get_db)):
    return service.recommendations(db, actor, course_id, name=name, limit=limit)


@router.get('/search')
def search(course_id: str = Query(min_length=1, max_length=100), name: str = Query(min_length=2, max_length=80), actor: m.Learner = Depends(current_learner), db: Session = Depends(get_db)):
    return service.search(db, actor, course_id, name)


@router.get('/courses')
def courses(actor: m.Learner = Depends(current_learner), db: Session = Depends(get_db)):
    return service.courses(db, actor)


@router.get('/quizzes')
def quizzes(course_id: str = Query(min_length=1, max_length=100), actor: m.Learner = Depends(current_learner), db: Session = Depends(get_db)):
    return service.eligible_quizzes(db, actor, course_id)


@router.get('/practice-bank')
def practice_bank(course_id: str = Query(min_length=1, max_length=100), actor: m.Learner = Depends(current_learner), db: Session = Depends(get_db)):
    return service.practice_bank(db, actor, course_id)


@router.get('/blocks')
def blocks(actor: m.Learner = Depends(current_learner), db: Session = Depends(get_db)):
    rows = db.scalars(select(m.QuizChallengeBlock).where(m.QuizChallengeBlock.blocker_id == actor.id)).all()
    results = []
    for row in rows:
        pair_key = ':'.join(sorted([str(actor.id), str(row.blocked_id)]))
        prior = db.scalar(select(m.QuizChallenge).where(m.QuizChallenge.pair_key == pair_key,
            service.visible_to(actor.id), m.QuizChallenge.is_active_duel.is_(False)).order_by(m.QuizChallenge.created_at.desc()).limit(1))
        if prior:
            enrollment = db.get(m.LearnerPath, (row.blocked_id, prior.course_id)) if prior.course_id else None
            label = prior.snapshot.get('recipient_label' if prior.challenger_id == actor.id else 'challenger_label') or (enrollment.challenge_label if enrollment else None)
            results.append({'challenge_id': str(prior.id), 'display_name': service.public_name(db.get(m.Learner, row.blocked_id)), 'match_label': label, 'course_name': prior.course_name})
    return results


@router.get('/notifications')
def notifications(actor: m.Learner = Depends(current_learner), db: Session = Depends(get_db),
                  unread_only: bool = False, limit: Annotated[int, Query(ge=1, le=100)] = 50,
                  offset: Annotated[int, Query(ge=0)] = 0):
    return notification_service.inbox(db, actor.id, unread_only=unread_only, limit=limit, offset=offset)


@router.get('/notifications/stream', response_class=StreamingResponse)
def notification_stream(actor: m.Learner = Depends(current_learner), db: Session = Depends(get_db), auth: m.AuthSession = Depends(get_current_auth_session)):
    return StreamingResponse(notification_service.live_events(db, actor, auth), media_type='text/event-stream',
        headers={'Cache-Control': 'no-cache, no-store', 'X-Accel-Buffering': 'no'})


@router.post('/notifications/read-all')
def read_all_notifications(actor: m.Learner = Depends(current_learner), db: Session = Depends(get_db)):
    write_enabled()
    return notification_service.mark_all_read(db, actor.id)


@router.post('/notifications/{notification_id}/read')
def read_notification(notification_id: UUID, actor: m.Learner = Depends(current_learner), db: Session = Depends(get_db)):
    write_enabled()
    item = db.scalar(select(m.QuizChallengeNotification).where(m.QuizChallengeNotification.id == notification_id, m.QuizChallengeNotification.learner_id == actor.id).with_for_update())
    if item is None:
        item = db.scalar(select(m.LearnerFollowNotification).where(m.LearnerFollowNotification.id == notification_id, m.LearnerFollowNotification.learner_id == actor.id).with_for_update())
    if item is None:
        raise HTTPException(404, 'Notification not found')
    item.read_at = item.read_at or service.now_utc()
    db.commit()
    return {'read': True, 'read_at': service.utc(item.read_at).isoformat()}


@router.put('/{challenge_id}/block')
def block(challenge_id: UUID, actor: m.Learner = Depends(current_learner), db: Session = Depends(get_db)):
    write_enabled()
    return service.set_block(db, actor, challenge_id, True)


@router.delete('/{challenge_id}/block')
def unblock(challenge_id: UUID, actor: m.Learner = Depends(current_learner), db: Session = Depends(get_db)):
    write_enabled()
    return service.set_block(db, actor, challenge_id, False)


@router.get('')
def history(direction: Literal['all', 'sent', 'received'] = 'all', limit: int = Query(50, ge=1, le=100), offset: int = Query(0, ge=0), actor: m.Learner = Depends(current_learner), db: Session = Depends(get_db)):
    query = select(m.QuizChallenge).where(service.visible_to(actor.id), m.QuizChallenge.is_active_duel.is_(False))
    if direction != 'all':
        query = query.where((m.QuizChallenge.challenger_id if direction == 'sent' else m.QuizChallenge.recipient_id) == actor.id)
    rows = db.scalars(query.order_by(m.QuizChallenge.created_at.desc(), m.QuizChallenge.id.desc()).limit(limit).offset(offset)).all()
    # Expiration updates take effect atomically under the same per-row lock as submissions.
    ids = [row.id for row in rows]
    locked = db.scalars(select(m.QuizChallenge).where(m.QuizChallenge.id.in_(ids)).order_by(m.QuizChallenge.id).with_for_update().execution_options(populate_existing=True)).all() if ids else []
    for row in locked:
        service.expire(row, service.now_utc(), db)
    service.coins.reconcile_many(db, locked)
    result = [service.view(db, row, actor.id, details=False) for row in rows]
    db.commit()
    return result


@router.post('', status_code=201)
def create(payload: ChallengeCreate, actor: m.Learner = Depends(current_learner), db: Session = Depends(get_db)):
    write_enabled()
    return service.create(db, actor, payload)


@router.get('/{challenge_id}')
def detail(challenge_id: UUID, actor: m.Learner = Depends(current_learner), db: Session = Depends(get_db)):
    return service.finish(db, service.owned_challenge(db, challenge_id, actor.id, active_duel=False), actor.id)


@router.post('/{challenge_id}/decision')
def decide(challenge_id: UUID, payload: ChallengeDecision, actor: m.Learner = Depends(current_learner), db: Session = Depends(get_db)):
    write_enabled()
    return service.decide(db, actor, challenge_id, payload.decision)


@router.post('/{challenge_id}/submit')
def submit(challenge_id: UUID, payload: ChallengeSubmission, actor: m.Learner = Depends(current_learner), db: Session = Depends(get_db)):
    write_enabled()
    return service.submit(db, actor, challenge_id, payload)


@router.post('/{challenge_id}/questions/{question_id}/explain', response_class=StreamingResponse,
    responses={200: {'description': 'Streamed AI explanation: meta, delta, done, and error events.', 'content': {'text/event-stream': {}}}})
async def explain(challenge_id: UUID, question_id: UUID, actor: m.Learner = Depends(current_learner), db: Session = Depends(get_db)):
    write_enabled()
    events = await explain_question(db, actor, challenge_id, question_id)
    return StreamingResponse(events, media_type='text/event-stream',
        headers={'Cache-Control': 'no-cache, no-store', 'X-Accel-Buffering': 'no'})


@router.post('/{challenge_id}/report', status_code=201)
def report(challenge_id: UUID, payload: ChallengeReport, actor: m.Learner = Depends(current_learner), db: Session = Depends(get_db)):
    write_enabled()
    return service.report(db, actor, challenge_id, payload.reason)
