"""Concurrent follow operations in a disposable PostgreSQL schema."""
import os
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
from uuid import uuid4
import pytest
from fastapi import HTTPException
from sqlalchemy import create_engine, func, select, text
from sqlalchemy.orm import sessionmaker
from app import models as m
from app.database.base import Base
from app.services import learner_follows as service, challenge_notifications as notifications
from test_quiz_challenges import seed_bank


@pytest.mark.skipif(not os.getenv('CLOUDPATH_TEST_DATABASE_URL'), reason='requires PostgreSQL row locks')
def test_concurrent_follow_request_acceptance_and_cancel():
    engine = create_engine(os.environ['CLOUDPATH_TEST_DATABASE_URL'], connect_args={'options': '-c statement_timeout=10000'})
    schema = 'follow_test_' + uuid4().hex
    with engine.begin() as conn: conn.execute(text(f'CREATE SCHEMA "{schema}"'))
    isolated = engine.execution_options(schema_translate_map={None: schema})
    factory = sessionmaker(isolated, expire_on_commit=False)
    try:
        Base.metadata.create_all(isolated)
        actors, _ = seed_bank(factory)
        gate = Barrier(2)
        def action(operation):
            with factory() as db:
                first, second = [db.get(m.Learner, key) for key in actors[:2]]
                gate.wait(timeout=10)
                try:
                    if operation == 'request': return service.request_follow(db, first, second.profile_key)['relationship']
                    if operation == 'cancel': return service.unfollow(db, first, second.profile_key)['relationship']
                    return service.respond(db, second, first.profile_key, operation == 'accept')['incoming_request']
                except HTTPException as error:
                    db.rollback(); return error.status_code
        with ThreadPoolExecutor(max_workers=2) as pool:
            assert list(pool.map(action, ['request', 'request'])) == ['pending', 'pending']
        with factory() as db:
            assert db.scalar(select(func.count()).select_from(m.LearnerFollow)) == 1
            assert notifications.inbox(db, actors[1])['unread_count'] == 1  # Also validates PostgreSQL UNION types.
        gate = Barrier(2)
        with ThreadPoolExecutor(max_workers=2) as pool:
            assert list(pool.map(action, ['accept', 'accept'])) == [False, False]
        with factory() as db:
            assert db.scalar(select(func.count()).select_from(m.LearnerFollowNotification)) == 2
            first, second = [db.get(m.Learner, key) for key in actors[:2]]
            assert service.profile(db, first, second)['followers_count'] == 1
            assert service.connections(db, first, 'following')['items'][0]['profile_key'] == second.profile_key
            assert service.connections(db, second, 'followers')['items'][0]['profile_key'] == first.profile_key
            third = db.get(m.Learner, actors[2])
            public_list = service.connections(db, third, 'followers', profile_key=second.profile_key)
            assert public_list['items'][0]['profile_key'] == first.profile_key
            assert public_list['items'][0]['relationship'] == 'none'
            relation = db.get(m.LearnerFollow, (first.id, second.id)); relation.status = 'pending'; db.commit()
        gate = Barrier(2)
        with ThreadPoolExecutor(max_workers=2) as pool:
            results = list(pool.map(action, ['accept', 'cancel']))
            assert results[1] == 'none'
        with factory() as db:
            first, second = [db.get(m.Learner, key) for key in actors[:2]]
            assert service.profile(db, second, second)['followers_count'] == 0
            assert service.profile(db, first, second)['can_view_profile'] is True
            assert service.connections(db, first, 'following')['items'] == []
            assert service.connections(db, second, 'followers')['items'] == []
            # Simultaneous acceptance of crossed requests approves each edge once.
            relation = db.get(m.LearnerFollow, (first.id, second.id)); relation.status = 'pending'
            db.add(m.LearnerFollow(follower_id=second.id, followed_id=first.id, status='pending')); db.commit()
            before = db.scalar(select(func.count()).select_from(m.LearnerFollowNotification))
        gate = Barrier(2)
        def crossed_accept(index):
            with factory() as db:
                person, other = [db.get(m.Learner, actors[i]) for i in (index, 1 - index)]
                gate.wait(timeout=10)
                service.respond(db, person, other.profile_key, True)
        with ThreadPoolExecutor(max_workers=2) as pool:
            list(pool.map(crossed_accept, [0, 1]))
        with factory() as db:
            assert db.scalar(select(func.count()).select_from(m.LearnerFollow).where(m.LearnerFollow.status == 'accepted')) == 2
            assert db.scalar(select(func.count()).select_from(m.LearnerFollowNotification)) == before + 2
    finally:
        with engine.begin() as conn: conn.execute(text(f'DROP SCHEMA "{schema}" CASCADE'))
        engine.dispose()
