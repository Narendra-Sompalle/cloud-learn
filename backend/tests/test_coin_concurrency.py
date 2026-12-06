"""PostgreSQL tests use an isolated disposable schema, never application records."""
import os
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
from uuid import uuid4
from datetime import datetime, timezone
import pytest
from fastapi import HTTPException
from sqlalchemy import create_engine, select, text, func
from sqlalchemy.orm import sessionmaker
from app import models as m
from app.database.base import Base
from app.services import coins
from test_quiz_challenges import seed_bank, COURSE


@pytest.mark.skipif(not os.getenv('CLOUDPATH_TEST_DATABASE_URL'), reason='requires PostgreSQL row locking')
def test_concurrent_wallet_reads_and_reservations_cannot_duplicate_or_overdraw():
    engine = create_engine(os.environ['CLOUDPATH_TEST_DATABASE_URL'], connect_args={'options':'-c statement_timeout=10000'})
    schema = 'coin_test_' + uuid4().hex
    with engine.begin() as connection: connection.execute(text(f'CREATE SCHEMA "{schema}"'))
    isolated = engine.execution_options(schema_translate_map={None:schema})
    factory = sessionmaker(isolated, expire_on_commit=False)
    try:
        Base.metadata.create_all(isolated)
        actors, _ = seed_bank(factory)
        gate = Barrier(3)
        def welcome(_):
            with factory() as db:
                gate.wait(timeout=10)
                coins.ensure_wallet(db, actors[0]); db.commit()
        with ThreadPoolExecutor(max_workers=3) as pool: list(pool.map(welcome, range(3)))
        with factory() as db:
            wallet = db.get(m.CoinWallet, actors[0])
            assert wallet.balance == 100
            assert db.scalar(select(func.count()).select_from(m.CoinTransaction).where(m.CoinTransaction.learner_id == actors[0])) == 1
            ids = []
            for index in range(3):
                row = m.QuizChallenge(challenger_id=actors[0], recipient_id=actors[1], pair_key=f'test-{index}',
                    course_id=COURSE, course_name='Path', quiz_title='Concurrent stakes', topic_title='Topic',
                    question_count=5, snapshot={'questions':[]}, status='draft', expires_at=datetime.now(timezone.utc))
                db.add(row); db.flush(); ids.append(row.id)
            db.commit()
        gate = Barrier(3)
        def reserve(key):
            with factory() as db:
                row = db.scalar(select(m.QuizChallenge).where(m.QuizChallenge.id == key).with_for_update())
                gate.wait(timeout=10)
                try:
                    coins.reserve(db, row, actors[0]); db.commit(); return 'reserved'
                except HTTPException as error:
                    db.rollback(); return error.status_code
        with ThreadPoolExecutor(max_workers=3) as pool: results = list(pool.map(reserve, ids))
        assert results.count('reserved') == 2 and results.count(409) == 1
        with factory() as db:
            wallet = db.get(m.CoinWallet, actors[0])
            assert wallet.balance == wallet.reserved == 100
            assert db.scalar(select(func.count()).select_from(m.CoinTransaction).where(m.CoinTransaction.kind == 'reserve')) == 2
        gate = Barrier(3)
        def complete_section(_):
            with factory() as db:
                gate.wait(timeout=10)
                awarded = coins.award_section(db, actors[0], COURSE, 'challenge-topic')
                db.commit()
                return awarded
        with ThreadPoolExecutor(max_workers=3) as pool: awards = list(pool.map(complete_section, range(3)))
        assert sorted(awards) == [0, 0, 100]
        with factory() as db:
            wallet = db.get(m.CoinWallet, actors[0])
            assert wallet.balance == 200 and wallet.earned == 100 and wallet.reserved == 100
    finally:
        with engine.begin() as connection: connection.execute(text(f'DROP SCHEMA "{schema}" CASCADE'))
        engine.dispose()


@pytest.mark.skipif(not os.getenv('CLOUDPATH_TEST_DATABASE_URL'), reason='requires PostgreSQL row locking')
def test_concurrent_historical_correction_credits_the_winner_only_once():
    from test_challenge_winner_rewards import legacy_two_correct_challenge
    engine = create_engine(os.environ['CLOUDPATH_TEST_DATABASE_URL'], connect_args={'options': '-c statement_timeout=10000'})
    schema = 'coin_repair_test_' + uuid4().hex
    with engine.begin() as connection: connection.execute(text(f'CREATE SCHEMA "{schema}"'))
    isolated = engine.execution_options(schema_translate_map={None: schema})
    factory = sessionmaker(isolated, expire_on_commit=False)
    try:
        Base.metadata.create_all(isolated)
        actors, bank_id = seed_bank(factory)
        with factory() as db:
            _, _, row = legacy_two_correct_challenge(db, actors, bank_id)
            key = row.id
        gate = Barrier(2)
        def correct(_):
            with factory() as db:
                gate.wait(timeout=10)
                result = coins.correct_settlement(db, key)
                db.commit()
                return result['changed']
        with ThreadPoolExecutor(max_workers=2) as pool:
            assert sorted(pool.map(correct, range(2))) == [False, True]
        with factory() as db:
            assert db.get(m.CoinWallet, actors[0]).balance == 180
            assert db.get(m.CoinWallet, actors[0]).earned == 80
            assert db.get(m.CoinWallet, actors[1]).balance == 50
            assert db.scalar(select(func.count()).select_from(m.CoinTransaction).where(m.CoinTransaction.kind == 'challenge_adjustment')) == 1
    finally:
        with engine.begin() as connection: connection.execute(text(f'DROP SCHEMA "{schema}" CASCADE'))
        engine.dispose()
