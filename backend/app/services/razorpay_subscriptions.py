"""Razorpay recurring billing and reconciliation of paid subscription invoices."""
import hashlib
import hmac
import re
from datetime import datetime, timedelta, timezone

import httpx
from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from app import models as m
from app.core.config import settings
from app.services.subscriptions import as_utc, has_confirmed_subscription_payment


def checkout_mode() -> str | None:
    key_id = settings.razorpay_key_id
    if settings.payment_provider != "razorpay" or not key_id or not settings.razorpay_key_secret:
        return None
    if key_id.startswith("rzp_live_"):
        return "live"
    if key_id.startswith("rzp_test_"):
        return "test"
    return None


def configured() -> bool:
    return checkout_mode() is not None


def request(method: str, path: str, *, body: dict | None = None, params: dict | None = None) -> dict:
    if not configured():
        raise HTTPException(503, "Razorpay Subscriptions is not configured on this server")
    try:
        response = httpx.request(method, settings.razorpay_api_base_url.rstrip('/') + path,
            auth=(settings.razorpay_key_id, settings.razorpay_key_secret), json=body, params=params, timeout=15)
        response.raise_for_status()
        result = response.json()
        if isinstance(result, dict):
            return result
    except httpx.HTTPStatusError as exc:
        if exc.response.status_code in {401, 403}:
            raise HTTPException(502, "Razorpay rejected the request. Check the API keys and Subscriptions access.") from exc
    except (httpx.RequestError, ValueError):
        pass
    raise HTTPException(502, "Razorpay could not complete the subscription request. Try again shortly.")


def _provider_id(value, prefix: str) -> bool:
    return isinstance(value, str) and re.fullmatch(prefix + r"_[A-Za-z0-9]{1,40}", value) is not None


def timestamp(value) -> datetime | None:
    if not isinstance(value, int) or isinstance(value, bool) or value <= 0:
        return None
    try:
        return datetime.fromtimestamp(value, timezone.utc)
    except (OverflowError, OSError, ValueError):
        return None


def checkout_response(sub: m.UserSubscription, user: m.CloudpathUser) -> dict:
    return {"id": str(sub.id), "subscription_id": sub.provider_subscription_id,
            "key_id": settings.razorpay_key_id, "email": user.email}


def create(db: Session, user: m.CloudpathUser, plan: m.SubscriptionPlan) -> dict:
    mode = checkout_mode()
    if mode is None:
        raise HTTPException(503, "Razorpay Subscriptions is not configured on this server")
    if plan.razorpay_plan_key_id != settings.razorpay_key_id or not plan.razorpay_plan_id:
        result = request("POST", "/plans", body={
            "period": "monthly" if plan.interval_months == 1 else "yearly", "interval": 1,
            "item": {"name": f"Cloud Learning Premium ({plan.name})", "amount": plan.amount_minor,
                     "currency": plan.currency},
        })
        if not _provider_id(result.get("id"), "plan"):
            raise HTTPException(502, "Razorpay did not return a subscription plan")
        plan.razorpay_plan_id = result["id"]
        plan.razorpay_plan_key_id = settings.razorpay_key_id

    sub = m.UserSubscription(user_id=user.id, plan_id=plan.id, status="pending", provider="razorpay",
                             provider_mode=mode, razorpay_plan_id=plan.razorpay_plan_id, billing_amount_minor=plan.amount_minor,
                             billing_currency=plan.currency)
    db.add(sub)
    db.flush()
    result = request("POST", "/subscriptions", body={
        "plan_id": sub.razorpay_plan_id, "quantity": 1, "total_count": 120 // plan.interval_months,
        "customer_notify": False, "expire_by": int((datetime.now(timezone.utc) + timedelta(days=1)).timestamp()),
        "notes": {"cloudpath_subscription_id": str(sub.id)},
    })
    if not _provider_id(result.get("id"), "sub") or result.get("plan_id") != sub.razorpay_plan_id:
        raise HTTPException(502, "Razorpay did not return the requested subscription")
    sub.provider_subscription_id = result["id"]
    db.commit()
    return checkout_response(sub, user)


def valid_checkout_signature(subscription_id: str, payment_id: str, signature: str) -> bool:
    if not configured() or not _provider_id(payment_id, "pay"):
        return False
    message = f"{payment_id}|{subscription_id}".encode()
    expected = hmac.new(settings.razorpay_key_secret.encode(), message, hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected, signature)


def _apply_paid_invoices(db: Session, sub: m.UserSubscription, invoices: list, mode: str) -> None:
    receipts = {receipt.provider_payment_id: receipt for receipt in db.scalars(
        select(m.PaymentTransaction).where(m.PaymentTransaction.subscription_id == sub.id)
    )}
    for invoice in invoices:
        if not isinstance(invoice, dict):
            continue
        payment_id = invoice.get("payment_id")
        start, end = timestamp(invoice.get("billing_start")), timestamp(invoice.get("billing_end"))
        if (invoice.get("status") != "paid" or not _provider_id(payment_id, "pay")
                or invoice.get("amount_paid") != sub.billing_amount_minor or invoice.get("currency") != sub.billing_currency
                or not start or not end or end <= start):
            continue
        receipt = receipts.get(payment_id)
        if receipt and (receipt.payment_mode or receipt.status != "paid"
                or receipt.user_id != sub.user_id or receipt.plan_id != sub.plan_id
                or receipt.amount_minor != sub.billing_amount_minor or receipt.currency != sub.billing_currency):
            continue
        payment = request("GET", f"/payments/{payment_id}")
        if (payment.get("id") != payment_id or payment.get("status") != "captured"
                or payment.get("captured") is not True or payment.get("amount") != sub.billing_amount_minor
                or payment.get("currency") != sub.billing_currency):
            continue
        if invoice.get("id") and payment.get("invoice_id") and invoice["id"] != payment["invoice_id"]:
            continue
        existing_end = as_utc(sub.expires_at)
        existing_start = as_utc(sub.started_at)
        sub.started_at = min(existing_start, start) if existing_start else start
        sub.expires_at = max(existing_end, end) if existing_end else end
        if receipt is None:
            receipt = m.PaymentTransaction(user_id=sub.user_id, subscription_id=sub.id, plan_id=sub.plan_id,
                order_id=f"rzp_{payment_id}", provider_payment_id=payment_id, amount_minor=sub.billing_amount_minor,
                currency=sub.billing_currency, payment_method=payment.get("method"), status="paid")
            db.add(receipt)
            receipts[payment_id] = receipt
        receipt.payment_mode = mode


def reconcile(db: Session, sub: m.UserSubscription) -> str:
    mode = checkout_mode()
    if mode is None:
        raise HTTPException(503, "Razorpay Subscriptions is not configured on this server")
    if sub.provider_mode and sub.provider_mode != mode:
        raise HTTPException(409, "This subscription belongs to another Razorpay mode")
    remote_id = sub.provider_subscription_id
    remote = request("GET", f"/subscriptions/{remote_id}")
    if remote.get("id") != remote_id or remote.get("plan_id") != sub.razorpay_plan_id:
        raise HTTPException(502, "Razorpay returned mismatched subscription details")
    sub.provider_mode = mode
    if not has_confirmed_subscription_payment(db, sub.id, mode):
        sub.started_at = None
        sub.expires_at = None
    if remote.get("paid_count", 0):
        invoices = request("GET", "/invoices", params={"subscription_id": remote_id, "count": 25}).get("items")
        if not isinstance(invoices, list):
            raise HTTPException(502, "Razorpay did not return valid subscription invoices")
        _apply_paid_invoices(db, sub, invoices, mode)

    status = remote.get("status")
    now = datetime.now(timezone.utc)
    paid_until = as_utc(sub.expires_at)
    if status in {"cancelled", "completed", "expired"}:
        sub.cancel_at_period_end = True
        sub.cancelled_at = sub.cancelled_at or now
        sub.status = "cancelled" if paid_until and paid_until > now else "expired"
    elif sub.started_at:
        sub.status = "past_due" if status in {"pending", "halted", "paused"} else "active"
    elif sub.status in {"active", "past_due"}:
        sub.status = "pending"
    sub.next_billing_at = None if sub.cancel_at_period_end else timestamp(remote.get("charge_at"))
    return status if isinstance(status, str) else "unknown"


def cancel(sub: m.UserSubscription) -> None:
    result = request("POST", f"/subscriptions/{sub.provider_subscription_id}/cancel",
                     body={"cancel_at_cycle_end": sub.started_at is not None})
    if result.get("id") != sub.provider_subscription_id:
        raise HTTPException(502, "Razorpay did not confirm cancellation")
