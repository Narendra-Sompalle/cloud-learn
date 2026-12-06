"""Verify compensating starter-XP corrections in a disposable PostgreSQL schema."""
import importlib.util
import os
from pathlib import Path
from uuid import uuid4
import pytest
from alembic.migration import MigrationContext
from alembic.operations import Operations
from sqlalchemy import create_engine, select, text, func
from sqlalchemy.orm import sessionmaker
from app import models as m
from app.database.base import Base
from app.services import coins
from app.services.currency_exchange import exchange
from test_quiz_challenges import seed_bank


@pytest.fixture
def migrated_db():
    if not os.getenv('CLOUDPATH_TEST_DATABASE_URL'):
        pytest.skip('requires PostgreSQL migration SQL')
    engine = create_engine(os.environ['CLOUDPATH_TEST_DATABASE_URL'])
    schema = 'starter_policy_' + uuid4().hex
    with engine.begin() as connection:
        connection.execute(text(f'CREATE SCHEMA "{schema}"'))
    isolated = engine.execution_options(schema_translate_map={None: schema})
    factory = sessionmaker(isolated, expire_on_commit=False)
    spec = importlib.util.spec_from_file_location('starter_migration', Path(__file__).parents[1] / 'migrations/versions/0045_one_time_starter_xp.py')
    migration = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(migration)
    def upgrade():
        with engine.begin() as connection:
            connection.execute(text(f'SET LOCAL search_path TO "{schema}", public'))
            with Operations.context(MigrationContext.configure(connection)):
                migration.upgrade()
    try:
        Base.metadata.create_all(isolated)
        actors, _ = seed_bank(factory)
        yield factory, actors, upgrade
    finally:
        with engine.begin() as connection:
            connection.execute(text(f'DROP SCHEMA "{schema}" CASCADE'))
        engine.dispose()


def test_migration_corrects_extra_grants_once_and_preserves_earned_held_and_reserved_funds(migrated_db):
    factory, actors, upgrade = migrated_db
    with factory() as db:
        wallets = coins.locked_wallets(db, actors)
        initial = db.scalar(select(m.CoinTransaction).where(m.CoinTransaction.learner_id == actors[0]))
        initial.kind = 'fresh_start'; initial.idempotency_key = 'previous-fresh-start'
        for index in range(3):
            coins.entry(db, wallets[actors[0]], 'login_bonus', f'extra-first-{index}', balance=100)
        coins.entry(db, wallets[actors[1]], 'topic_xp', 'earned-mastery', balance=200, earned=200)
        exchange(db, db.get(m.Learner, actors[1]), 'xp', 'silver', 100, uuid4())
        coins.entry(db, wallets[actors[1]], 'login_bonus', 'extra-second', balance=100)
        coins.entry(db, wallets[actors[1]], 'reserve', 'existing-reservation', reserved=50)
        coins.entry(db, wallets[actors[2]], 'challenge', 'spent-third-starter', balance=-100)
        # Archived currencies must never affect the replacement XP correction.
        db.add(m.CoinTransaction(learner_id=actors[0], kind='login_bonus', balance_delta=500,
            reserved_delta=0, earned_delta=0, claimable_delta=0, currency_version=1, idempotency_key='archived-grant'))
        db.commit()
    upgrade(); upgrade()
    with factory() as db:
        first, second, third = [db.get(m.CoinWallet, key) for key in actors]
        assert (first.balance, first.earned, first.claimable_xp) == (100, 0, 0)
        assert (second.balance, second.claimable_xp, second.silver, second.earned, second.reserved) == (200, 100, 1, 200, 50)
        assert third.balance == 0
        assert db.scalar(select(func.count()).select_from(m.CoinTransaction).where(m.CoinTransaction.kind == 'starter_adjustment')) == 2
        assert db.scalar(select(func.count()).select_from(m.CoinTransaction).where(m.CoinTransaction.kind == 'login_bonus')) == 5
        assert db.scalar(select(func.count()).select_from(m.CoinTransaction).where(m.CoinTransaction.idempotency_key.like('starter-xp:%'))) == 3


def test_migration_refuses_to_deduct_earned_or_reserved_xp(migrated_db):
    factory, actors, upgrade = migrated_db
    with factory() as db:
        wallet = coins.locked_wallets(db, [actors[0]])[actors[0]]
        coins.entry(db, wallet, 'login_bonus', 'extra-reserved', balance=100)
        coins.entry(db, wallet, 'reserve', 'reserved-funds', reserved=150)
        db.commit()
    with pytest.raises(RuntimeError, match='spent or reserved'):
        upgrade()
    with factory() as db:
        wallet = db.get(m.CoinWallet, actors[0])
        assert (wallet.balance, wallet.reserved, wallet.claimable_xp) == (200, 150, 0)
        assert db.scalar(select(func.count()).select_from(m.CoinTransaction).where(m.CoinTransaction.kind == 'starter_adjustment')) == 0
