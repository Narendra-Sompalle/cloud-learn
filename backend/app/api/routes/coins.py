from datetime import datetime, timedelta, timezone
from typing import Literal
from uuid import UUID
import hashlib
import re
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError
from fastapi import APIRouter, Depends, HTTPException, Query, Response
from pydantic import Field
from sqlalchemy import select, func
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session
from app import models as m
from app.database.session import get_db
from app.services.auth import require_admin
from app.api.routes.quiz_challenges import current_learner
from app.api.dependencies import write_enabled
from app.schemas.common import RequestModel
from app.services import coins, level_rewards

router = APIRouter(prefix='/api/v1/coins', tags=['challenge-coins'])


class Gift(RequestModel):
    gift_name: str = Field(min_length=1, max_length=160)
    voucher_code: str = Field(min_length=1, max_length=2000)
    instructions: str = Field(default='', max_length=4000)


class VoucherCreate(RequestModel):
    merchant_name: str = Field(min_length=1, max_length=120)
    code: str = Field(min_length=1, max_length=500)
    expiry_days: int | None = Field(default=None, ge=1)


class VoucherUpdate(RequestModel):
    merchant_name: str | None = Field(default=None, min_length=1, max_length=120)
    code: str | None = Field(default=None, min_length=1, max_length=500)
    expiry_days: int | None = Field(default=None, ge=1)


class ExpirySettings(RequestModel):
    default_expiry_days: int = Field(ge=1)


class ExpiryChange(RequestModel):
    expiry_days: int = Field(ge=1)


@router.get('/wallet')
def wallet(response: Response, actor=Depends(current_learner), db: Session = Depends(get_db)):
    response.headers['Cache-Control'] = 'no-store'
    result = coins.snapshot(db, actor.id)
    db.commit()
    return result


@router.get('/adventure/{path_id}')
def adventure_rewards(path_id: str, response: Response, actor=Depends(current_learner), db: Session = Depends(get_db)):
    response.headers['Cache-Control'] = 'no-store'
    return {'checkpoints': [{key: value for key, value in row.items() if key != '_key'}
                            for row in coins.adventure_checkpoints(db, actor.id, path_id)]}


@router.post('/adventure/{path_id}/{topic_id}/claim')
def claim_adventure_reward(path_id: str, topic_id: str, response: Response, actor=Depends(current_learner), db: Session = Depends(get_db)):
    write_enabled()
    response.headers['Cache-Control'] = 'no-store'
    result = coins.claim_adventure_checkpoint(db, actor.id, path_id, topic_id)
    db.commit()
    return result


@router.get('/transactions')
def transactions(response: Response, limit: int = Query(20, ge=1, le=100), offset: int = Query(0, ge=0), actor=Depends(current_learner), db: Session = Depends(get_db)):
    response.headers['Cache-Control'] = 'no-store'
    rows = db.scalars(select(m.CoinTransaction).where(m.CoinTransaction.learner_id == actor.id)
        .where(m.CoinTransaction.currency_version == 2, m.CoinTransaction.kind != 'currency_exchange')
        .order_by(m.CoinTransaction.created_at.desc(), m.CoinTransaction.id).offset(offset).limit(limit + 1)).all()
    return {'items': [{'id': str(r.id), 'kind': r.kind, 'balance_delta': r.balance_delta,
        'reserved_delta': r.reserved_delta, 'earned_delta': r.earned_delta, 'claimable_delta': r.claimable_delta, 'created_at': r.created_at,
        } for r in rows[:limit]],
        'next_offset': offset + limit if len(rows) > limit else None}


@router.post('/rewards/{reward_id}/reveal')
def reveal_level_reward(reward_id: UUID, response: Response, actor=Depends(current_learner), db: Session = Depends(get_db)):
    write_enabled()
    response.headers['Cache-Control'] = 'no-store'
    value = level_rewards.reveal(db, actor.id, reward_id)
    db.commit()
    return value


@router.get('/reward-notifications')
def reward_notifications(response: Response, actor=Depends(current_learner), db: Session = Depends(get_db),
                         unread_only: bool = False, limit: int = Query(50, ge=1, le=100)):
    response.headers['Cache-Control'] = 'no-store'
    now = datetime.now(timezone.utc)
    level_rewards.apply_due_expiries_and_reminders(db, learner_id=actor.id, now=now)
    query = select(m.RewardNotification, m.LevelReward).outerjoin(m.LevelReward,
        m.LevelReward.id == m.RewardNotification.reward_id).where(m.RewardNotification.learner_id == actor.id)
    if unread_only:
        query = query.where(m.RewardNotification.read_at.is_(None))
    rows = db.execute(query.order_by(m.RewardNotification.created_at.desc()).limit(limit)).all()
    items = []
    for notification, reward in rows:
        # Don't deliver a reminder to someone who returned after the voucher expired.
        if notification.kind == 'voucher_expiring' and reward and (
            not reward.expires_at
            or notification.deadline is None
            or level_rewards._aware(reward.expires_at) <= now
            or level_rewards._aware(notification.deadline) != level_rewards._aware(reward.expires_at)
        ):
            continue
        titles = {'reward_granted': f'{reward.zone} reward unlocked' if reward else 'Learning reward unlocked',
            'voucher_expiring': 'Your voucher expires soon',
            'voucher_expiry_changed': 'Your voucher expiry was updated',
            'voucher_replaced': 'Your voucher was replaced'}
        messages = {'reward_granted': 'A new level reward is waiting in your wallet.',
            'voucher_expiring': 'Reveal your voucher before its expiry deadline.',
            'voucher_expiry_changed': 'An admin updated the expiry date for your voucher.',
            'voucher_replaced': 'A replacement reward is waiting in your wallet. Please check its expiry date.'}
        items.append({'id': str(notification.id), 'reward_id': str(reward.id) if reward else None,
            'kind': notification.kind, 'title': titles[notification.kind],
            'message': messages[notification.kind], 'created_at': level_rewards._aware(notification.created_at).isoformat(),
            'read_at': level_rewards._aware(notification.read_at).isoformat() if notification.read_at else None,
            'deadline': level_rewards._aware(notification.deadline).isoformat() if notification.deadline else None})
    db.commit()
    return {'items': items, 'unread_count': sum(item['read_at'] is None for item in items)}


@router.post('/reward-notifications/{notification_id}/read')
def read_reward_notification(notification_id: UUID, actor=Depends(current_learner), db: Session = Depends(get_db)):
    write_enabled()
    row = db.scalar(select(m.RewardNotification).where(m.RewardNotification.id == notification_id,
        m.RewardNotification.learner_id == actor.id).with_for_update())
    if row is None:
        raise HTTPException(404, 'Notification not found')
    row.read_at = row.read_at or datetime.now(timezone.utc)
    db.commit()
    return {'read': True, 'read_at': row.read_at.isoformat()}


@router.get('/leaderboard')
def leaderboard(response: Response, course_id: str | None = Query(None, min_length=1, max_length=100), limit: int = Query(25, ge=1, le=50), offset: int = Query(0, ge=0, le=10000),
                period: Literal['daily', 'overall'] = 'overall', timezone_name: str = Query('UTC', alias='timezone', min_length=1, max_length=100),
                actor=Depends(current_learner), db: Session = Depends(get_db)):
    response.headers['Cache-Control'] = 'no-store'
    result = coins.leaderboard(db, actor, course_id, limit, offset, period, timezone_name)
    db.commit()
    return result


@router.get('/public-leaderboard')
def public_leaderboard(response: Response, limit: int = Query(20, ge=1, le=50),
                       timezone_name: str = Query('UTC', alias='timezone', min_length=1, max_length=100),
                       db: Session = Depends(get_db)):
    """Read-only daily XP ranking. Omits learner IDs, profile links and challenge tokens."""
    response.headers['Cache-Control'] = 'public, max-age=60'
    try:
        zone = ZoneInfo(timezone_name)
    except (ZoneInfoNotFoundError, ValueError):
        raise HTTPException(422, 'Choose a valid timezone')
    today = datetime.now(timezone.utc).astimezone(zone).date()
    start = datetime.combine(today, datetime.min.time(), zone).astimezone(timezone.utc)
    end = datetime.combine(today + timedelta(days=1), datetime.min.time(), zone).astimezone(timezone.utc)
    daily_earnings = select(m.CoinTransaction.learner_id,
        func.sum(m.CoinTransaction.earned_delta).label('earned'))\
        .where(m.CoinTransaction.currency_version == 2,
            m.CoinTransaction.created_at >= start, m.CoinTransaction.created_at < end)\
        .group_by(m.CoinTransaction.learner_id)\
        .having(func.sum(m.CoinTransaction.earned_delta) > 10).subquery()
    rows = db.execute(select(m.Learner.id, m.Learner.profile_key, m.Learner.is_demo,
            m.Learner.user_id, m.Learner.display_name, daily_earnings.c.earned,
            m.LearnerAppearance.appearance, m.LearnerAppearance.updated_at,
            func.dense_rank().over(order_by=daily_earnings.c.earned.desc()).label('rank'))
        .join(daily_earnings, daily_earnings.c.learner_id == m.Learner.id)
        .outerjoin(m.LearnerAppearance, m.LearnerAppearance.learner_id == m.Learner.id)
        .where(m.Learner.display_name.is_not(None), ~m.Learner.display_name.contains('@'),
               (m.Learner.user_id.is_not(None)) | m.Learner.is_demo.is_(True))
        .order_by(daily_earnings.c.earned.desc(), m.Learner.display_name).limit(limit)).all()
    return {'date': today.isoformat(), 'timezone': timezone_name,
        'items': [{'rank': row.rank, 'display_name': row.display_name[:80], 'earned': row.earned,
            'avatar_url': _public_avatar_url(row)} for row in rows]}


def _public_avatar_url(row):
    saved = row.appearance if isinstance(row.appearance, dict) else {}
    sprite = saved.get('ai_sprite')
    image = sprite.get('image') if saved.get('use_ai') and isinstance(sprite, dict) else saved.get('portrait_image')
    if row.is_demo or row.user_id is None or not row.profile_key or not isinstance(image, str):
        return None
    version = hashlib.sha256(row.updated_at.isoformat().encode()).hexdigest()[:12] if row.updated_at else '1'
    return f'/api/v1/learner-profiles/public/{row.profile_key}/avatar?v={version}'


@router.get('/admin/rewards')
def admin_rewards(response: Response, status: Literal['eligible', 'issued'] = 'eligible', limit: int = Query(30, ge=1, le=100), offset: int = Query(0, ge=0), admin=Depends(require_admin), db: Session = Depends(get_db)):
    response.headers['Cache-Control'] = 'no-store'
    rows = db.execute(select(m.CoinReward, m.Learner.display_name).join(m.Learner,
        m.Learner.id == m.CoinReward.learner_id).where(m.CoinReward.status == status)
        .order_by(m.CoinReward.created_at, m.CoinReward.learner_id, m.CoinReward.earned_threshold).offset(offset).limit(limit + 1)).all()
    return {'items': [{'learner_id': str(r.learner_id), 'display_name': name,
        'earned_threshold': r.earned_threshold, 'status': r.status, 'gift_name': r.gift_name,
        'issued_at': r.issued_at} for r, name in rows[:limit]], 'next_offset': offset + limit if len(rows) > limit else None}


@router.post('/admin/rewards/{learner_id}/{threshold}')
def issue_reward(learner_id: UUID, threshold: int, payload: Gift, admin=Depends(require_admin), db: Session = Depends(get_db)):
    write_enabled()
    row = db.scalar(select(m.CoinReward).where(m.CoinReward.learner_id == learner_id,
        m.CoinReward.earned_threshold == threshold).with_for_update())
    if row is None: raise HTTPException(404, 'Eligible reward not found')
    if row.status != 'eligible': raise HTTPException(409, 'This reward has already been issued')
    if not payload.gift_name.strip() or not payload.voucher_code.strip(): raise HTTPException(422, 'Gift and voucher are required')
    row.gift_name = payload.gift_name.strip(); row.voucher_code = payload.voucher_code.strip()
    row.instructions = payload.instructions.strip(); row.issued_by = admin.id
    row.status = 'issued'; row.issued_at = datetime.now(timezone.utc)
    db.commit()
    return {'issued': True}


@router.get('/admin/reward-settings')
def admin_reward_settings(admin=Depends(require_admin), db: Session = Depends(get_db)):
    row = db.get(m.RewardSetting, 'default_expiry_days')
    return {'default_expiry_days': row.value if row else level_rewards.DEFAULT_EXPIRY_DAYS,
        'minimum_expiry_days': level_rewards.MIN_EXPIRY_DAYS}


@router.put('/admin/reward-settings')
def update_reward_settings(payload: ExpirySettings, admin=Depends(require_admin), db: Session = Depends(get_db)):
    write_enabled()
    row = db.get(m.RewardSetting, 'default_expiry_days')
    if row is None:
        row = m.RewardSetting(key='default_expiry_days', value=payload.default_expiry_days, updated_by=admin.id)
        db.add(row)
    else:
        row.value = payload.default_expiry_days
        row.updated_by = admin.id
    db.add(m.RewardAudit(admin_id=admin.id, action='default_expiry_changed',
        details={'default_expiry_days': payload.default_expiry_days}))
    db.commit()
    return {'default_expiry_days': row.value, 'minimum_expiry_days': level_rewards.MIN_EXPIRY_DAYS}


@router.get('/admin/vouchers')
def admin_vouchers(response: Response, status: Literal['all', 'available', 'assigned', 'retired'] = 'all',
                   limit: int = Query(100, ge=1, le=500), offset: int = Query(0, ge=0),
                   admin=Depends(require_admin), db: Session = Depends(get_db)):
    response.headers['Cache-Control'] = 'no-store'
    query = select(m.RewardVoucher)
    if status != 'all':
        query = query.where(m.RewardVoucher.status == status)
    rows = db.scalars(query.order_by(m.RewardVoucher.created_at.desc(), m.RewardVoucher.id).offset(offset).limit(limit + 1)).all()
    items = [{'id': str(row.id), 'merchant_name': row.merchant_name, 'code': row.code,
        'expiry_days': row.expiry_days, 'status': row.status,
        'assigned_learner_id': str(row.assigned_learner_id) if row.assigned_learner_id else None,
        'assigned_at': row.assigned_at.isoformat() if row.assigned_at else None,
        'created_at': row.created_at.isoformat()} for row in rows[:limit]]
    return {'items': items, 'next_offset': offset + limit if len(rows) > limit else None}


@router.post('/admin/vouchers')
def add_voucher(payload: VoucherCreate, admin=Depends(require_admin), db: Session = Depends(get_db)):
    write_enabled()
    code = payload.code.strip()
    if not level_rewards.normalized_code(code):
        raise HTTPException(422, 'Voucher code cannot be blank')
    fingerprint = level_rewards.code_fingerprint(code)
    if db.scalar(select(m.RewardVoucher.id).where(m.RewardVoucher.code_fingerprint == fingerprint)):
        raise HTTPException(409, 'This voucher code already exists in inventory or history')
    config = db.get(m.RewardSetting, 'default_expiry_days')
    days = payload.expiry_days if payload.expiry_days is not None else (config.value if config else level_rewards.DEFAULT_EXPIRY_DAYS)
    merchant_name = payload.merchant_name.strip()
    if not merchant_name:
        raise HTTPException(422, 'Merchant name cannot be blank')
    voucher = m.RewardVoucher(merchant_name=merchant_name, code=code,
        code_fingerprint=fingerprint, expiry_days=days, created_by=admin.id)
    db.add(voucher)
    try:
        db.flush()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(409, 'This voucher code already exists in inventory or history') from exc
    db.add(m.RewardAudit(admin_id=admin.id, voucher_id=voucher.id,
        action='voucher_added', details={'merchant_name': voucher.merchant_name, 'expiry_days': days}))
    db.commit()
    return {'id': str(voucher.id), 'status': voucher.status}


@router.patch('/admin/vouchers/{voucher_id}')
def edit_voucher(voucher_id: UUID, payload: VoucherUpdate, admin=Depends(require_admin), db: Session = Depends(get_db)):
    write_enabled()
    voucher = db.scalar(select(m.RewardVoucher).where(m.RewardVoucher.id == voucher_id).with_for_update())
    if voucher is None:
        raise HTTPException(404, 'Voucher not found')
    if voucher.status != 'available':
        raise HTTPException(409, 'Only available vouchers can be edited')
    changes = {}
    if payload.merchant_name is not None:
        voucher.merchant_name = payload.merchant_name.strip()
        if not voucher.merchant_name:
            raise HTTPException(422, 'Merchant name cannot be blank')
        changes['merchant_name'] = voucher.merchant_name
    if payload.expiry_days is not None:
        voucher.expiry_days = payload.expiry_days
        changes['expiry_days'] = payload.expiry_days
    if payload.code is not None:
        code = payload.code.strip()
        if not level_rewards.normalized_code(code):
            raise HTTPException(422, 'Voucher code cannot be blank')
        fingerprint = level_rewards.code_fingerprint(code)
        duplicate = db.scalar(select(m.RewardVoucher.id).where(
            m.RewardVoucher.code_fingerprint == fingerprint, m.RewardVoucher.id != voucher.id))
        if duplicate:
            raise HTTPException(409, 'This voucher code already exists in inventory or history')
        voucher.code = code
        voucher.code_fingerprint = fingerprint
        changes['code_changed'] = True
    db.add(m.RewardAudit(admin_id=admin.id, voucher_id=voucher.id,
        action='voucher_edited', details=changes))
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(409, 'This voucher code already exists in inventory or history') from exc
    return {'updated': True}


@router.delete('/admin/vouchers/{voucher_id}')
def retire_voucher(voucher_id: UUID, admin=Depends(require_admin), db: Session = Depends(get_db)):
    write_enabled()
    voucher = db.scalar(select(m.RewardVoucher).where(m.RewardVoucher.id == voucher_id).with_for_update())
    if voucher is None:
        raise HTTPException(404, 'Voucher not found')
    if voucher.status != 'available':
        raise HTTPException(409, 'Only available vouchers can be removed from stock')
    voucher.status = 'retired'
    db.add(m.RewardAudit(admin_id=admin.id, voucher_id=voucher.id,
        action='voucher_retired', details={'reason': 'admin_removed_from_stock'}))
    db.commit()
    return {'retired': True}


@router.get('/admin/level-rewards')
def admin_level_rewards(response: Response, limit: int = Query(100, ge=1, le=500), offset: int = Query(0, ge=0),
                        admin=Depends(require_admin), db: Session = Depends(get_db)):
    response.headers['Cache-Control'] = 'no-store'
    rows = db.execute(select(m.LevelReward, m.Learner.display_name).outerjoin(m.Learner,
        m.Learner.id == m.LevelReward.learner_id).order_by(m.LevelReward.created_at.desc())
        .offset(offset).limit(limit + 1)).all()
    items = []
    for reward, display_name in rows[:limit]:
        item = level_rewards.reward_view(reward, reveal_code=True)
        item['display_name'] = display_name or 'Deleted account'
        items.append(item)
    return {'items': items, 'next_offset': offset + limit if len(rows) > limit else None}


@router.put('/admin/level-rewards/{reward_id}/expiry')
def admin_change_reward_expiry(reward_id: UUID, payload: ExpiryChange,
                               admin=Depends(require_admin), db: Session = Depends(get_db)):
    write_enabled()
    reward = db.scalar(select(m.LevelReward).where(m.LevelReward.id == reward_id).with_for_update())
    if reward is None or reward.outcome != 'voucher' or reward.learner_id is None:
        raise HTTPException(404, 'Active voucher reward not found')
    if reward.expires_at is None or level_rewards._aware(reward.expires_at) <= datetime.now(timezone.utc):
        raise HTTPException(409, 'Expired vouchers cannot be reactivated')
    result = level_rewards.notify_expiry_change(db, reward, admin.id, payload.expiry_days)
    db.commit()
    return result


@router.post('/admin/level-rewards/{reward_id}/revoke')
def admin_revoke_level_reward(reward_id: UUID, admin=Depends(require_admin), db: Session = Depends(get_db)):
    """Retire a bad code; allocate one replacement from stock or grant 100 XP."""
    write_enabled()
    reward = db.scalar(select(m.LevelReward).where(m.LevelReward.id == reward_id).with_for_update())
    if reward is None or reward.outcome != 'voucher' or reward.learner_id is None:
        raise HTTPException(404, 'Active voucher reward not found')
    wallet = coins.locked_wallets(db, [reward.learner_id])[reward.learner_id]
    old_voucher = db.get(m.RewardVoucher, reward.voucher_id) if reward.voucher_id else None
    if old_voucher:
        old_voucher.status = 'retired'
    inventory = db.scalar(select(m.RewardVoucher).where(m.RewardVoucher.status == 'available')
        .order_by(func.random()).with_for_update(skip_locked=True))
    prior = {'merchant_name': reward.merchant_name, 'code_fingerprint': old_voucher.code_fingerprint if old_voucher else None}
    if inventory:
        now = datetime.now(timezone.utc)
        inventory.status = 'assigned'
        inventory.assigned_learner_id = reward.learner_id
        inventory.assigned_at = now
        reward.voucher_id = inventory.id
        reward.merchant_name = inventory.merchant_name
        reward.voucher_code = inventory.code
        reward.voucher_instructions = ''
        reward.assigned_at = now
        reward.expires_at = now + timedelta(days=inventory.expiry_days)
        reward.revealed_at = None
        reward.reminder_sent_for = None
        db.add(m.RewardAudit(admin_id=admin.id, voucher_id=old_voucher.id if old_voucher else None,
            reward_id=reward.id, action='voucher_replaced', details={**prior, 'replacement_voucher_id': str(inventory.id)}))
    else:
        reward.outcome = 'xp'
        reward.voucher_id = None
        reward.merchant_name = None
        reward.voucher_code = None
        reward.voucher_instructions = None
        reward.xp_amount = level_rewards.FALLBACK_XP
        reward.expires_at = None
        reward.revealed_at = None
        coins.entry(db, wallet, 'level_reward_replacement_xp',
            f'level-reward-replacement:{reward.id}', balance=level_rewards.FALLBACK_XP,
            earned=level_rewards.FALLBACK_XP, claimable=level_rewards.FALLBACK_XP)
        db.add(m.RewardAudit(admin_id=admin.id, voucher_id=old_voucher.id if old_voucher else None,
            reward_id=reward.id, action='voucher_replaced_with_xp', details={**prior, 'xp_amount': 100}))
    level_rewards._notify_once(db, reward.learner_id, reward.id, 'voucher_replaced')
    db.commit()
    return {'replaced': True, 'outcome': reward.outcome,
        'replacement': level_rewards.reward_view(reward, reveal_code=True)}
