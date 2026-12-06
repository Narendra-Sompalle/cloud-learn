"""Level-up voucher assignment, expiry, reminders, and audited admin actions."""
import hashlib
import re
from datetime import datetime, timedelta, timezone

from fastapi import HTTPException
from sqlalchemy import select, func, or_, and_

from app import models as m

RULE_VERSION = 1
MIN_EXPIRY_DAYS = 1
DEFAULT_EXPIRY_DAYS = 10
FALLBACK_XP = 100


def now_utc():
    return datetime.now(timezone.utc)


def level_number(earned_xp: int) -> int:
    return max(1, int(earned_xp or 0) // 500 + 1)


def zone_for(level: int) -> str:
    if level >= 50:
        return 'Diamond'
    if level >= 30:
        return 'Platinum'
    if level >= 21:
        return 'Gold'
    if level >= 15:
        return 'Silver'
    if level >= 8:
        return 'Bronze'
    return 'Starter'


def normalized_code(code: str) -> str:
    return re.sub(r'\s+', '', code).casefold()


def code_fingerprint(code: str) -> str:
    return hashlib.sha256(normalized_code(code).encode('utf-8')).hexdigest()


def _notify_once(db, learner_id, reward_id, kind, deadline=None):
    query = select(m.RewardNotification.id).where(
        m.RewardNotification.reward_id == reward_id,
        m.RewardNotification.kind == kind)
    query = query.where(m.RewardNotification.deadline.is_(None) if deadline is None else m.RewardNotification.deadline == deadline)
    if db.scalar(query) is None:
        db.add(m.RewardNotification(learner_id=learner_id, reward_id=reward_id,
            kind=kind, deadline=deadline))
        db.flush()


def process_level_ups(db, wallet, previous_earned: int):
    """Create one immutable reward per new level; XP fallback can cross more levels."""
    cursor = db.get(m.LevelRewardCursor, wallet.learner_id)
    if cursor is None:
        cursor = m.LevelRewardCursor(learner_id=wallet.learner_id,
            processed_level=level_number(previous_earned))
        db.add(cursor)
        db.flush()

    while cursor.processed_level < level_number(wallet.earned):
        target = cursor.processed_level + 1
        cursor.processed_level = target
        if target < 8:
            continue
        now = now_utc()
        voucher = db.scalar(select(m.RewardVoucher).where(
            m.RewardVoucher.status == 'available').order_by(func.random())
            .with_for_update(skip_locked=True))
        reward = m.LevelReward(learner_id=wallet.learner_id, level=target,
            zone=zone_for(target), outcome='voucher' if voucher else 'xp',
            xp_amount=0 if voucher else FALLBACK_XP, assigned_at=now,
            rule_version=RULE_VERSION)
        if voucher:
            expiry_days = max(MIN_EXPIRY_DAYS, int(voucher.expiry_days or DEFAULT_EXPIRY_DAYS))
            deadline = now + timedelta(days=expiry_days)
            voucher.status = 'assigned'
            voucher.assigned_learner_id = wallet.learner_id
            voucher.assigned_at = now
            reward.voucher_id = voucher.id
            reward.merchant_name = voucher.merchant_name
            reward.voucher_code = voucher.code
            reward.voucher_instructions = (
                'QA demo voucher only; it is not redeemable for real goods or services.'
                if 'TEST ONLY' in (voucher.merchant_name or '').upper() else ''
            )
            reward.expires_at = deadline
        db.add(reward)
        db.flush()
        _notify_once(db, wallet.learner_id, reward.id, 'reward_granted')
        if voucher is None:
            from app.services import coins
            coins.entry(db, wallet, 'level_reward_xp',
                f'level-reward:{wallet.learner_id}:{target}', balance=FALLBACK_XP,
                earned=FALLBACK_XP, claimable=FALLBACK_XP, process_levels=False)


def apply_due_expiries_and_reminders(db, learner_id=None, now=None, limit=500):
    # SQLite drops timezone metadata from DateTime(timezone=True) values, while
    # PostgreSQL returns aware UTC timestamps. Normalize both sides so the same
    # service logic behaves consistently in tests and production.
    now = _aware(now or now_utc())
    # Only revisit expired inventory records until they are retired, and only
    # revisit live vouchers when a reminder is due. This keeps old history from
    # filling the bounded worker batch and starving newer vouchers.
    reminder_due = and_(m.LevelReward.expires_at > now,
        m.LevelReward.revealed_at.is_(None),
        or_(m.LevelReward.reminder_sent_for.is_(None),
            m.LevelReward.reminder_sent_for != m.LevelReward.expires_at),
        m.LevelReward.expires_at <= now + timedelta(hours=24))
    expiry_due = and_(m.LevelReward.expires_at <= now,
        or_(m.RewardVoucher.id.is_(None), m.RewardVoucher.status != 'retired'))
    query = select(m.LevelReward).outerjoin(m.RewardVoucher,
        m.RewardVoucher.id == m.LevelReward.voucher_id).where(
        m.LevelReward.outcome == 'voucher', m.LevelReward.expires_at.is_not(None),
        or_(expiry_due, reminder_due)).order_by(m.LevelReward.expires_at).limit(limit)
    if learner_id is not None:
        query = query.where(m.LevelReward.learner_id == learner_id)
    # The query outer-joins voucher status, so PostgreSQL must be told to lock
    # only the non-nullable reward rows (locking the nullable side is invalid).
    rows = db.scalars(query.with_for_update(skip_locked=True, of=m.LevelReward)).all()
    for reward in rows:
        deadline = _aware(reward.expires_at)
        if deadline <= now:
            voucher = db.get(m.RewardVoucher, reward.voucher_id) if reward.voucher_id else None
            if voucher and voucher.status != 'retired':
                voucher.status = 'retired'
            continue
        reminder_at = deadline - timedelta(hours=24)
        if reward.revealed_at is None and now >= reminder_at and reward.reminder_sent_for != reward.expires_at:
            _notify_once(db, reward.learner_id, reward.id, 'voucher_expiring', reward.expires_at)
            reward.reminder_sent_for = reward.expires_at
    db.flush()


def _aware(value):
    return value.replace(tzinfo=timezone.utc) if value.tzinfo is None else value.astimezone(timezone.utc)


def reward_view(row, reveal_code=False, now=None):
    now = _aware(now or now_utc())
    expired = bool(row.expires_at and _aware(row.expires_at) <= now)
    return {'id': str(row.id), 'level': row.level, 'zone': row.zone,
        'outcome': row.outcome, 'xp_amount': row.xp_amount,
        'merchant_name': row.merchant_name,
        'voucher_code': row.voucher_code if reveal_code and row.revealed_at else None,
        'voucher_instructions': row.voucher_instructions if row.revealed_at else None,
        'assigned_at': _aware(row.assigned_at).isoformat(),
        'expires_at': _aware(row.expires_at).isoformat() if row.expires_at else None,
        'revealed_at': _aware(row.revealed_at).isoformat() if row.revealed_at else None,
        'expired': expired, 'can_reveal': bool(row.outcome == 'voucher' and not row.revealed_at and not expired)}


def reveal(db, learner_id, reward_id, now=None):
    now = _aware(now or now_utc())
    reward = db.scalar(select(m.LevelReward).where(m.LevelReward.id == reward_id,
        m.LevelReward.learner_id == learner_id).with_for_update())
    if reward is None:
        raise HTTPException(404, 'Voucher reward not found')
    if reward.outcome != 'voucher':
        raise HTTPException(409, 'This level reward is XP, not a voucher')
    if _aware(reward.expires_at) <= now:
        apply_due_expiries_and_reminders(db, learner_id=learner_id, now=now)
        raise HTTPException(410, 'This voucher has expired')
    if reward.revealed_at is None:
        reward.revealed_at = now
        voucher = db.get(m.RewardVoucher, reward.voucher_id) if reward.voucher_id else None
        if voucher:
            voucher.status = 'retired'
        db.add(m.RewardAudit(action='revealed', voucher_id=reward.voucher_id,
            reward_id=reward.id, details={'learner_id': str(learner_id)}))
    db.flush()
    return reward_view(reward, reveal_code=True, now=now)


def notify_expiry_change(db, reward, admin_id, expiry_days):
    if expiry_days < MIN_EXPIRY_DAYS:
        raise HTTPException(422, 'Voucher expiry must be at least 1 day from now')
    old_deadline = reward.expires_at
    new_deadline = now_utc() + timedelta(days=expiry_days)
    reward.expires_at = new_deadline
    reward.reminder_sent_for = None
    db.add(m.RewardAudit(admin_id=admin_id, voucher_id=reward.voucher_id,
        reward_id=reward.id, action='expiry_changed', details={
            'old_deadline': _aware(old_deadline).isoformat() if old_deadline else None,
            'new_deadline': new_deadline.isoformat(), 'expiry_days': expiry_days}))
    _notify_once(db, reward.learner_id, reward.id, 'voucher_expiry_changed', new_deadline)
    db.flush()
    return reward_view(reward)


def sweep_expiries(factory):
    with factory() as db:
        apply_due_expiries_and_reminders(db)
        db.commit()
