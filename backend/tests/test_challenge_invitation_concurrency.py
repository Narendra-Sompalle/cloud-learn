"""Real row-lock tests; use a disposable schema in the configured test database."""
import os
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
from uuid import UUID, uuid4

import pytest
from fastapi import HTTPException
from sqlalchemy import create_engine, func, select, text
from sqlalchemy.orm import sessionmaker

from app import models as m
from app.database.base import Base
from app.schemas.quiz_challenges import ChallengeCreate
from app.services import coins, quiz_challenges as service
from app.services.challenge_expiry import sweep_due
from test_quiz_challenges import COURSE, request_for, seed_bank

pytestmark = pytest.mark.skipif(not os.getenv('CLOUDPATH_TEST_DATABASE_URL'), reason='requires PostgreSQL row locks')


@pytest.fixture
def postgres_factory():
    engine = create_engine(os.environ['CLOUDPATH_TEST_DATABASE_URL'],
        connect_args={'options': '-c statement_timeout=10000 -c lock_timeout=5000'})
    schema = 'challenge_invitation_test_' + uuid4().hex
    with engine.begin() as connection:
        connection.execute(text(f'CREATE SCHEMA "{schema}"'))
    isolated = engine.execution_options(schema_translate_map={None: schema})
    try:
        Base.metadata.create_all(isolated)
        yield sessionmaker(isolated, expire_on_commit=False)
    finally:
        with engine.begin() as connection:
            connection.execute(text(f'DROP SCHEMA "{schema}" CASCADE'))
        engine.dispose()


@pytest.mark.parametrize('active,same_request', [(False, False), (False, True), (True, False)])
def test_concurrent_sends_distinguish_intentional_duplicates_from_retries(postgres_factory, active, same_request):
    actors, bank = seed_bank(postgres_factory)
    with postgres_factory() as db:
        first, second = [db.get(m.Learner, key) for key in actors[:2]]
        coins.ensure_wallet(db, first.id).balance = 500; db.commit()
        if active:
            service.heartbeat(db, second)
            token = service.recommendations(db, first, COURSE, active_only=True)['users'][0]['selection_token']
            payload = ChallengeCreate(course_id=COURSE, recipient_token=token)
        else:
            payload = request_for(db, first, second, bank)
    request_id = uuid4()
    barrier = Barrier(2)
    def send(_):
        with postgres_factory() as db:
            request = payload.model_copy(update={'request_id': request_id if same_request else uuid4()})
            actor = db.get(m.Learner, actors[0])
            barrier.wait(timeout=10)
            try:
                return service.create(db, actor, request, active_duel=active)['id']
            except HTTPException as error:
                db.rollback()
                return error.status_code
    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(send, range(2)))
    if active:
        assert results.count(409) == 1
    elif same_request:
        assert results[0] == results[1]
    else:
        assert len(set(results)) == 2 and all(isinstance(key, str) for key in results)
    with postgres_factory() as db:
        count = 1 if active or same_request else 2
        assert db.scalar(select(func.count()).select_from(m.QuizChallenge)) == count
        assert db.get(m.CoinWallet, actors[0]).reserved == (0 if active else count * 50)


def test_acceptance_racing_expiry_releases_reserved_xp_once(postgres_factory, monkeypatch):
    actors, bank = seed_bank(postgres_factory)
    with postgres_factory() as db:
        first, second = [db.get(m.Learner, key) for key in actors[:2]]
        result = service.create(db, first, request_for(db, first, second, bank))
        key = UUID(result['id'])
        deadline = service.utc(db.get(m.QuizChallenge, key).expires_at)
    monkeypatch.setattr(service, 'now_utc', lambda: deadline)
    barrier = Barrier(2)
    def accept():
        with postgres_factory() as db:
            actor = db.get(m.Learner, actors[1]); barrier.wait(timeout=10)
            try:
                service.decide(db, actor, key, 'accept')
            except HTTPException as error:
                db.rollback()
                return error.status_code
    def expire():
        barrier.wait(timeout=10)
        return sweep_due(postgres_factory)
    with ThreadPoolExecutor(max_workers=2) as pool:
        accepting, expiring = pool.submit(accept), pool.submit(expire)
        assert accepting.result() == 409
        expiring.result()
    with postgres_factory() as db:
        assert db.get(m.QuizChallenge, key).status == 'expired'
        assert db.get(m.CoinWallet, actors[0]).reserved == 0
        assert db.scalar(select(func.count()).select_from(m.CoinTransaction).where(
            m.CoinTransaction.challenge_id == key, m.CoinTransaction.kind == 'release')) == 1
