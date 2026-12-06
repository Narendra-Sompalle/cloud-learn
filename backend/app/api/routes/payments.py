"""Premium subscription endpoints and Razorpay webhooks."""
import hashlib
import json
import re
import uuid
from datetime import datetime, timezone
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.concurrency import run_in_threadpool
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app import models as m
from app.core.config import settings
from app.database.session import get_db
from app.models.ai_usage import DEFAULT_INCLUDED_TOKEN_LIMIT
from app.services import razorpay_subscriptions
from app.services.auth import get_current_user, require_admin
from app.services.payments import verify_webhook_signature
from app.services.subscriptions import (
    PAID_STATUSES, as_utc, confirmed_subscription_payment,
)

router = APIRouter(tags=["payments"])


class PriceUpdate(BaseModel):
    amount_minor: int = Field(ge=100, le=10_000_000)


class SubscriptionCheckout(BaseModel):
    plan_code: Literal["monthly", "yearly"]


class SubscriptionVerification(BaseModel):
    razorpay_payment_id: str = Field(pattern=r"^pay_[A-Za-z0-9]{1,40}$")
    razorpay_subscription_id: str = Field(pattern=r"^sub_[A-Za-z0-9]{1,40}$")
    razorpay_signature: str = Field(pattern=r"^[a-f0-9]{64}$")


def _plan(db: Session, code: str, *, for_update: bool = False) -> m.SubscriptionPlan:
    query = select(m.SubscriptionPlan).where(m.SubscriptionPlan.code == code, m.SubscriptionPlan.active.is_(True))
    plan = db.scalar(query.with_for_update() if for_update else query)
    if not plan:
        raise HTTPException(422, "Subscription plan is unavailable")
    if not plan.amount_minor:
        raise HTTPException(409, "Subscription pricing has not been configured by an administrator")
    return plan


def _plan_view(plan: m.SubscriptionPlan) -> dict:
    return {"code": plan.code, "name": plan.name, "interval_months": plan.interval_months,
            "amount_minor": plan.amount_minor, "currency": plan.currency, "active": plan.active}


def _subscription_view(db: Session, sub: m.UserSubscription) -> dict:
    plan = db.get(m.SubscriptionPlan, sub.plan_id)
    now = datetime.now(timezone.utc)
    live, test = db.execute(select(
        confirmed_subscription_payment("live"), confirmed_subscription_payment("test"),
    ).select_from(m.UserSubscription).where(m.UserSubscription.id == sub.id)).one()
    payment_mode = "live" if live else "test" if test else None
    started_at = as_utc(sub.started_at) if payment_mode else None
    expires_at = as_utc(sub.expires_at) if live else None
    status = sub.status
    if not payment_mode and sub.started_at:
        status = "unverified"
    elif not payment_mode and status in {"active", "past_due"}:
        status = "pending" if sub.provider_subscription_id and not sub.cancel_at_period_end else "failed"
    return {"id": str(sub.id), "plan_code": plan.code if plan else None,
            "status": status, "payment_method": sub.payment_method, "provider": sub.provider,
            "payment_mode": payment_mode,
            "billing_amount_minor": sub.billing_amount_minor, "billing_currency": sub.billing_currency,
            "started_at": started_at, "expires_at": expires_at,
            "next_billing_at": as_utc(sub.next_billing_at),
            "cancel_at_period_end": sub.cancel_at_period_end,
            "premium_active": bool(started_at and expires_at and started_at <= now < expires_at and status in PAID_STATUSES)}


def _owned_subscription(db: Session, user_id: uuid.UUID, subscription_id: uuid.UUID, *, for_update: bool = False) -> m.UserSubscription:
    query = select(m.UserSubscription).where(m.UserSubscription.id == subscription_id, m.UserSubscription.user_id == user_id)
    sub = db.scalar(query.with_for_update() if for_update else query)
    if not sub:
        raise HTTPException(404, "Subscription not found")
    return sub


@router.get("/payments/plans")
def list_plans(db: Session = Depends(get_db)):
    rows = db.scalars(select(m.SubscriptionPlan).where(m.SubscriptionPlan.active.is_(True)).order_by(m.SubscriptionPlan.interval_months)).all()
    return {
        "plans": [_plan_view(row) for row in rows],
        "checkout_mode": razorpay_subscriptions.checkout_mode(),
        "allowances": {
            "free_reading_tokens": DEFAULT_INCLUDED_TOKEN_LIMIT,
            "premium_reading_tokens": max(DEFAULT_INCLUDED_TOKEN_LIMIT, settings.premium_lesson_tokens),
            "premium_review_tokens": settings.premium_review_tokens,
            "premium_cartoon_generations": settings.premium_daily_avatars,
        },
    }


@router.put("/admin/payments/plans/{plan_code}")
def update_plan_price(plan_code: Literal["monthly", "yearly"], payload: PriceUpdate,
                      db: Session = Depends(get_db), _admin: m.CloudpathUser = Depends(require_admin)):
    plan = db.scalar(select(m.SubscriptionPlan).where(m.SubscriptionPlan.code == plan_code).with_for_update())
    if not plan:
        raise HTTPException(404, "Plan not found")
    if plan.amount_minor != payload.amount_minor:
        plan.amount_minor = payload.amount_minor
        plan.razorpay_plan_id = None
        plan.razorpay_plan_key_id = None
    db.commit()
    return _plan_view(plan)


@router.post("/payments/subscriptions/create")
def create_subscription(payload: SubscriptionCheckout, db: Session = Depends(get_db), user: m.CloudpathUser = Depends(get_current_user)):
    mode = razorpay_subscriptions.checkout_mode()
    if mode is None:
        raise HTTPException(503, "Razorpay Subscriptions is not configured on this server")
    db.scalar(select(m.CloudpathUser.id).where(m.CloudpathUser.id == user.id).with_for_update())
    existing = db.execute(select(m.UserSubscription, confirmed_subscription_payment("live"),
        confirmed_subscription_payment(mode)).where(
        m.UserSubscription.user_id == user.id,
        m.UserSubscription.status.in_(["pending", "active", "past_due", "cancelled"]),
    ).order_by(m.UserSubscription.created_at.desc()).with_for_update(of=m.UserSubscription)).all()
    now = datetime.now(timezone.utc)
    if any(live and row.expires_at and as_utc(row.expires_at) > now for row, live, _ in existing):
        raise HTTPException(409, "A paid subscription already covers this account")
    plan = _plan(db, payload.plan_code, for_update=True)
    pending = next((row for row, _, confirmed in existing
        if row.provider == "razorpay" and row.provider_mode == mode and row.provider_subscription_id
        and not row.cancel_at_period_end and not confirmed and row.status in {"pending", "active", "past_due"}), None)
    if pending:
        if pending.plan_id != plan.id or pending.billing_amount_minor != plan.amount_minor:
            raise HTTPException(409, "Cancel the pending checkout to start a subscription with different terms")
        return razorpay_subscriptions.checkout_response(pending, user)
    if any((live or (row.provider == "razorpay" and row.provider_mode == mode and confirmed))
            and row.started_at and not row.cancel_at_period_end for row, live, confirmed in existing):
        raise HTTPException(409, "Manage the existing subscription before starting another")
    return razorpay_subscriptions.create(db, user, plan)


@router.post("/payments/subscriptions/{subscription_id}/verify")
def verify_subscription(subscription_id: uuid.UUID, payload: SubscriptionVerification,
                        db: Session = Depends(get_db), user: m.CloudpathUser = Depends(get_current_user)):
    sub = _owned_subscription(db, user.id, subscription_id, for_update=True)
    if (sub.provider != "razorpay" or payload.razorpay_subscription_id != sub.provider_subscription_id
            or not razorpay_subscriptions.valid_checkout_signature(
                sub.provider_subscription_id, payload.razorpay_payment_id, payload.razorpay_signature)):
        raise HTTPException(422, "Razorpay checkout verification failed")
    razorpay_subscriptions.reconcile(db, sub)
    db.commit()
    return _subscription_view(db, sub)


@router.post("/payments/subscriptions/{subscription_id}/sync")
def sync_subscription(subscription_id: uuid.UUID, db: Session = Depends(get_db), user: m.CloudpathUser = Depends(get_current_user)):
    sub = _owned_subscription(db, user.id, subscription_id, for_update=True)
    if sub.provider != "razorpay":
        raise HTTPException(409, "This subscription cannot be managed here")
    razorpay_subscriptions.reconcile(db, sub)
    db.commit()
    return _subscription_view(db, sub)


@router.get("/payments/subscriptions/me")
def my_subscription(db: Session = Depends(get_db), user: m.CloudpathUser = Depends(get_current_user)):
    rows = db.scalars(select(m.UserSubscription).where(m.UserSubscription.user_id == user.id).order_by(m.UserSubscription.created_at.desc()).limit(30)).all()
    history = [_subscription_view(db, row) for row in rows]
    current = next((item for item in history if item["premium_active"]), None)
    mode = razorpay_subscriptions.checkout_mode()
    if current is None and mode:
        current = next((item for row, item in zip(rows, history)
            if row.provider == "razorpay" and row.provider_mode == mode and not row.cancel_at_period_end
            and item["status"] in {"pending", "active", "past_due"}), None)
    return {"current": current, "history": history}


@router.get("/payments/subscriptions/{subscription_id}")
def subscription_status(subscription_id: uuid.UUID, db: Session = Depends(get_db), user: m.CloudpathUser = Depends(get_current_user)):
    sub = _owned_subscription(db, user.id, subscription_id)
    result = {"subscription": _subscription_view(db, sub), "provider_status": None}
    if sub.provider == "razorpay" and sub.provider_subscription_id and razorpay_subscriptions.configured():
        remote = razorpay_subscriptions.request("GET", f"/subscriptions/{sub.provider_subscription_id}")
        result["provider_status"] = remote.get("status")
    return result


@router.post("/payments/subscriptions/{subscription_id}/cancel")
def cancel_subscription(subscription_id: uuid.UUID, db: Session = Depends(get_db), user: m.CloudpathUser = Depends(get_current_user)):
    sub = _owned_subscription(db, user.id, subscription_id, for_update=True)
    if sub.provider != "razorpay":
        raise HTTPException(409, "This subscription cannot be managed here")
    if sub.cancel_at_period_end:
        return _subscription_view(db, sub)
    razorpay_subscriptions.reconcile(db, sub)
    if not sub.cancel_at_period_end:
        razorpay_subscriptions.cancel(sub)
        if not sub.started_at:
            sub.status = "cancelled"
        sub.cancel_at_period_end = True
        sub.cancelled_at = datetime.now(timezone.utc)
        sub.next_billing_at = None
    db.commit()
    return _subscription_view(db, sub)


_RAZORPAY_SUBSCRIPTION_EVENTS = {
    "subscription.authenticated", "subscription.activated", "subscription.charged", "subscription.pending",
    "subscription.halted", "subscription.paused", "subscription.resumed", "subscription.cancelled",
    "subscription.completed", "subscription.updated",
}


def _apply_razorpay_subscription_event(db: Session, event_id: str, event_type: str, data: dict):
    event_key = hashlib.sha256(f"razorpay:{event_id}".encode()).hexdigest()
    sub = db.scalar(select(m.UserSubscription).where(m.UserSubscription.provider == "razorpay",
        m.UserSubscription.provider_subscription_id == data["id"]).with_for_update())
    if not sub:
        return {"ok": True, "ignored": True}
    if db.scalar(select(m.PaymentWebhookEvent.id).where(m.PaymentWebhookEvent.provider_event_id == event_key)):
        return {"ok": True, "duplicate": True}
    razorpay_subscriptions.reconcile(db, sub)
    db.add(m.PaymentWebhookEvent(provider_event_id=event_key, event_type=event_type,
        payload={"subscription_id": data["id"]}, processed_at=datetime.now(timezone.utc)))
    db.commit()
    return {"ok": True}


@router.post("/webhooks/razorpay-subscriptions")
async def razorpay_subscription_webhook(request: Request, db: Session = Depends(get_db)):
    raw = await request.body()
    if not verify_webhook_signature(raw, request.headers.get("x-razorpay-signature")):
        raise HTTPException(401, "Invalid Razorpay webhook signature")
    event_id = request.headers.get("x-razorpay-event-id", "")
    try:
        event = json.loads(raw)
        event_type = event.get("event")
        if not event_id or len(event_id) > 255 or not isinstance(event_type, str):
            raise ValueError
        if event_type not in _RAZORPAY_SUBSCRIPTION_EVENTS:
            return {"ok": True, "ignored": True}
        subscription = event["payload"]["subscription"]["entity"]
        if not re.fullmatch(r"sub_[A-Za-z0-9]{1,40}", subscription["id"]):
            raise ValueError
    except (AttributeError, KeyError, TypeError, ValueError) as exc:
        raise HTTPException(400, "Invalid Razorpay subscription event") from exc
    return await run_in_threadpool(_apply_razorpay_subscription_event, db, event_id, event_type, subscription)
