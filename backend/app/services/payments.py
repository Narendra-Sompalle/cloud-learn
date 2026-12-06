"""Razorpay-hosted payment links and verified webhook processing."""
import hashlib
import hmac
import json
import uuid
from datetime import datetime, timezone
from urllib.parse import urlparse

import httpx
from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app import models as m
from app.core.config import settings


def configured_provider() -> bool:
    return bool(
        settings.payment_provider == "razorpay"
        and settings.razorpay_key_id
        and settings.razorpay_key_secret
        and settings.razorpay_webhook_secret
    )


def check_supported(payment_method: str, currency: str) -> None:
    methods = {value.strip().lower() for value in settings.payment_supported_methods.split(",") if value.strip()}
    currencies = {value.strip().upper() for value in settings.payment_supported_currencies.split(",") if value.strip()}
    if payment_method not in methods:
        raise HTTPException(422, {"code": "PAYMENT_METHOD_UNAVAILABLE", "message": "The selected payment method is not enabled."})
    if currency.upper() not in currencies:
        raise HTTPException(422, {"code": "PAYMENT_CURRENCY_UNAVAILABLE", "message": "This package currency is not supported by the configured payment provider."})
    if payment_method == "upi" and currency.upper() != "INR":
        raise HTTPException(422, {"code": "PAYMENT_METHOD_UNAVAILABLE", "message": "UPI checkout is available only for INR packages."})


def verify_webhook_signature(raw_body: bytes, signature: str | None) -> bool:
    if settings.payment_provider != "razorpay" or not signature or not settings.razorpay_webhook_secret:
        return False
    expected = hmac.new(
        settings.razorpay_webhook_secret.encode(), raw_body, hashlib.sha256
    ).hexdigest()
    return hmac.compare_digest(expected, signature.strip())


def _payment_link_payload(purchase: m.AITokenPurchase, learner_email: str, package_name: str, product_name: str = 'AI tokens') -> dict:
    payload = {
        "amount": purchase.amount_minor,
        "currency": purchase.currency,
        "accept_partial": False,
        "reference_id": str(purchase.id),
        "description": f"Cloudpath {product_name}: {package_name}"[:2048],
        "customer": {"email": learner_email},
        "notify": {"sms": False, "email": False},
        "reminder_enable": False,
        "expire_by": int(datetime.now(timezone.utc).timestamp()) + 3600,
    }
    if purchase.payment_method == "upi":
        payload["upi_link"] = True
    else:
        payload["options"] = {
            "checkout": {
                "method": {"card": 1, "upi": 0, "netbanking": 0, "wallet": 0},
                "prefill": {"method": "card"},
                "config": {
                    "display": {
                        "blocks": {
                            "selected_method": {
                                "name": "Debit card",
                                "instruments": [{"method": "card", "types": ["debit"]}],
                            }
                        },
                        "sequence": ["block.selected_method"],
                        "preferences": {"show_default_blocks": False},
                    }
                },
            }
        }
    return payload


async def create_provider_checkout(purchase: m.AITokenPurchase, learner_email: str, package_name: str, product_name: str = 'AI tokens') -> dict:
    if not configured_provider():
        raise HTTPException(503, {"code": "PAYMENTS_UNAVAILABLE", "message": "Razorpay checkout is not configured on this server."})
    payload = _payment_link_payload(purchase, learner_email, package_name, product_name)
    base_url = settings.razorpay_api_base_url.rstrip("/")
    if urlparse(base_url).scheme != "https":
        raise HTTPException(503, {"code": "PAYMENTS_UNAVAILABLE", "message": "The configured payment API must use HTTPS."})
    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            response = await client.post(
                f"{base_url}/payment_links",
                json=payload,
                auth=(settings.razorpay_key_id, settings.razorpay_key_secret),
            )
    except httpx.HTTPError as exc:
        raise HTTPException(502, {"code": "PAYMENT_PROVIDER_ERROR", "message": "Could not create a hosted checkout session."}) from exc
    if response.is_error:
        raise HTTPException(502, {"code": "PAYMENT_PROVIDER_ERROR", "message": "The payment provider rejected checkout creation."})
    try:
        result = response.json()
        checkout_url = result["short_url"]
        provider_id = result["id"]
    except (ValueError, KeyError, TypeError) as exc:
        raise HTTPException(502, {"code": "PAYMENT_PROVIDER_ERROR", "message": "The payment provider returned an invalid checkout response."}) from exc
    parsed = urlparse(checkout_url)
    if parsed.scheme != "https" or not parsed.netloc:
        raise HTTPException(502, {"code": "PAYMENT_PROVIDER_ERROR", "message": "The payment provider returned an invalid checkout URL."})
    return {"checkout_url": checkout_url, "provider_checkout_id": provider_id, "provider_order_id": result.get("order_id")}


def _event_entities(payload: dict) -> tuple[dict, dict]:
    entities = payload.get("payload") or {}
    link = ((entities.get("payment_link") or {}).get("entity") or {})
    payment = ((entities.get("payment") or {}).get("entity") or {})
    return link, payment


def process_razorpay_webhook(db: Session, event_id: str, raw_body: bytes, signature: str | None) -> dict:
    if not verify_webhook_signature(raw_body, signature):
        raise HTTPException(401, {"code": "INVALID_WEBHOOK_SIGNATURE", "message": "Webhook signature verification failed."})
    try:
        body = json.loads(raw_body)
    except (ValueError, UnicodeDecodeError) as exc:
        raise HTTPException(400, {"code": "INVALID_WEBHOOK", "message": "Webhook body is not valid JSON."}) from exc
    if not isinstance(body, dict) or not isinstance(body.get("payload", {}), dict):
        raise HTTPException(400, {"code": "INVALID_WEBHOOK", "message": "Webhook body has an invalid structure."})
    event_type = body.get("event")
    if not isinstance(event_type, str) or not event_id or len(event_id) > 255:
        raise HTTPException(400, {"code": "INVALID_WEBHOOK", "message": "Webhook event ID and type are required."})

    from app.services.coin_payments import process_coin_event
    coin_result = process_coin_event(db, event_id, body)
    if coin_result is not None:
        return coin_result

    existing = db.scalar(select(m.AIPaymentWebhookEvent).where(
        m.AIPaymentWebhookEvent.provider == "razorpay",
        m.AIPaymentWebhookEvent.provider_event_id == event_id,
    ))
    if existing:
        return {"received": True, "duplicate": True}

    link, payment = _event_entities(body)
    refund = ((body.get("payload") or {}).get("refund") or {}).get("entity") or {}
    reference_id = link.get("reference_id") or (link.get("notes") or {}).get("cloudpath_payment_id")
    purchase = None
    if reference_id:
        try:
            purchase = db.scalar(select(m.AITokenPurchase).where(m.AITokenPurchase.id == uuid.UUID(str(reference_id))).with_for_update())
        except (ValueError, TypeError):
            purchase = None
    if purchase is None and payment.get("id"):
        purchase = db.scalar(select(m.AITokenPurchase).where(
            m.AITokenPurchase.provider_payment_id == payment.get("id"),
        ).with_for_update())
    if purchase is None and refund.get("payment_id"):
        purchase = db.scalar(select(m.AITokenPurchase).where(
            m.AITokenPurchase.provider_payment_id == refund.get("payment_id"),
        ).with_for_update())
    webhook = m.AIPaymentWebhookEvent(
        provider="razorpay", provider_event_id=event_id, event_type=event_type,
        payment_order_id=purchase.id if purchase else None,
        signature_verified=True, processed=False,
    )
    db.add(webhook)
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        return {"received": True, "duplicate": True}

    if purchase is not None and purchase.provider == "razorpay":
        webhook.payment_order_id = purchase.id
        if event_type == "payment_link.expired" and purchase.status == "pending":
            purchase.status = "expired"
        elif event_type == "payment_link.cancelled" and purchase.status == "pending":
            purchase.status = "failed"
        elif event_type == "payment_link.paid" and purchase.status == "pending":
            pay_method = payment.get("method")
            card_type = (payment.get("card") or {}).get("type")
            method_matches = (
                (purchase.payment_method == "upi" and pay_method == "upi")
                or (purchase.payment_method == "debit_card" and pay_method == "card" and card_type == "debit")
            )
            amount_paid = link.get("amount_paid")
            exact_paid = (
                link.get("status") == "paid"
                and amount_paid == purchase.amount_minor
                and link.get("currency", "").upper() == purchase.currency.upper()
                and payment.get("status") in (None, "captured")
                and method_matches
            )
            if exact_paid:
                db.scalar(select(m.Learner).where(m.Learner.id == purchase.learner_id).with_for_update())
                wallet = db.get(m.AITokenWallet, purchase.learner_id)
                if wallet is None:
                    wallet = m.AITokenWallet(learner_id=purchase.learner_id, balance_tokens=0)
                    db.add(wallet)
                    db.flush()
                    wallet = db.scalar(select(m.AITokenWallet).where(m.AITokenWallet.learner_id == purchase.learner_id).with_for_update())
                transaction_exists = db.scalar(select(m.AITokenTransaction.id).where(m.AITokenTransaction.idempotency_key == f"top_up:{purchase.id}"))
                if not transaction_exists:
                    wallet.balance_tokens += purchase.tokens_granted
                    db.add(m.AITokenTransaction(
                        learner_id=purchase.learner_id, transaction_type="top_up",
                        token_delta=purchase.tokens_granted, reference_type="ai_token_purchase",
                        reference_id=str(purchase.id), idempotency_key=f"top_up:{purchase.id}",
                    ))
                purchase.status = "paid"
                purchase.provider_payment_id = payment.get("id")
                purchase.provider_event_id = event_id
                purchase.paid_at = purchase.paid_at or datetime.now(timezone.utc)
        elif event_type == "refund.processed" and purchase.status == "paid":
            # Only full refunds reverse the whole grant. Partial refunds never grant
            # additional tokens or mark the order as fully refunded.
            if refund.get("status") == "processed" and refund.get("amount") == purchase.amount_minor:
                db.scalar(select(m.Learner).where(m.Learner.id == purchase.learner_id).with_for_update())
                wallet = db.scalar(select(m.AITokenWallet).where(
                    m.AITokenWallet.learner_id == purchase.learner_id,
                ).with_for_update())
                if wallet is not None:
                    debit = min(wallet.balance_tokens, purchase.tokens_granted)
                    if debit:
                        wallet.balance_tokens -= debit
                        db.add(m.AITokenTransaction(
                            learner_id=purchase.learner_id,
                            transaction_type="adjustment", token_delta=-debit,
                            reference_type="ai_token_refund", reference_id=str(purchase.id),
                            idempotency_key=f"refund:{purchase.id}",
                        ))
                    purchase.status = "refunded"
        elif event_type == "payment.captured":
            # Payment Links emits the canonical paid event. A bare capture event lacks
            # the quoted link amount/reference snapshot required for crediting.
            pass
    webhook.processed = True
    webhook.processed_at = datetime.now(timezone.utc)
    db.commit()
    return {"received": True, "duplicate": False}
