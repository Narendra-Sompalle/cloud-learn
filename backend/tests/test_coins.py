import hashlib
import hmac
import json
from datetime import datetime, timedelta, timezone
from uuid import UUID
import pytest
from fastapi import HTTPException, Response
from sqlalchemy import select, func
from app import models as m
from app.core.config import settings
from app.services import coins, quiz_challenges as service
from app.services.payments import process_razorpay_webhook
from app.api.routes import coins as routes
from app.schemas.quiz_challenges import ChallengeCreate
from test_quiz_challenges import bank, request_for, payload, COURSE, learner


def draft(db, actors, bank_id):
    first, second = [db.get(m.Learner, key) for key in actors[:2]]
    result = service.create(db, first, request_for(db, first, second, bank_id))
    return first, second, db.get(m.QuizChallenge, UUID(result['id']))


def test_repeated_wallet_reads_do_not_repeat_login_xp_or_count_it_as_earned(db_factory, bank):
    actors, _ = bank
    with db_factory() as db:
        for _ in range(4):
            wallet = coins.ensure_wallet(db, actors[0]); db.commit()
        assert (wallet.balance, wallet.earned, wallet.reserved) == (100, 0, 0)
        assert db.scalar(select(func.count()).select_from(m.CoinTransaction).where(m.CoinTransaction.learner_id == actors[0])) == 1
        assert coins.snapshot(db, actors[0])['level']['name'] == 'Bronze'


@pytest.mark.parametrize('correct_a,correct_b,balance_a,balance_b,earned_a,earned_b', [
    (True, True, 100, 100, 0, 0), (True, False, 150, 50, 50, 0),
    (False, True, 50, 150, 0, 50), (False, False, 50, 50, 0, 0),
])
def test_question_settlement_and_duplicate_submission(db_factory, bank, correct_a, correct_b, balance_a, balance_b, earned_a, earned_b):
    actors, bank_id = bank
    with db_factory() as db:
        first, second, row = draft(db, actors, bank_id)
        assert coins.ensure_wallet(db, first.id).reserved == 50
        pending = service.submit(db, first, row.id, payload(row, correct_a))
        assert pending['coins']['my_delta'] is None and pending['results'] is None
        service.decide(db, second, row.id, 'accept')
        result = service.submit(db, second, row.id, payload(row, correct_b))
        assert result['coins']['my_delta'] == balance_b - 100
        for key, balance, earned in [(first.id, balance_a, earned_a), (second.id, balance_b, earned_b)]:
            wallet = coins.ensure_wallet(db, key)
            assert (wallet.balance, wallet.earned, wallet.reserved) == (balance, earned, 0)
        before = db.scalar(select(func.count()).select_from(m.CoinTransaction))
        service.finish(db, service.owned_challenge(db, row.id, first.id), first.id)
        with pytest.raises(HTTPException): service.submit(db, second, row.id, payload(row))
        assert db.scalar(select(func.count()).select_from(m.CoinTransaction)) == before


def test_partial_wins_are_earned_even_when_total_challenge_is_tied(db_factory, bank):
    actors, bank_id = bank
    with db_factory() as db:
        first, second, row = draft(db, actors, bank_id)
        a, b = payload(row, False), payload(row, False)
        for index in [0, 1, 4]: a.answers[index].response = row.snapshot['questions'][index]['correct_response']
        for index in [1, 2, 4]: b.answers[index].response = row.snapshot['questions'][index]['correct_response']
        service.submit(db, first, row.id, a); service.decide(db, second, row.id, 'accept')
        assert service.submit(db, second, row.id, b)['results']['outcome'] == 'tie'
        for key in actors[:2]:
            wallet = coins.ensure_wallet(db, key)
            assert (wallet.balance, wallet.earned, wallet.reserved) == (90, 10, 0)


@pytest.mark.parametrize('ending', ['decline', 'expire_draft', 'expire_pending', 'expire_accepted', 'block'])
def test_unfinished_challenges_return_reserved_coins(db_factory, bank, ending):
    actors, bank_id = bank
    with db_factory() as db:
        first, second, row = draft(db, actors, bank_id)
        if ending != 'expire_draft': service.submit(db, first, row.id, payload(row))
        if ending == 'expire_accepted': service.decide(db, second, row.id, 'accept')
        if ending == 'decline': service.decide(db, second, row.id, 'decline')
        elif ending == 'block': service.set_block(db, second, row.id, True)
        else:
            row.expires_at = datetime.now(timezone.utc) - timedelta(seconds=1); db.commit()
            coins.snapshot(db, first.id); db.commit()
        for key in actors[:2]:
            wallet = coins.ensure_wallet(db, key)
            assert wallet.reserved == 0 and wallet.balance == 100
        assert db.get(m.ChallengeCoinStake, row.id).status == 'released'


def test_insufficient_recipient_funds_cannot_accept(db_factory, bank):
    actors, bank_id = bank
    with db_factory() as db:
        first, second, row = draft(db, actors, bank_id)
        service.submit(db, first, row.id, payload(row))
        coins.ensure_wallet(db, second.id).balance = 40; db.commit()
        with pytest.raises(HTTPException) as error: service.decide(db, second, row.id, 'accept')
        assert error.value.status_code == 409
        db.rollback()
        assert row.status == 'pending' and coins.ensure_wallet(db, second.id).reserved == 0
        assert coins.ensure_wallet(db, first.id).reserved == 50


def test_no_negative_wallet_or_overlapping_spend(db_factory, bank):
    actors, bank_id = bank
    with db_factory() as db:
        first = db.get(m.Learner, actors[0])
        targets = [learner(db, f'Opponent {i}') for i in range(3)]; db.commit()
        for target in targets[:2]: service.create(db, first, request_for(db, first, target, bank_id))
        with pytest.raises(HTTPException) as error: service.create(db, first, request_for(db, first, targets[2], bank_id))
        assert error.value.status_code == 409
        db.rollback()
        wallet = coins.ensure_wallet(db, first.id)
        assert wallet.balance == wallet.reserved == 100


@pytest.mark.parametrize('earned,expected', [(0,'Bronze'),(300,'Bronze'),(301,'Silver'),(500,'Silver'),
    (501,'Gold'),(700,'Gold'),(701,'Platinum'),(1001,'Emerald'),(1501,'Diamond'),
    (2501,'Master'),(4001,'Grandmaster'),(7001,'Champion')])
def test_level_boundaries(earned, expected):
    assert coins.level(earned)['name'] == expected


def test_repeating_gifts_are_not_created_by_purchases_and_issue_once(db_factory, bank):
    actors, _ = bank
    with db_factory() as db:
        wallet = coins.ensure_wallet(db, actors[0])
        coins.entry(db, wallet, 'purchase', 'test-purchase', balance=20000)
        assert db.scalar(select(func.count()).select_from(m.CoinReward)) == 0
        coins.entry(db, wallet, 'challenge', 'test-earn', earned=20010, balance=20010); db.commit()
        rewards = db.scalars(select(m.CoinReward).order_by(m.CoinReward.earned_threshold)).all()
        assert [r.earned_threshold for r in rewards] == [10000, 20000]
        admin = db.get(m.CloudpathUser, db.get(m.Learner, actors[2]).user_id)
        admin.is_admin = True; db.commit()
        routes.issue_reward(actors[0], 10000, routes.Gift(gift_name='Surprise voucher', voucher_code='SECRET-GIFT', instructions='Use once'), admin, db)
        assert coins.snapshot(db, actors[0])['rewards'][0]['voucher_code'] == 'SECRET-GIFT'
        assert coins.snapshot(db, actors[1])['rewards'] == []
        with pytest.raises(HTTPException) as twice:
            routes.issue_reward(actors[0], 10000, routes.Gift(gift_name='Again', voucher_code='SECOND'), admin, db)
        assert twice.value.status_code == 409
        public = routes.admin_rewards(Response(), 'issued', 30, 0, admin, db)
        assert 'SECRET-GIFT' not in json.dumps(public, default=str)


def test_leaderboard_ignores_purchases_honours_ties_and_course_access(db_factory, bank):
    actors, bank_id = bank
    with db_factory() as db:
        first, second, row = draft(db, actors, bank_id)
        service.submit(db, first, row.id, payload(row)); service.decide(db, second, row.id, 'accept')
        service.submit(db, second, row.id, payload(row, False))
        coins.entry(db, coins.ensure_wallet(db, second.id), 'purchase', 'rich-buyer', balance=20000); db.commit()
        board = coins.leaderboard(db, first, COURSE, 25, 0)
        assert board['my_rank'] == 1 and board['items'][0]['earned'] == 50
        sam = next(r for r in board['items'] if r['display_name'] == 'Sam')
        assert sam['rank'] == 2 and sam['earned'] == 0 and sam['level'] == 'Bronze'
        assert sam['recipient_token']
        serialized = json.dumps(board)
        assert not any(str(key) in serialized for key in actors)
        assert '@' not in serialized
        assert service.create(db, first, ChallengeCreate(course_id=COURSE, recipient_token=sam['recipient_token']))['status'] == 'draft'
        outsider = learner(db, 'Outside learner', enroll=False); db.commit()
        with pytest.raises(HTTPException): coins.leaderboard(db, outsider, COURSE, 25, 0)


def order(db, key):
    package = m.CoinPackage(package_id='coins-500', coins=500, amount_minor=3000, currency='INR', active=True)
    db.add(package); db.flush()
    row = m.CoinPurchase(learner_id=key, package_id=package.package_id, coins_granted=500,
        amount_minor=3000, currency='INR', payment_method='upi', provider_checkout_id='plink_coins', status='pending')
    db.add(row); db.commit()
    return row


def signed_event(db, row, event_id='coin-paid-1', event='payment_link.paid', **overrides):
    link = {'id':'plink_coins', 'reference_id':str(row.id), 'status':'paid', 'amount':3000, 'amount_paid':3000, 'currency':'INR'}
    payment = {'id':'pay_coins', 'amount':3000, 'currency':'INR', 'method':'upi', 'status':'captured'}
    link.update(overrides)
    body = {'event':event, 'payload':{'payment_link':{'entity':link},'payment':{'entity':payment}}}
    raw = json.dumps(body).encode()
    signature = hmac.new(settings.razorpay_webhook_secret.encode(), raw, hashlib.sha256).hexdigest()
    return process_razorpay_webhook(db, event_id, raw, signature)


@pytest.fixture
def payment_config(monkeypatch):
    monkeypatch.setattr(settings, 'payment_provider', 'razorpay')
    monkeypatch.setattr(settings, 'razorpay_webhook_secret', 'test-coins-secret')


def test_paid_coins_credit_once_and_do_not_advance_levels(db_factory, bank, payment_config):
    actors, _ = bank
    with db_factory() as db:
        row = order(db, actors[0])
        signed_event(db, row); signed_event(db, row); signed_event(db, row, event_id='second-paid-event')
        wallet = coins.ensure_wallet(db, actors[0])
        assert (wallet.balance, wallet.earned, wallet.reserved) == (600, 0, 0)
        assert db.scalar(select(func.count()).select_from(m.CoinTransaction).where(m.CoinTransaction.kind == 'purchase')) == 1


@pytest.mark.parametrize('change', [{'amount_paid':1}, {'currency':'USD'}, {'id':'wrong-link'}])
def test_invalid_payment_cannot_credit_coins(db_factory, bank, payment_config, change):
    actors, _ = bank
    with db_factory() as db:
        row = order(db, actors[0])
        with pytest.raises(HTTPException): signed_event(db, row, **change)
        db.rollback()
        assert row.status == 'pending' and coins.ensure_wallet(db, actors[0]).balance == 100


def test_refunds_do_not_overdraw_reserved_stakes_or_credit_twice(db_factory, bank, payment_config):
    actors, bank_id = bank
    with db_factory() as db:
        row = order(db, actors[0]); signed_event(db, row)
        wallet = coins.ensure_wallet(db, actors[0]); wallet.balance = 60; db.commit()
        first, second, challenge = draft(db, actors, bank_id)
        body = {'event':'refund.processed', 'payload':{'refund':{'entity':{'id':'rfnd_coin', 'payment_id':'pay_coins', 'amount':3000, 'status':'processed'}}}}
        raw = json.dumps(body).encode(); signature = hmac.new(settings.razorpay_webhook_secret.encode(), raw, hashlib.sha256).hexdigest()
        process_razorpay_webhook(db, 'refund-1', raw, signature)
        process_razorpay_webhook(db, 'refund-2', raw, signature)
        assert wallet.balance == wallet.reserved == 50 and wallet.refund_debt == 490
        challenge.expires_at = datetime.now(timezone.utc) - timedelta(seconds=1); db.commit()
        coins.snapshot(db, first.id); db.commit()
        assert wallet.balance == wallet.reserved == 0 and wallet.refund_debt == 440


def test_coin_api_auth_ownership_and_admin_permissions(db_factory, bank, monkeypatch):
    from fastapi.testclient import TestClient
    from app.main import create_app
    from app.database.session import get_db
    from app.services.auth import get_current_user
    actors, _ = bank
    monkeypatch.setattr(settings, 'public_writes_enabled', True)
    with db_factory() as db:
        first = db.get(m.Learner, actors[0]); second = db.get(m.Learner, actors[1])
        wallet = coins.ensure_wallet(db, first.id)
        coins.entry(db, wallet, 'challenge', 'test-earned-api', earned=10000, balance=10000); db.commit()
        reward = db.get(m.CoinReward, (first.id, 10000)); reward.voucher_code = 'PRIVATE-VOUCHER'; reward.gift_name = 'Private gift'; reward.status = 'issued'; db.commit()
        app = create_app()
        def session(): yield db
        app.dependency_overrides[get_db] = session
        with TestClient(app) as client:
            assert client.get('/api/v1/coins/wallet').status_code == 401
            current = [db.get(m.CloudpathUser, second.user_id)]
            app.dependency_overrides[get_current_user] = lambda: current[0]
            assert client.get('/api/v1/coins/admin/rewards').status_code == 403
            assert client.post(f'/api/v1/coins/admin/rewards/{first.id}/10000', json={'gift_name':'Hack', 'voucher_code':'HACK'}).status_code == 403
            mine = client.get('/api/v1/coins/wallet')
            assert mine.status_code == 200 and 'PRIVATE-VOUCHER' not in mine.text
            ledger = client.get('/api/v1/coins/transactions').json()
            assert all(item['kind'] != 'challenge' for item in ledger['items'])
            assert client.get('/api/v1/coins/leaderboard', params={'course_id':'not-enrolled'}).status_code == 403
            current[0] = db.get(m.CloudpathUser, first.user_id)
            assert 'PRIVATE-VOUCHER' in client.get('/api/v1/coins/wallet').text
            current[0].is_admin = True; db.commit()
            assert client.get('/api/v1/coins/admin/rewards').status_code == 200


@pytest.mark.parametrize('method', ['upi', 'debit_card'])
def test_checkout_uses_saved_coin_price_and_leaves_balance_unchanged(db_factory, bank, monkeypatch, method):
    import asyncio
    actors, _ = bank
    monkeypatch.setattr(settings, 'public_writes_enabled', True)
    monkeypatch.setattr(routes, 'configured_provider', lambda: True)
    with db_factory() as db:
        first = db.get(m.Learner, actors[0]); user = db.get(m.CloudpathUser, first.user_id)
        db.add(m.CoinPackage(package_id='coins-100', coins=100, amount_minor=1000, currency='INR', active=True)); db.commit()
        async def provider(purchase, email, name, product_name):
            assert purchase.learner_id == first.id and purchase.amount_minor == 1000
            assert purchase.coins_granted == 100 and product_name == 'challenge coins'
            return {'checkout_url':'https://rzp.io/test', 'provider_checkout_id':'plink_checkout'}
        monkeypatch.setattr(routes, 'create_provider_checkout', provider)
        result = asyncio.run(routes.checkout(routes.Checkout(package_id='coins-100', payment_method=method), first, user, db))
        assert result['checkout_url'] == 'https://rzp.io/test'
        assert coins.ensure_wallet(db, first.id).balance == 100
        assert db.scalar(select(m.CoinPurchase)).status == 'pending'
        from pydantic import ValidationError
        with pytest.raises(ValidationError): routes.Checkout(package_id='coins-100', payment_method='upi', coins=100000)


def test_coin_payment_bad_signature_is_rejected(db_factory, bank, payment_config):
    actors, _ = bank
    with db_factory() as db:
        row = order(db, actors[0])
        with pytest.raises(HTTPException) as invalid:
            process_razorpay_webhook(db, 'forged-event', json.dumps({'event':'payment_link.paid'}).encode(), 'invalid-signature')
        assert invalid.value.status_code == 401 and row.status == 'pending'
        assert coins.ensure_wallet(db, actors[0]).balance == 100


def test_legacy_challenges_never_get_retroactive_coin_transfers(db_factory, bank):
    actors, bank_id = bank
    with db_factory() as db:
        first, second, row = draft(db, actors, bank_id)
        wallet = coins.ensure_wallet(db, first.id); wallet.reserved = 0
        db.delete(db.get(m.ChallengeCoinStake, row.id)); db.commit()
        service.submit(db, first, row.id, payload(row)); service.decide(db, second, row.id, 'accept')
        result = service.submit(db, second, row.id, payload(row, False))
        assert 'coins' not in result
        assert coins.ensure_wallet(db, first.id).earned == 0 and coins.ensure_wallet(db, first.id).balance == 100
