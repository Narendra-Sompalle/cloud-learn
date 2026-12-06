"""Usage period and wallet accounting helpers."""
import uuid
from datetime import datetime, timezone
from fastapi import HTTPException
from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert
from sqlalchemy.orm import Session
from app import models as m
from app.core.config import settings
from app.models.ai_usage import DEFAULT_INCLUDED_TOKEN_LIMIT
from app.services.subscriptions import premium_expiry, require_premium

THRESHOLDS = (80, 90, 95, 100)
REVIEW_FEATURES = ("assessment_explanation", "challenge_explanation")
AVATAR_FEATURE = "cartoon_sprite"


def _premium_usage(db: Session, period):
    used = db.execute(select(
        m.AIUsageEvent.feature, func.count(), func.sum(m.AIUsageEvent.total_tokens),
    ).where(
        m.AIUsageEvent.usage_period_id == period.id,
        m.AIUsageEvent.feature.in_((*REVIEW_FEATURES, AVATAR_FEATURE)),
        m.AIUsageEvent.status.in_(("reserved", "succeeded")),
    ).group_by(m.AIUsageEvent.feature)).all()
    return (
        sum(tokens for feature, _, tokens in used if feature in REVIEW_FEATURES),
        sum(count for feature, count, _ in used if feature == AVATAR_FEATURE),
    )


def _insert_ignore(db: Session, model, values: dict, conflict_columns: list[str]):
    insert_fn = sqlite_insert if db.get_bind().dialect.name == "sqlite" else pg_insert
    return insert_fn(model).values(**values).on_conflict_do_nothing(index_elements=conflict_columns)


def current_period(db: Session, learner_id: uuid.UUID, lock: bool = False):
    now = datetime.now(timezone.utc)
    start = datetime(now.year, now.month, now.day, tzinfo=timezone.utc)
    end = datetime.fromtimestamp(start.timestamp() + 86400, tz=timezone.utc)
    stmt = select(m.AIUsagePeriod).where(m.AIUsagePeriod.learner_id == learner_id, m.AIUsagePeriod.period_start == start)
    if lock:
        stmt = stmt.with_for_update()
    period = db.scalar(stmt)
    if period is None:
        db.execute(_insert_ignore(db, m.AIUsagePeriod, {
            "id": uuid.uuid4(), "learner_id": learner_id, "period_start": start,
            "period_end": end, "included_token_limit": DEFAULT_INCLUDED_TOKEN_LIMIT,
            "included_tokens_used": 0,
        }, ["learner_id", "period_start"]))
        period = db.scalar(stmt)
    return period


def owned_learner(db: Session, user: m.CloudpathUser):
    learner = db.scalar(select(m.Learner).where(m.Learner.user_id == user.id))
    if learner is None:
        raise HTTPException(404, "Learner not found")
    return learner


def usage_snapshot(db: Session, learner_id: uuid.UUID):
    period = current_period(db, learner_id)
    expiry = premium_expiry(db, learner_id)
    review_used, avatars_used = _premium_usage(db, period) if expiry else (0, 0)
    wallet = db.get(m.AITokenWallet, learner_id)
    purchased = wallet.balance_tokens if wallet else 0
    limit = max(period.included_token_limit, settings.premium_lesson_tokens) if expiry else period.included_token_limit
    used = period.included_tokens_used
    remaining = max(0, limit - used)
    percent = min(100, round(used * 100 / limit)) if limit else 100
    reached = [t for t in THRESHOLDS if limit == 0 or used * 100 >= limit * t]
    # The included allowance is the hard daily cap. Purchased balances cannot
    # extend AI access past the daily limit.
    total = remaining
    if not settings.ai_generation_enabled:
        block_reason = "AI_GENERATION_DISABLED"
    elif not settings.public_writes_enabled:
        block_reason = "AI_WRITES_DISABLED"
    elif not settings.google_api_key:
        block_reason = "AI_PROVIDER_UNCONFIGURED"
    else:
        block_reason = None
    review_remaining = max(0, settings.premium_review_tokens - review_used) if expiry else 0
    avatars_remaining = max(0, settings.premium_daily_avatars - avatars_used) if expiry else 0
    return {
        "period_start": period.period_start, "period_end": period.period_end,
        "included_token_limit": limit, "included_tokens_used": used,
        "included_tokens_remaining": remaining, "purchased_tokens_remaining": purchased,
        "total_tokens_remaining": total, "included_usage_percent": percent,
        "ai_enabled": block_reason is None and total > 0,
        "active_alert_threshold": max(reached) if reached else None,
        "block_reason": block_reason or ("AI_TOKEN_LIMIT_REACHED" if not total else None),
        "available_top_ups": [],
        "premium_active": bool(expiry), "premium_expires_at": expiry,
        "review_tokens_remaining": review_remaining,
        "avatar_generations_remaining": avatars_remaining,
        "review_ai_enabled": bool(expiry and review_remaining and not block_reason),
        "avatar_ai_enabled": bool(expiry and avatars_remaining and not block_reason),
    }


def reserve_usage(
    db: Session, learner: m.Learner, feature: str, estimate: int,
    required_tokens: int = 1,
):
    """Reserve the available budget, allowing generation to shrink to fit it."""
    db.scalar(select(m.Learner).where(m.Learner.id == learner.id).with_for_update())
    period = current_period(db, learner.id, lock=True)
    premium_feature = feature in REVIEW_FEATURES or feature == AVATAR_FEATURE
    if premium_feature:
        require_premium(db, learner.id)
        review_used, avatars_used = _premium_usage(db, period)
        total_left = (estimate if avatars_used < settings.premium_daily_avatars else 0) if feature == AVATAR_FEATURE else settings.premium_review_tokens - review_used
    else:
        limit = max(period.included_token_limit, settings.premium_lesson_tokens) if premium_expiry(db, learner.id) else period.included_token_limit
        total_left = limit - period.included_tokens_used
    if total_left <= 0:
        raise HTTPException(403, {"code": "AI_TOKEN_LIMIT_REACHED", "message": "This AI feature has reached its daily allowance.", "details": {"period_end": period.period_end.isoformat(), "available_tokens": 0}})
    if total_left < required_tokens:
        raise HTTPException(403, {"code": "AI_REQUEST_EXCEEDS_REMAINING_BALANCE", "message": "The request context is larger than the remaining AI token balance.", "details": {"period_end": period.period_end.isoformat(), "available_tokens": total_left, "required_tokens": required_tokens}})
    reserved = min(max(1, estimate), total_left)
    if not premium_feature:
        period.included_tokens_used += reserved
    event = m.AIUsageEvent(learner_id=learner.id, usage_period_id=period.id, feature=feature,
        total_tokens=reserved, reserved_included_tokens=0 if premium_feature else reserved,
        charged_to="included", status="reserved", request_id=str(uuid.uuid4()))
    db.add(event)
    db.commit()
    db.refresh(event)
    return event


def settle_usage(db: Session, event: m.AIUsageEvent, input_tokens: int, output_tokens: int, model: str | None, success: bool):
    event = db.scalar(select(m.AIUsageEvent).where(m.AIUsageEvent.id == event.id).with_for_update())
    if event.status != "reserved":
        return
    period = db.scalar(select(m.AIUsagePeriod).where(m.AIUsagePeriod.id == event.usage_period_id).with_for_update())
    wallet = db.scalar(select(m.AITokenWallet).where(m.AITokenWallet.learner_id == event.learner_id).with_for_update())
    actual = max(0, input_tokens) + max(0, output_tokens) if success else 0
    # Reconcile the reservation to provider usage without letting an unexpectedly large
    # provider count overdraw the wallet. The event still records the actual count.
    included_charge = min(actual, event.reserved_included_tokens)
    purchased_charge = min(max(0, actual - event.reserved_included_tokens), event.reserved_purchased_tokens)
    included_refund = event.reserved_included_tokens - included_charge
    purchased_refund = event.reserved_purchased_tokens - purchased_charge
    period.included_tokens_used = max(0, period.included_tokens_used - included_refund)
    if wallet is not None and purchased_refund:
        wallet.balance_tokens += purchased_refund
        db.add(m.AITokenTransaction(learner_id=event.learner_id, transaction_type="refund", token_delta=purchased_refund, reference_type="usage", reference_id=str(event.id), idempotency_key=f"refund:{event.id}"))
    event.input_tokens = max(0, input_tokens)
    event.output_tokens = max(0, output_tokens)
    event.total_tokens = actual
    event.model = model
    event.status = "succeeded" if success else "failed"
    if event.feature not in (*REVIEW_FEATURES, AVATAR_FEATURE):
        limit = (max(period.included_token_limit, settings.premium_lesson_tokens)
                 if premium_expiry(db, event.learner_id) else period.included_token_limit)
    else:
        limit = 0
    for threshold in THRESHOLDS:
        if limit and period.included_tokens_used * 100 >= limit * threshold:
            db.execute(_insert_ignore(db, m.AIUsageAlert, {
                "id": uuid.uuid4(), "learner_id": event.learner_id,
                "usage_period_id": period.id, "threshold": threshold,
                "delivery_status": "pending",
            }, ["learner_id", "usage_period_id", "threshold"]))
    db.commit()
