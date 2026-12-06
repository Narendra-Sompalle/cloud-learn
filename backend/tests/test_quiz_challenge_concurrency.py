"""Run with CLOUDPATH_TEST_DATABASE_URL; all test data lives in a disposable schema."""
import os
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
from uuid import uuid4
import pytest
from fastapi import HTTPException
from sqlalchemy import create_engine, text, select, func
from sqlalchemy.orm import sessionmaker
from app import models as m
from app.database.base import Base
from app.schemas.quiz_challenges import ChallengeCreate, ChallengeSubmission
from app.services import quiz_challenges as service
from test_quiz_challenges import seed_bank, payload, request_for


@pytest.mark.skipif(not os.getenv('CLOUDPATH_TEST_DATABASE_URL'), reason='requires PostgreSQL for row-lock concurrency')
def test_concurrent_create_decision_and_submit_are_serialized():
    engine = create_engine(os.environ['CLOUDPATH_TEST_DATABASE_URL'], connect_args={'options': '-c statement_timeout=10000'})
    schema = 'challenge_test_' + uuid4().hex
    with engine.begin() as connection:
        connection.execute(text(f'CREATE SCHEMA "{schema}"'))
    isolated = engine.execution_options(schema_translate_map={None: schema})
    factory = sessionmaker(isolated, expire_on_commit=False)
    try:
        Base.metadata.create_all(isolated)
        actors, quiz_id = seed_bank(factory)
        gate = Barrier(2)

        def create_once(reverse):
            with factory() as db:
                first, second = (actors[1], actors[0]) if reverse else (actors[0], actors[1])
                actor = db.get(m.Learner, first)
                request = request_for(db, actor, db.get(m.Learner, second), quiz_id)
                gate.wait(timeout=10)
                try:
                    return ('ok', service.create(db, actor, request))
                except HTTPException as error:
                    db.rollback(); return ('error', error.status_code)

        with ThreadPoolExecutor(max_workers=2) as pool:
            outcomes = list(pool.map(create_once, [False, True]))
        assert sorted(item[0] for item in outcomes) == ['error', 'ok']
        assert next(item[1] for item in outcomes if item[0] == 'error') == 409
        with factory() as db:
            challenge = db.scalar(select(m.QuizChallenge))
            challenge_id, recipient_id = challenge.id, challenge.recipient_id
            service.submit(db, db.get(m.Learner, challenge.challenger_id), challenge_id, payload(challenge))
        gate = Barrier(2)

        def decide_once(decision):
            with factory() as db:
                actor = db.get(m.Learner, recipient_id)
                gate.wait(timeout=10)
                try:
                    return service.decide(db, actor, challenge_id, decision)['status']
                except HTTPException as error:
                    db.rollback(); return error.status_code

        with ThreadPoolExecutor(max_workers=2) as pool:
            decisions = list(pool.map(decide_once, ['accept', 'decline']))
        assert decisions.count(409) == 1
        assert any(value in ('accepted', 'declined') for value in decisions)
        with factory() as db:
            created = service.create(db, db.get(m.Learner, actors[0]), request_for(db, db.get(m.Learner, actors[0]), db.get(m.Learner, actors[2]), quiz_id))
            row = db.scalar(select(m.QuizChallenge).where(m.QuizChallenge.id != challenge_id))
            second_id = row.id
            service.submit(db, db.get(m.Learner, actors[0]), second_id, payload(row))
            service.decide(db, db.get(m.Learner, actors[2]), second_id, 'accept')
            correct_answers = payload(row)
        gate = Barrier(2)

        def submit_once(correct):
            with factory() as db:
                actor = db.get(m.Learner, actors[2])
                gate.wait(timeout=10)
                try:
                    service.submit(db, actor, second_id, correct_answers if correct else payload(db.get(m.QuizChallenge, second_id), correct=False))
                    return 'ok'
                except HTTPException as error:
                    db.rollback(); return error.status_code

        with ThreadPoolExecutor(max_workers=2) as pool:
            submissions = list(pool.map(submit_once, [True, False]))
        assert submissions.count('ok') == 1 and submissions.count(409) == 1
        with factory() as db:
            row = db.get(m.QuizChallenge, second_id)
            assert row.recipient_submitted_at is not None
            assert row.recipient_score in (0, 5)
            assert len(row.recipient_answers) == 5
            stake = db.get(m.ChallengeCoinStake, row.id)
            assert stake.status == 'settled'
            assert db.scalar(select(func.count()).select_from(m.CoinTransaction).where(
                m.CoinTransaction.challenge_id == row.id, m.CoinTransaction.kind == 'challenge')) == 2
            notifications = db.scalars(select(m.QuizChallengeNotification).where(m.QuizChallengeNotification.challenge_id == second_id)).all()
            assert len(notifications) == 3
    finally:
        with engine.begin() as connection:
            connection.execute(text(f'DROP SCHEMA "{schema}" CASCADE'))
        engine.dispose()
