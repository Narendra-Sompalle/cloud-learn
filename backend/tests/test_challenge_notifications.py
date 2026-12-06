import asyncio
from datetime import timedelta
from uuid import UUID
import pytest
from sqlalchemy import select
from app import models as m
from app.api.routes import quiz_challenges as routes
from app.services import challenge_notifications as notifications
from app.services import quiz_challenges as challenges
from app.services.auth import issue_session
from test_quiz_challenges import bank, create, request_for, payload, COURSE
from test_challenge_flow import parse_frame


def session_for(db, learner_id):
    learner = db.get(m.Learner, learner_id)
    token, _, session = issue_session(db, db.get(m.CloudpathUser, learner.user_id))
    db.commit()
    return learner, token, session


def test_live_feed_detects_delivery_without_page_reload_and_closes_on_logout(db_factory, bank, monkeypatch):
    actors, bank_id = bank
    monkeypatch.setattr(notifications, 'STREAM_INTERVAL', 0)
    with db_factory() as db:
        recipient, _, session = session_for(db, actors[1])
        async def read():
            stream = notifications.live_events(db, recipient, session)
            initial = parse_frame(await anext(stream))
            assert initial['event'] == 'notifications' and initial['data']['unread_count'] == 0
            with db_factory() as other:
                created = create(other, actors, bank_id)
            incoming = parse_frame(await anext(stream))
            assert incoming['data']['unread_count'] == 1
            assert incoming['data']['items'][0]['challenge_id'] == str(created['id'])
            assert '"questions"' not in str(incoming) and '"answers"' not in str(incoming)
            with db_factory() as other:
                auth = other.get(m.AuthSession, session.id)
                auth.revoked_at = challenges.now_utc(); other.commit()
            assert parse_frame(await anext(stream))['event'] == 'session-expired'
            with pytest.raises(StopAsyncIteration):
                await anext(stream)
        asyncio.run(read())


def test_unread_filter_reaches_older_items_and_bulk_read_is_owner_scoped(db_factory, bank):
    actors, _ = bank
    with db_factory() as db:
        first, second = [db.get(m.Learner, key) for key in actors[:2]]
        now = challenges.now_utc()
        for index in range(65):
            row = m.QuizChallenge(challenger_id=first.id, recipient_id=second.id,
                pair_key=':'.join(sorted([str(first.id), str(second.id)])), course_id=COURSE, course_name='Course',
                quiz_title='Saved challenge', topic_title='Topic', question_count=5, snapshot={}, status='completed',
                sent_at=now - timedelta(days=2), expires_at=now - timedelta(days=1))
            db.add(row); db.flush()
            db.add(m.QuizChallengeNotification(learner_id=second.id, challenge_id=row.id, kind='results',
                created_at=now - timedelta(minutes=index), read_at=now if index < 55 else None))
        db.commit()
        all_items = routes.notifications(second, db)
        assert all_items['unread_count'] == 10 and len(all_items['items']) == 50
        assert all(item['read_at'] for item in all_items['items'])
        unread = routes.notifications(second, db, True, 4, 0)
        assert len(unread['items']) == 4 and unread['next_offset'] == 4 and unread['total_count'] == 10
        older = routes.notifications(second, db, True, 4, 4)
        assert set(item['id'] for item in unread['items']).isdisjoint(item['id'] for item in older['items'])
        assert routes.read_all_notifications(first, db)['read'] is True
        assert routes.notifications(second, db)['unread_count'] == 10
        receipt = routes.read_all_notifications(second, db)
        snapshot = routes.notifications(second, db)
        assert snapshot['unread_count'] == 0
        assert snapshot['read_watermark'] == receipt['read_at']
        assert routes.notifications(second, db, True)['items'] == []


def test_cookie_authenticated_clients_receive_only_their_own_live_notifications(db_factory, bank, monkeypatch):
    from fastapi import FastAPI
    from fastapi.testclient import TestClient
    from app.database.session import get_db
    from app.api.middleware import protect_cookie_writes
    actors, bank_id = bank
    monkeypatch.setattr(notifications, 'STREAM_INTERVAL', 0)
    monkeypatch.setattr(notifications, 'STREAM_ROUNDS', 1)
    app = FastAPI(); app.include_router(routes.router)
    app.middleware('http')(protect_cookie_writes)
    def db_session():
        with db_factory() as db:
            yield db
    app.dependency_overrides[get_db] = db_session
    with db_factory() as db:
        _, sender_token, _ = session_for(db, actors[0])
        _, recipient_token, _ = session_for(db, actors[1])
        create(db, actors, bank_id)
    with TestClient(app) as sender, TestClient(app) as recipient:
        sender.cookies.set('cloudpath_session', sender_token); recipient.cookies.set('cloudpath_session', recipient_token)
        sender.headers['Origin'] = recipient.headers['Origin'] = 'http://localhost:5173'
        response = recipient.get('/api/v1/quiz-challenges/notifications/stream')
        assert response.status_code == 200 and 'text/event-stream' in response.headers['content-type']
        frames = [parse_frame(frame) for frame in response.text.strip().split('\n\n')]
        assert frames[0]['data']['unread_count'] == 1
        assert frames[-1]['event'] == 'done'
        item = frames[0]['data']['items'][0]
        assert sender.get('/api/v1/quiz-challenges/notifications').json()['items'] == []
        assert sender.post(f"/api/v1/quiz-challenges/notifications/{item['id']}/read").status_code == 404
        assert recipient.post(f"/api/v1/quiz-challenges/notifications/{item['id']}/read").status_code == 200
        assert recipient.get('/api/v1/quiz-challenges/notifications').json()['unread_count'] == 0
        assert recipient.post('/api/v1/quiz-challenges/notifications/read-all').status_code == 200


@pytest.mark.parametrize('change', ['expired', 'wrong_user'])
def test_live_feed_stops_for_invalid_session(db_factory, bank, monkeypatch, change):
    actors, _ = bank
    monkeypatch.setattr(notifications, 'STREAM_INTERVAL', 0)
    with db_factory() as db:
        recipient, _, session = session_for(db, actors[1])
        if change == 'expired':
            session.expires_at = challenges.now_utc() - timedelta(seconds=1)
        else:
            session.user_id = db.get(m.Learner, actors[0]).user_id
        db.commit()
        async def read():
            stream = notifications.live_events(db, recipient, session)
            frames = [parse_frame(frame) async for frame in stream]
            assert [frame['event'] for frame in frames] == ['session-expired']
        asyncio.run(read())
