"""Money-value invariants under real PostgreSQL row locking, in a disposable schema."""
import os
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from threading import Barrier
from uuid import uuid4

import pytest
from fastapi import HTTPException
from sqlalchemy import create_engine, func, select, text
from sqlalchemy.orm import sessionmaker

from app import models as m
from app.database.base import Base
from app.services.currency_exchange import exchange
from app.services.xp import starter_reward
from test_quiz_challenges import seed_bank


@pytest.mark.skipif(not os.getenv('CLOUDPATH_TEST_DATABASE_URL'), reason='requires PostgreSQL row locking')
def test_simultaneous_exchange_retry_and_login_cannot_duplicate_or_overdraw():
    engine = create_engine(os.environ['CLOUDPATH_TEST_DATABASE_URL'], connect_args={'options':'-c statement_timeout=10000'})
    schema = 'currency_race_' + uuid4().hex
    with engine.begin() as db:
        db.execute(text(f'CREATE SCHEMA "{schema}"'))
    isolated = engine.execution_options(schema_translate_map={None:schema})
    factory = sessionmaker(isolated, expire_on_commit=False)
    try:
        Base.metadata.create_all(isolated)
        actors, _ = seed_bank(factory)
        from app.services import coins
        with factory() as db:
            wallet=coins.locked_wallets(db,[actors[0]])[actors[0]]
            coins.entry(db,wallet,'topic_xp','earned-for-race',balance=100,earned=100)
            coins.entry(db,wallet,'challenge','spend-login-for-race',balance=-100)
            db.commit()
        gate = Barrier(2)
        def claim(key):
            with factory() as db:
                actor = db.get(m.Learner, actors[0])
                gate.wait(timeout=10)
                try:
                    result = exchange(db, actor, 'xp', 'silver', 100, key)
                    db.commit()
                    return result['duplicate']
                except HTTPException as error:
                    db.rollback()
                    return error.status_code
        with ThreadPoolExecutor(max_workers=2) as pool:
            assert list(pool.map(claim, [uuid4(), uuid4()])).count(409) == 1
        with factory() as db:
            wallet = db.get(m.CoinWallet, actors[0])
            assert (wallet.balance, wallet.silver, wallet.earned) == (0, 1, 100)
            exchange(db, db.get(m.Learner, actors[0]), 'silver', 'xp', 1, uuid4())
            db.commit()
        gate = Barrier(2)
        key = uuid4()
        with ThreadPoolExecutor(max_workers=2) as pool:
            assert sorted(pool.map(claim, [key, key])) == [False, True]
        with factory() as db:
            actor = db.get(m.Learner, actors[0])
            wallet = db.get(m.CoinWallet, actors[0])
            assert (wallet.balance, wallet.silver) == (0, 1)
            assert db.scalar(select(func.count()).select_from(m.CoinTransaction).where(m.CoinTransaction.kind == 'currency_exchange')) == 3
            session = m.AuthSession(user_id=actor.user_id, token_hash=uuid4().hex,
                expires_at=datetime.now(timezone.utc)+timedelta(days=1))
            db.add(session);db.commit();session_id=session.id
        gate = Barrier(3)
        def login(_):
            with factory() as db:
                actor = db.get(m.Learner, actors[0])
                session = db.get(m.AuthSession, session_id)
                user = db.get(m.CloudpathUser, actor.user_id)
                gate.wait(timeout=10)
                amount = starter_reward(db, user)
                db.commit()
                return amount
        with ThreadPoolExecutor(max_workers=3) as pool:
            assert sorted(pool.map(login, range(3))) == [0, 0, 0]
        with factory() as db:
            wallet = db.get(m.CoinWallet, actors[0])
            assert (wallet.balance, wallet.silver, wallet.earned) == (0, 1, 100)
            user=m.CloudpathUser(email=f'{uuid4()}@example.test',password_hash='unused')
            db.add(user);db.flush()
            actor=m.Learner(user_id=user.id,display_name='First session race')
            db.add(actor);db.commit();new_user_id=user.id;new_learner_id=actor.id
        gate=Barrier(3)
        def first_session(_):
            from app.services.auth import issue_session
            with factory() as db:
                gate.wait(timeout=10)
                token,_,_=issue_session(db,db.get(m.CloudpathUser,new_user_id))
                db.commit()
                return token
        with ThreadPoolExecutor(max_workers=3) as pool:
            assert len(set(pool.map(first_session,range(3))))==3
        with factory() as db:
            assert db.get(m.CoinWallet,new_learner_id).balance==100
            assert db.scalar(select(func.count()).select_from(m.CoinTransaction).where(
                m.CoinTransaction.learner_id==new_learner_id,m.CoinTransaction.kind=='signup_bonus'))==1
    finally:
        with engine.begin() as db:
            db.execute(text(f'DROP SCHEMA "{schema}" CASCADE'))
        engine.dispose()
