from uuid import uuid4

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import select, func

from app import models as m
from app.api.routes import auth, coins as routes
from app.api.middleware import protect_cookie_writes
from app.core.config import settings
from app.database.session import get_db
from app.services import coins
from app.services.currency_exchange import XP_VALUES


@pytest.fixture
def account(db_factory, monkeypatch):
    app = FastAPI()
    app.include_router(auth.router)
    app.include_router(routes.router)
    app.middleware('http')(protect_cookie_writes)
    def database():
        with db_factory() as db:
            yield db
    app.dependency_overrides[get_db] = database
    monkeypatch.setattr(settings, 'public_writes_enabled', True)
    with TestClient(app, base_url='http://localhost', headers={'Origin': 'http://localhost:5173'}) as client:
        result = client.post('/api/v1/auth/signup', json={'email': 'exchange@example.com', 'display_name': 'Exchange Learner', 'password': 'Example-password-123!'})
        assert result.status_code == 201
        yield client, result.json()['user']['learner_id']


@pytest.fixture
def funded_account(account, db_factory):
    from uuid import UUID
    client, key = account
    with db_factory() as db:
        wallet = coins.locked_wallets(db,[UUID(key)])[UUID(key)]
        coins.entry(db,wallet,'topic_xp','test-earned',balance=100,earned=100)
        coins.entry(db,wallet,'challenge','test-spent-login',balance=-100)
        db.commit()
    return account


def exchange(client, source, target, amount, request_id=None):
    return client.post('/api/v1/coins/exchange', json={'from_unit': source, 'to_unit': target, 'amount': amount, 'request_id': str(request_id or uuid4())})


def test_signup_gives_100_xp_once_and_subsequent_logins_and_refreshes_do_not(account):
    client, _ = account
    for _ in range(3):
        assert client.get('/api/v1/auth/me').status_code == 200
        wallet = client.get('/api/v1/coins/wallet').json()
        assert wallet['xp']['available'] == 100
        assert wallet['coins'] == dict(bronze=0, silver=0, gold=0, diamond=0)
    assert client.post('/api/v1/auth/logout').status_code == 200
    assert client.post('/api/v1/auth/login', json={'email': 'exchange@example.com', 'password': 'Example-password-123!'}).status_code == 200
    assert client.get('/api/v1/coins/wallet').json()['xp']['available'] == 100


def test_claim_and_reverse_spend_and_restore_exact_xp(funded_account, db_factory):
    client, _ = funded_account
    result = exchange(client, 'xp', 'bronze', 10)
    assert result.status_code == 200
    wallet = result.json()['wallet']
    assert wallet['xp']['available'] == 90 and wallet['coins']['bronze'] == 1
    result = exchange(client, 'bronze', 'xp', 1).json()
    assert result['wallet']['xp']['available'] == 100 and result['wallet']['coins']['bronze'] == 0
    result = exchange(client, 'xp', 'silver', 100).json()
    assert result['wallet']['xp']['available'] == 0 and result['wallet']['coins']['silver'] == 1
    result = exchange(client, 'silver', 'bronze', 1).json()
    assert result['wallet']['coins']['silver'] == 0 and result['wallet']['coins']['bronze'] == 10
    result = exchange(client, 'bronze', 'xp', 10).json()
    assert result['wallet']['xp']['available'] == 100
    assert result['wallet']['xp']['earned'] == 100
    with db_factory() as db:
        assert db.scalar(select(func.count()).select_from(m.CoinTransaction).where(m.CoinTransaction.kind == 'currency_exchange')) == 5


def test_spent_learning_xp_is_not_recreated_by_refresh_or_retaking_a_quiz(db_factory):
    from test_topic_course_completion import seed_course, answer
    from app.services.currency_exchange import exchange as perform
    learner_id, path_id, rows = seed_course(db_factory)
    assert answer(db_factory, learner_id, path_id, rows[0])['xp_awarded'] == 100
    with db_factory() as db:
        actor = db.get(m.Learner, learner_id)
        assert coins.snapshot(db, learner_id)['available'] == 100
        result = perform(db, actor, 'xp', 'silver', 100, uuid4())
        db.commit()
        assert result['wallet']['available'] == 0 and result['wallet']['coins']['silver'] == 1
        assert coins.snapshot(db, learner_id)['available'] == 0
        db.commit()
    assert answer(db_factory, learner_id, path_id, rows[0])['xp_awarded'] == 0
    with db_factory() as db:
        assert coins.snapshot(db, learner_id)['available'] == 0
        assert db.scalar(select(func.count()).select_from(m.LearnerXPGrant)) == 1


@pytest.mark.parametrize('source,target', [(a, b) for a in XP_VALUES for b in XP_VALUES if a != b])
def test_every_direction_conserves_value(funded_account, db_factory, source, target):
    from uuid import UUID
    client, key = funded_account
    amount = max(1, XP_VALUES[target] // XP_VALUES[source])
    with db_factory() as db:
        wallet = db.get(m.CoinWallet, UUID(key))
        setattr(wallet, 'balance' if source == 'xp' else source, 10000)
        if source == 'xp': wallet.claimable_xp=10000
        db.commit()
    before = client.get('/api/v1/coins/wallet').json()
    response = exchange(client, source, target, amount)
    assert response.status_code == 200, response.text
    after = response.json()['wallet']
    assert before['total_value_xp'] == after['total_value_xp']
    assert before['earned'] == after['earned']


def test_replayed_exchange_cannot_spend_twice_or_change_its_payload(funded_account):
    client, _ = funded_account
    key = uuid4()
    first = exchange(client, 'xp', 'bronze', 10, key).json()
    second = exchange(client, 'xp', 'bronze', 10, key).json()
    assert second['duplicate'] is True
    assert first['transaction_id'] == second['transaction_id']
    assert second['wallet']['coins']['bronze'] == 1 and second['wallet']['available'] == 90
    assert exchange(client, 'xp', 'bronze', 20, key).status_code == 409


def test_insufficient_fractional_and_invalid_amounts_leave_balances_unchanged(account):
    client, _ = account
    for source, target, amount, status in [('xp','gold',1000,409), ('bronze','xp',1,409), ('xp','bronze',9,422), ('xp','xp',10,422), ('xp','bronze',-10,422), ('xp','bronze',10.5,422)]:
        assert exchange(client, source, target, amount).status_code == status
    assert client.get('/api/v1/coins/wallet').json()['available'] == 100


def test_reserved_xp_cannot_be_claimed(funded_account, db_factory):
    from uuid import UUID
    client, key = funded_account
    with db_factory() as db:
        db.get(m.CoinWallet, UUID(key)).reserved = 50
        db.commit()
    assert exchange(client, 'xp', 'bronze', 60).status_code == 409
    result = exchange(client, 'xp', 'bronze', 50).json()['wallet']
    assert result['available'] == 0 and result['reserved'] == 50 and result['coins']['bronze'] == 5


def test_exchange_does_not_inflate_rank_or_daily_earnings(funded_account):
    client, _ = funded_account
    before = client.get('/api/v1/coins/leaderboard').json()['my_score']
    assert exchange(client, 'xp', 'silver', 100).status_code == 200
    after = client.get('/api/v1/coins/leaderboard').json()['my_score']
    assert before == after == 100
    assert client.get('/api/v1/coins/leaderboard?period=daily&timezone=Asia/Calcutta').json()['my_earned'] == 100


def test_exchange_requires_auth_ownership_origin_and_write_access(account, monkeypatch):
    client, _ = account
    payload = dict(from_unit='xp', to_unit='bronze', amount=10, request_id=str(uuid4()))
    assert client.post('/api/v1/coins/exchange', json={**payload, 'learner_id': str(uuid4())}).status_code == 422
    assert client.post('/api/v1/coins/exchange', json=payload, headers={'Origin': 'https://untrusted.example'}).status_code == 403
    monkeypatch.setattr(settings, 'public_writes_enabled', False)
    assert exchange(client, 'xp', 'bronze', 10).status_code == 503
    client.post('/api/v1/auth/logout')
    assert exchange(client, 'xp', 'bronze', 10).status_code == 401


def test_legacy_payment_callbacks_cannot_restore_reset_gold_or_deduct_new_xp(db_factory, monkeypatch):
    from test_quiz_challenges import seed_bank
    from test_coins import order, signed_event
    from app.core.config import settings
    actors, _ = seed_bank(db_factory)
    monkeypatch.setattr(settings, 'payment_provider', 'razorpay')
    monkeypatch.setattr(settings, 'razorpay_webhook_secret', 'test-coins-secret')
    with db_factory() as db:
        purchase = order(db, actors[0])
        db.add(m.CurrencyReset(reset_key='spendable_xp_v2', snapshot={}))
        db.commit()
        signed_event(db, purchase)
        signed_event(db, purchase)
        assert db.get(m.CoinWallet, actors[0]).balance == 100
        assert purchase.status == 'pending'
        assert db.scalar(select(func.count()).select_from(m.CoinPaymentEvent)) == 1


def test_login_and_starter_xp_cannot_claim_coins_even_with_repeated_logins(account):
    client,_=account
    assert client.get('/api/v1/coins/wallet').json()['xp']['claimable']==0
    for tier,value in [('bronze',10),('silver',100)]:
        result=exchange(client,'xp',tier,value)
        assert result.status_code==409 and 'Only earned XP' in result.text
    client.post('/api/v1/auth/logout')
    client.post('/api/v1/auth/login',json={'email':'exchange@example.com','password':'Example-password-123!'})
    wallet=client.get('/api/v1/coins/wallet').json()
    assert wallet['available']==100 and wallet['xp']['bonus']==100 and wallet['xp']['claimable']==0
    assert exchange(client,'xp','bronze',10).status_code==409


def test_only_newly_earned_xp_is_claimed_and_coin_returns_keep_eligibility(account,db_factory):
    from uuid import UUID
    client,key=account
    with db_factory() as db:
        wallet=coins.locked_wallets(db,[UUID(key)])[UUID(key)]
        coins.entry(db,wallet,'challenge','quiz-win',balance=10,earned=10)
        db.commit()
    wallet=exchange(client,'xp','bronze',10).json()['wallet']
    assert wallet['available']==100 and wallet['xp']['claimable']==0 and wallet['xp']['bonus']==100
    assert wallet['coins']['bronze']==1 and wallet['earned']==10
    assert exchange(client,'xp','bronze',10).status_code==409
    wallet=exchange(client,'bronze','xp',1).json()['wallet']
    assert wallet['available']==110 and wallet['xp']['claimable']==10 and wallet['xp']['bonus']==100
    assert exchange(client,'xp','silver',100).status_code==409


def test_bonus_is_spent_first_but_lost_earned_xp_cannot_be_recreated_by_login(account,db_factory):
    from uuid import UUID
    client,key=account
    with db_factory() as db:
        wallet=coins.locked_wallets(db,[UUID(key)])[UUID(key)]
        coins.entry(db,wallet,'topic_xp','earned-20',balance=20,earned=20)
        coins.entry(db,wallet,'challenge','loss-50',balance=-50)
        assert (wallet.balance,wallet.claimable_xp)==(70,20)
        coins.entry(db,wallet,'challenge','loss-60',balance=-60)
        assert (wallet.balance,wallet.claimable_xp)==(10,10)
        coins.entry(db,wallet,'login_bonus','next-login',balance=100)
        db.commit()
    assert client.get('/api/v1/coins/wallet').json()['xp']['claimable']==10
    assert exchange(client,'xp','bronze',20).status_code==409
    assert exchange(client,'xp','bronze',10).status_code==200
    assert client.get('/api/v1/coins/wallet').json()['xp']['claimable']==0
