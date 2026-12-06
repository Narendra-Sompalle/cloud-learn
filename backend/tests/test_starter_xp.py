"""An account gets its initial allowance once, independently of login sessions."""
from uuid import UUID
from sqlalchemy import select, func
from app import models as m
from app.services import coins, social_auth
from app.services.auth import issue_session
from app.services.xp import starter_reward
from test_currency_exchange import account


def test_spent_starter_xp_is_never_refilled_by_login_refresh_or_failed_login(account, db_factory):
    client, learner_id = account
    with db_factory() as db:
        wallet = coins.locked_wallets(db, [UUID(learner_id)])[UUID(learner_id)]
        coins.entry(db, wallet, 'challenge', 'spent-starter', balance=-100)
        db.commit()
    for _ in range(3):
        assert client.post('/api/v1/auth/logout').status_code == 200
        assert client.post('/api/v1/auth/login', json={'email': 'exchange@example.com', 'password': 'wrong-password-123!'}).status_code == 401
        assert client.post('/api/v1/auth/login', json={'email': 'exchange@example.com', 'password': 'Example-password-123!'}).status_code == 200
        assert client.get('/api/v1/auth/me').status_code == 200
        wallet = client.get('/api/v1/coins/wallet').json()
        assert (wallet['balance'], wallet['xp']['bonus'], wallet['xp']['claimable'], wallet['earned']) == (0, 0, 0, 0)
        assert wallet['xp']['starter_bonus'] == 100 and wallet['xp']['login_bonus'] == 0
    with db_factory() as db:
        grants = db.scalars(select(m.CoinTransaction).where(m.CoinTransaction.kind == 'signup_bonus')).all()
        assert len(grants) == 1 and grants[0].balance_delta == 100 and grants[0].claimable_delta == 0


def test_social_signup_and_later_sessions_share_the_same_lifetime_allowance(db_factory):
    identity = social_auth.Identity('stable-google-subject', 'starter-social@example.test', 'Social Learner')
    with db_factory() as db:
        user = social_auth.resolve_user(db, 'google', identity)
        issue_session(db, user)
        learner = db.scalar(select(m.Learner).where(m.Learner.user_id == user.id))
        assert coins.ensure_wallet(db, learner.id).balance == 100
        coins.entry(db, coins.locked_wallets(db, [learner.id])[learner.id], 'challenge', 'spent-social-starter', balance=-100)
        db.commit()
        for _ in range(3):
            same_user = social_auth.resolve_user(db, 'google', identity)
            assert same_user.id == user.id
            issue_session(db, same_user)
            db.commit()
        assert coins.snapshot(db, learner.id)['balance'] == 0
        assert db.scalar(select(func.count()).select_from(m.CoinTransaction).where(m.CoinTransaction.kind == 'signup_bonus')) == 1


def test_legacy_fresh_start_receipt_counts_as_starter_even_after_spending(db_factory):
    with db_factory() as db:
        user = m.CloudpathUser(email='legacy-starter@example.test', password_hash='unused')
        db.add(user); db.flush()
        learner = m.Learner(user_id=user.id, display_name='Existing Learner')
        db.add(learner); db.flush()
        wallet = coins.locked_wallets(db, [learner.id])[learner.id]
        coins.entry(db, wallet, 'fresh_start', 'old-initial-allowance', balance=100)
        coins.entry(db, wallet, 'challenge', 'spent-old-allowance', balance=-100)
        assert starter_reward(db, user) == 0
        assert wallet.balance == 0
        assert db.scalar(select(func.count()).select_from(m.CoinTransaction).where(m.CoinTransaction.kind == 'signup_bonus')) == 0
