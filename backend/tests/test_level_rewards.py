from datetime import datetime, timedelta, timezone

import pytest
from fastapi import HTTPException
from sqlalchemy import select

from app import models as m
from app.services import coins, level_rewards
from test_quiz_challenges import bank


def test_zone_boundaries_and_unlimited_diamond_levels():
    assert [level_rewards.zone_for(level) for level in (1, 7, 8, 14, 15, 20, 21, 29, 30, 49, 50, 500)] == [
        'Starter', 'Starter', 'Bronze', 'Bronze', 'Silver', 'Silver',
        'Gold', 'Gold', 'Platinum', 'Platinum', 'Diamond', 'Diamond']
    assert [level_rewards.level_number(xp) for xp in (0, 499, 500, 3500, 7500)] == [1, 1, 2, 8, 16]


def test_first_milestone_without_stock_grants_spendable_xp_once(db_factory, bank):
    actors, _ = bank
    with db_factory() as db:
        wallet = coins.ensure_wallet(db, actors[0])
        coins.entry(db, wallet, 'learning', 'level-test-3500', balance=3500, earned=3500)
        db.commit()

        wallet = db.get(m.CoinWallet, actors[0])
        assert wallet.earned == 3600
        assert wallet.balance == 3700  # 100 opening XP plus 3,500 earned and 100 fallback XP.
        reward = db.scalar(select(m.LevelReward).where(m.LevelReward.learner_id == actors[0]))
        assert (reward.level, reward.zone, reward.outcome, reward.xp_amount) == (8, 'Bronze', 'xp', 100)

        wallet = coins.ensure_wallet(db, actors[0])
        coins.entry(db, wallet, 'learning', 'level-test-retry', balance=0, earned=0)
        db.commit()
        assert db.scalar(select(m.LevelReward.id).where(m.LevelReward.learner_id == actors[0])) == reward.id


def test_level_jump_processes_skipped_rewards_and_fallback_xp_cascade_once(db_factory, bank):
    actors, _ = bank
    with db_factory() as db:
        wallet = coins.ensure_wallet(db, actors[0])
        coins.entry(db, wallet, 'learning', 'level-test-jump', balance=7500, earned=7500)
        db.commit()

        rewards = db.scalars(select(m.LevelReward).where(m.LevelReward.learner_id == actors[0])
            .order_by(m.LevelReward.level)).all()
        assert [row.level for row in rewards] == list(range(8, 19))
        assert all(row.outcome == 'xp' and row.xp_amount == 100 for row in rewards)
        assert coins.ensure_wallet(db, actors[0]).earned == 8600


def test_voucher_assignment_scratch_reveal_and_expiry_are_permanent(db_factory, bank):
    actors, _ = bank
    with db_factory() as db:
        wallet = coins.ensure_wallet(db, actors[0])
        voucher = m.RewardVoucher(merchant_name='Cafe', code='UNIQUE-42',
            code_fingerprint=level_rewards.code_fingerprint('UNIQUE-42'), expiry_days=1, status='available')
        db.add(voucher)
        db.flush()
        coins.entry(db, wallet, 'learning', 'voucher-test-3500', balance=3500, earned=3500)
        db.commit()

        reward = db.scalar(select(m.LevelReward).where(m.LevelReward.learner_id == actors[0]))
        assert reward.outcome == 'voucher'
        assert db.get(m.RewardVoucher, voucher.id).status == 'assigned'
        assert level_rewards.reward_view(reward)['voucher_code'] is None

        shown = level_rewards.reveal(db, actors[0], reward.id)
        db.commit()
        assert shown['voucher_code'] == 'UNIQUE-42'
        assert db.get(m.RewardVoucher, voucher.id).status == 'retired'
        assert level_rewards.reward_view(reward, reveal_code=True)['voucher_code'] == 'UNIQUE-42'

        expired_view = level_rewards.reward_view(reward, reveal_code=True,
            now=reward.expires_at + timedelta(seconds=1))
        assert expired_view['expired'] is True
        assert expired_view['voucher_code'] == 'UNIQUE-42'
        assert db.get(m.RewardVoucher, voucher.id).status == 'retired'


def test_expiry_reminder_is_once_per_deadline_and_expired_codes_retire(db_factory, bank):
    actors, _ = bank
    with db_factory() as db:
        now = datetime(2026, 11, 19, tzinfo=timezone.utc)
        voucher = m.RewardVoucher(merchant_name='Cafe', code='REMIND-42',
            code_fingerprint=level_rewards.code_fingerprint('REMIND-42'), expiry_days=1, status='assigned',
            assigned_learner_id=actors[0], assigned_at=now)
        db.add(voucher)
        db.flush()
        reward = m.LevelReward(learner_id=actors[0], level=8, zone='Bronze', outcome='voucher',
            voucher_id=voucher.id, merchant_name='Cafe', voucher_code='REMIND-42', assigned_at=now,
            expires_at=now + timedelta(days=1), rule_version=1)
        db.add(reward)
        db.commit()

        level_rewards.apply_due_expiries_and_reminders(db, learner_id=actors[0], now=now)
        db.commit()
        level_rewards.apply_due_expiries_and_reminders(db, learner_id=actors[0], now=now)
        db.commit()
        reminders = db.scalars(select(m.RewardNotification).where(
            m.RewardNotification.reward_id == reward.id,
            m.RewardNotification.kind == 'voucher_expiring')).all()
        assert len(reminders) == 1

        level_rewards.apply_due_expiries_and_reminders(db, learner_id=actors[0],
            now=reward.expires_at + timedelta(seconds=1))
        db.commit()
        assert db.get(m.RewardVoucher, voucher.id).status == 'retired'
