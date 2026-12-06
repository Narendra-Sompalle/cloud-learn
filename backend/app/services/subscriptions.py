"""Small periodic subscription lifecycle maintenance tasks."""
from datetime import datetime, timezone

from fastapi import HTTPException
from sqlalchemy import or_, select, update
from sqlalchemy.orm import Session

from app.models.subscriptions import PaymentTransaction, UserSubscription
from app.models.learners import Learner


PAID_STATUSES = ("active", "past_due", "cancelled")


def confirmed_subscription_payment(mode: str = "live"):
    return select(PaymentTransaction.id).where(
        PaymentTransaction.subscription_id == UserSubscription.id,
        PaymentTransaction.user_id == UserSubscription.user_id,
        PaymentTransaction.plan_id == UserSubscription.plan_id,
        PaymentTransaction.status == "paid",
        PaymentTransaction.payment_mode == mode,
        PaymentTransaction.provider_payment_id != "",
        or_(UserSubscription.billing_amount_minor.is_(None),
            PaymentTransaction.amount_minor == UserSubscription.billing_amount_minor),
        or_(UserSubscription.billing_currency.is_(None),
            PaymentTransaction.currency == UserSubscription.billing_currency),
    ).correlate(UserSubscription).exists()


def has_confirmed_subscription_payment(db: Session, subscription_id, mode: str = "live") -> bool:
    return db.scalar(select(UserSubscription.id).where(
        UserSubscription.id == subscription_id, confirmed_subscription_payment(mode),
    )) is not None


def premium_expiry(db: Session, learner_id) -> datetime | None:
    now = datetime.now(timezone.utc)
    return as_utc(db.scalar(select(UserSubscription.expires_at).join(
        Learner, Learner.user_id == UserSubscription.user_id,
    ).where(
        Learner.id == learner_id, UserSubscription.status.in_(PAID_STATUSES),
        UserSubscription.started_at <= now, UserSubscription.expires_at > now,
        confirmed_subscription_payment(),
    ).order_by(UserSubscription.expires_at.desc()).limit(1)))


def require_premium(db: Session, learner_id) -> None:
    if premium_expiry(db, learner_id) is None:
        raise HTTPException(403, {
            "code": "PREMIUM_REQUIRED",
            "message": "This feature requires an active Premium subscription.",
        })


def as_utc(value: datetime | None) -> datetime | None:
    if value is None:
        return None
    return value.astimezone(timezone.utc) if value.tzinfo else value.replace(tzinfo=timezone.utc)


def expire_due_subscriptions(db: Session) -> int:
    result = db.execute(update(UserSubscription).where(
        UserSubscription.status.in_(["active", "past_due", "cancelled"]),
        or_(UserSubscription.provider != "razorpay", UserSubscription.cancel_at_period_end.is_(True)),
        UserSubscription.expires_at.is_not(None),
        UserSubscription.expires_at <= datetime.now(timezone.utc),
    ).values(status="expired"))
    return result.rowcount or 0
