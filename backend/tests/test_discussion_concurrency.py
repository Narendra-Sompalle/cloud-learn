"""Vote and deletion races use disposable PostgreSQL schemas, never application posts."""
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
from app.services import discussions as service
from app.schemas.discussions import DiscussionAnswerWrite
from test_quiz_challenges import seed_bank
from test_discussions import ask, actor


@pytest.mark.skipif(not os.getenv('CLOUDPATH_TEST_DATABASE_URL'), reason='requires PostgreSQL row locking')
def test_concurrent_votes_and_parent_removal_are_consistent():
    engine = create_engine(os.environ['CLOUDPATH_TEST_DATABASE_URL'], connect_args={'options':'-c statement_timeout=10000'})
    schema = 'discussion_test_' + uuid4().hex
    with engine.begin() as connection: connection.execute(text(f'CREATE SCHEMA "{schema}"'))
    isolated = engine.execution_options(schema_translate_map={None:schema})
    factory = sessionmaker(isolated, expire_on_commit=False)
    try:
        Base.metadata.create_all(isolated)
        actors, _ = seed_bank(factory)
        with factory() as db: key = UUID(ask(db, actors)['id'])
        gate = Barrier(2)
        def vote(index):
            with factory() as db:
                voter, _ = actor(db, actors, index)
                gate.wait(timeout=10)
                return service.vote(db, voter, key, True)['votes']
        with ThreadPoolExecutor(max_workers=2) as pool:
            assert list(pool.map(vote, [1, 1])) == [1, 1]
        with factory() as db:
            assert db.scalar(select(func.count()).select_from(m.DiscussionQuestionVote)) == 1
            voter, _ = actor(db, actors, 1); service.vote(db, voter, key, False)
        gate = Barrier(2)
        with ThreadPoolExecutor(max_workers=2) as pool:
            assert sorted(pool.map(vote, [1, 2])) == [1, 2]
        gate = Barrier(2)
        def race(operation):
            with factory() as db:
                person, user = actor(db, actors, 0 if operation == 'remove' else 1)
                gate.wait(timeout=10)
                try:
                    if operation == 'remove': service.remove(db, person, user, key)
                    else: service.save_answer(db, person, user, key, DiscussionAnswerWrite(body='An answer racing deletion.'))
                    return 'ok'
                except HTTPException as error:
                    db.rollback(); return error.status_code
        with ThreadPoolExecutor(max_workers=2) as pool:
            results = list(pool.map(race, ['remove', 'answer']))
        assert results[0] == 'ok' and results[1] in ('ok', 404)
        with factory() as db:
            person, user = actor(db, actors, 1)
            assert service.questions(db, person, user)['items'] == []
            with pytest.raises(HTTPException): service.answers(db, person, user, key)
    finally:
        with engine.begin() as connection: connection.execute(text(f'DROP SCHEMA "{schema}" CASCADE'))
        engine.dispose()
