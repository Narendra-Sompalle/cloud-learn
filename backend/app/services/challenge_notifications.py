"""Private notification inbox and resumable, session-checked live updates."""
import asyncio
import json
from types import SimpleNamespace
from sqlalchemy import case, func, select, update, literal, union_all
from sqlalchemy.orm import sessionmaker
from starlette.concurrency import run_in_threadpool
from app import models as m
from app.services.quiz_challenges import now_utc, public_name, utc, visible_to

STREAM_INTERVAL = 2
STREAM_ROUNDS = 30


def inbox(db, actor_id, *, unread_only=False, limit=50, offset=0):
    observed_at = now_utc().isoformat()
    owned = (m.QuizChallengeNotification.learner_id == actor_id, visible_to(actor_id))
    base = select(m.QuizChallengeNotification.id, m.QuizChallengeNotification.challenge_id,
        m.QuizChallengeNotification.kind, m.QuizChallengeNotification.created_at, m.QuizChallengeNotification.read_at,
        m.QuizChallenge.course_name, m.QuizChallenge.status, m.QuizChallenge.expires_at, m.Learner.display_name,
        m.QuizChallenge.is_active_duel, literal(None).label('profile_key')).join(
        m.QuizChallenge, m.QuizChallenge.id == m.QuizChallengeNotification.challenge_id,
    ).join(m.Learner, m.Learner.id == case(
        (m.QuizChallenge.recipient_id == actor_id, m.QuizChallenge.challenger_id), else_=m.QuizChallenge.recipient_id,
    )).where(*owned)
    follow = select(m.LearnerFollowNotification.id, literal(None).label('challenge_id'),
        m.LearnerFollowNotification.kind, m.LearnerFollowNotification.created_at, m.LearnerFollowNotification.read_at,
        literal('').label('course_name'), literal('').label('status'), literal(None).label('expires_at'),
        m.Learner.display_name, literal(False).label('is_active_duel'), m.Learner.profile_key).join(m.Learner, m.Learner.id == m.LearnerFollowNotification.actor_id
        ).where(m.LearnerFollowNotification.learner_id == actor_id)
    merged = union_all(base, follow).subquery()
    unread, watermark = db.execute(select(func.count().filter(merged.c.read_at.is_(None)), func.max(merged.c.read_at))).one()
    base = select(merged)
    if unread_only:
        base = base.where(merged.c.read_at.is_(None))
    total = db.scalar(select(func.count()).select_from(base.subquery()))
    rows = db.execute(base.order_by(merged.c.created_at.desc(), merged.c.id.desc()).limit(limit).offset(offset)).all()
    items = []
    for item in rows:
        name = public_name(SimpleNamespace(display_name=item.display_name))
        status = 'expired' if item.status in ('pending', 'accepted') and utc(item.expires_at) <= now_utc() else item.status
        titles = {'invitation': f'{name} challenged you', 'results': f'Challenge results with {name} are ready',
            'follow_request': f'{name} requested to follow you', 'follow_accepted': f'{name} accepted your follow request'}
        items.append({'id': str(item.id), 'challenge_id': str(item.challenge_id) if item.challenge_id else None,
            'profile_key': item.profile_key, 'kind': item.kind, 'title': titles[item.kind],
            'active_duel': bool(item.is_active_duel),
            'opponent_name': name, 'course_name': item.course_name, 'challenge_status': status,
            'created_at': utc(item.created_at).isoformat(), 'read_at': utc(item.read_at).isoformat() if item.read_at else None})
    return {'unread_count': unread, 'items': items, 'total_count': total, 'observed_at': observed_at, 'read_watermark': utc(watermark).isoformat() if watermark else None,
        'next_offset': offset + len(items) if offset + len(items) < total else None}


def mark_all_read(db, actor_id):
    cutoff = now_utc()
    db.execute(update(m.QuizChallengeNotification).where(
        m.QuizChallengeNotification.learner_id == actor_id,
        m.QuizChallengeNotification.read_at.is_(None), m.QuizChallengeNotification.created_at <= cutoff,
    ).values(read_at=cutoff).execution_options(synchronize_session='fetch'))
    db.execute(update(m.LearnerFollowNotification).where(
        m.LearnerFollowNotification.learner_id == actor_id, m.LearnerFollowNotification.read_at.is_(None),
        m.LearnerFollowNotification.created_at <= cutoff,
    ).values(read_at=cutoff).execution_options(synchronize_session='fetch'))
    db.commit()
    return {'read': True, 'read_at': cutoff.isoformat()}


def _poll(factory, actor_id, user_id, session_id, previous):
    with factory() as db:
        auth = db.get(m.AuthSession, session_id)
        if auth is None or auth.user_id != user_id or auth.revoked_at is not None or utc(auth.expires_at) <= now_utc():
            return None, None
        if db.scalar(select(m.Learner.user_id).where(m.Learner.id == actor_id)) != user_id:
            return None, None
        # The authenticated notification connection stays open in background
        # tabs. Keep presence alive even when browsers throttle JS timers.
        latest = db.scalar(select(func.max(m.QuizChallengePresence.last_seen_at)).where(
            m.QuizChallengePresence.learner_id == actor_id))
        if latest is None or (now_utc() - utc(latest)).total_seconds() >= 15:
            from app.services.quiz_challenges import touch_presence
            touch_presence(db, actor_id)
            db.commit()
        # A small watermark query avoids rebuilding the inbox on every heartbeat.
        version = tuple(db.execute(select(func.count(), func.max(m.QuizChallengeNotification.created_at),
            func.max(m.QuizChallengeNotification.read_at),
            func.count().filter(m.QuizChallengeNotification.read_at.is_(None)),
        ).select_from(m.QuizChallengeNotification).where(m.QuizChallengeNotification.learner_id == actor_id)).one())
        version += tuple(db.execute(select(func.count(), func.max(m.LearnerFollowNotification.created_at),
            func.max(m.LearnerFollowNotification.read_at), func.count().filter(m.LearnerFollowNotification.read_at.is_(None)),
        ).where(m.LearnerFollowNotification.learner_id == actor_id)).one())
        return version, inbox(db, actor_id) if version != previous else None


def live_events(db, actor, auth):
    factory = sessionmaker(bind=db.get_bind(), expire_on_commit=False)
    actor_id, user_id, session_id = actor.id, actor.user_id, auth.id
    db.commit()  # No connection or transaction is held across sleeps or network sends.
    async def events():
        previous = None
        try:
            for tick in range(STREAM_ROUNDS):
                version, snapshot = await run_in_threadpool(_poll, factory, actor_id, user_id, session_id, previous)
                if version is None:
                    yield _sse('session-expired', {'message': 'Your session ended. Sign in again.'})
                    return
                if snapshot is not None:
                    previous = version
                    yield _sse('notifications', snapshot)
                elif tick % 5 == 0:
                    yield _sse('heartbeat', {})
                await asyncio.sleep(STREAM_INTERVAL)
            yield _sse('done', {'reconnect': True})
        except asyncio.CancelledError:
            raise
        except Exception:
            yield _sse('error', {'message': 'Notifications temporarily unavailable. Reconnecting…'})
    return events()


def _sse(event, data):
    return f'event: {event}\ndata: {json.dumps(data, ensure_ascii=False)}\n\n'
