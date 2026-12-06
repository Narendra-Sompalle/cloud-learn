import asyncio
import hashlib
import hmac
import json
import os
import uuid
from concurrent.futures import ThreadPoolExecutor

import pytest
from fastapi import HTTPException
from sqlalchemy import create_engine, func, select
from sqlalchemy.orm import sessionmaker

from app import models as m
from app.api.routes import ai_usage as ai_usage_routes
from app.core.config import settings
from app.database.base import Base
from app.services.ai_usage import current_period, reserve_usage, usage_snapshot
from app.services.payments import _payment_link_payload, check_supported, process_razorpay_webhook


def _seed_account(db, email="token-test@example.com"):
    user = m.CloudpathUser(email=f"{uuid.uuid4()}-{email}", password_hash="unused")
    db.add(user)
    db.flush()
    learner = m.Learner(user_id=user.id, display_name="Token test")
    db.add(learner)
    db.commit()
    return user, learner


def _package(db, package_id="tokens-5000", currency="INR"):
    package = m.AITokenTopUpPackage(
        package_id=package_id, name="5,000 tokens", tokens=5000,
        amount_minor=49900, currency=currency, active=True,
    )
    db.add(package)
    db.commit()
    return package


def test_default_allowance_is_100000_and_usage_is_preserved(db_factory):
    with db_factory() as db:
        _, learner = _seed_account(db)
        period = current_period(db, learner.id)
        assert period.included_token_limit == 100000
        period.included_tokens_used = 9853
        db.commit()
        summary = usage_snapshot(db, learner.id)
        assert summary['included_tokens_used'] == 9853
        assert summary['included_tokens_remaining'] == 90147
        assert summary['active_alert_threshold'] is None


def test_allowance_migration_preserves_usage_history_and_custom_limits(db_factory, monkeypatch):
    import importlib.util
    from pathlib import Path
    from datetime import datetime, timedelta, timezone

    path = Path(__file__).parents[1] / 'migrations/versions/0029_increase_ai_token_allowance.py'
    spec = importlib.util.spec_from_file_location('allowance_migration', path)
    migration = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(migration)
    with db_factory() as db:
        _, learner = _seed_account(db)
        period = current_period(db, learner.id)
        period.included_token_limit = 10000
        period.included_tokens_used = 9853
        _, custom_learner = _seed_account(db)
        custom = current_period(db, custom_learner.id)
        custom.included_token_limit = 6000
        now = datetime.now(timezone.utc)
        historical = m.AIUsagePeriod(learner_id=learner.id,
            period_start=now - timedelta(days=90), period_end=now - timedelta(days=60),
            included_token_limit=10000, included_tokens_used=9000)
        db.add(historical); db.commit()
        defaults = []
        monkeypatch.setattr(migration.op, 'alter_column', lambda *args, **kwargs: defaults.append(kwargs['server_default']))
        monkeypatch.setattr(migration.op, 'execute', db.execute)
        migration.upgrade()
        migration.upgrade()  # Safe when the local database was already updated.
        db.commit(); db.expire_all()
        assert period.included_token_limit == 100000
        assert period.included_tokens_used == 9853
        assert custom.included_token_limit == 6000
        assert historical.included_token_limit == 10000
        assert historical.included_tokens_used == 9000
        assert defaults == ['100000', '100000']


@pytest.mark.parametrize("threshold", [80, 90, 95, 100])
def test_usage_threshold_and_catalog_visibility_at_each_threshold(db_factory, monkeypatch, threshold):
    monkeypatch.setattr(settings, "ai_generation_enabled", True)
    monkeypatch.setattr(settings, "public_writes_enabled", True)
    monkeypatch.setattr(settings, "google_api_key", "test-key")
    with db_factory() as db:
        _, learner = _seed_account(db)
        _package(db)
        period = current_period(db, learner.id)
        period.included_tokens_used = period.included_token_limit * threshold // 100
        db.commit()
        summary = usage_snapshot(db, learner.id)
        assert summary["active_alert_threshold"] == threshold
        assert summary["included_usage_percent"] == threshold
        assert len(summary["available_top_ups"]) == 1
        assert summary["ai_enabled"] is (threshold < 100)
        if threshold == 100:
            assert summary["block_reason"] == "AI_TOKEN_LIMIT_REACHED"


def test_usage_summary_counts_purchased_tokens_toward_ai_access(db_factory, monkeypatch):
    monkeypatch.setattr(settings, "ai_generation_enabled", True)
    monkeypatch.setattr(settings, "public_writes_enabled", True)
    monkeypatch.setattr(settings, "google_api_key", "test-key")
    with db_factory() as db:
        _, learner = _seed_account(db)
        period = current_period(db, learner.id)
        period.included_tokens_used = period.included_token_limit
        db.add(m.AITokenWallet(learner_id=learner.id, balance_tokens=275))
        db.commit()
        result = usage_snapshot(db, learner.id)
        assert result["purchased_tokens_remaining"] == 275
        assert result["total_tokens_remaining"] == 275
        assert result["ai_enabled"] is True
        assert result["block_reason"] is None


def test_98_percent_usage_returns_the_active_seed_package(db_factory, monkeypatch):
    monkeypatch.setattr(settings, "ai_generation_enabled", True)
    monkeypatch.setattr(settings, "public_writes_enabled", True)
    monkeypatch.setattr(settings, "google_api_key", "test-key")
    with db_factory() as db:
        _, learner = _seed_account(db)
        period = current_period(db, learner.id)
        period.included_tokens_used = period.included_token_limit * 98 // 100
        db.add(m.AITokenTopUpPackage(
            package_id="ai-topup-5000", name="5,000 tokens", tokens=5000,
            amount_minor=49900, currency="INR", active=True,
        ))
        db.commit()
        result = usage_snapshot(db, learner.id)
        assert result["included_usage_percent"] == 98
        assert result["active_alert_threshold"] == 95
        assert result["available_top_ups"] == [{
            "package_id": "ai-topup-5000", "name": "5,000 tokens",
            "tokens": 5000, "amount_minor": 49900, "currency": "INR",
        }]


def test_usage_summary_explains_server_side_ai_disable(db_factory, monkeypatch):
    monkeypatch.setattr(settings, "ai_generation_enabled", True)
    monkeypatch.setattr(settings, "public_writes_enabled", True)
    monkeypatch.setattr(settings, "google_api_key", None)
    with db_factory() as db:
        _, learner = _seed_account(db)
        result = usage_snapshot(db, learner.id)
        assert result["total_tokens_remaining"] > 0
        assert result["ai_enabled"] is False
        assert result["block_reason"] == "AI_PROVIDER_UNCONFIGURED"


@pytest.mark.parametrize("method", ["upi", "debit_card"])
def test_checkout_creates_server_quoted_pending_payment_for_supported_methods(db_factory, monkeypatch, method):
    monkeypatch.setattr(settings, "payment_provider", "razorpay")
    monkeypatch.setattr(settings, "razorpay_key_id", "key")
    monkeypatch.setattr(settings, "razorpay_key_secret", "secret")
    monkeypatch.setattr(settings, "razorpay_webhook_secret", "webhook")
    with db_factory() as db:
        user, learner = _seed_account(db)
        package = _package(db)
        received = {}

        async def fake_checkout(purchase, email, package_name):
            received.update(method=purchase.payment_method, tokens=purchase.tokens_granted,
                            amount=purchase.amount_minor, email=email, name=package_name)
            return {"checkout_url": "https://rzp.io/i/example", "provider_checkout_id": f"plink-{method}"}

        monkeypatch.setattr(ai_usage_routes, "create_provider_checkout", fake_checkout)
        result = asyncio.run(ai_usage_routes.create_top_up_checkout(
            learner.id, ai_usage_routes.CheckoutIn(package_id=package.package_id, payment_method=method), db, user,
        ))
        payment = db.scalar(select(m.AITokenPurchase).where(m.AITokenPurchase.provider_checkout_id == f"plink-{method}"))
        assert result["checkout_url"] == "https://rzp.io/i/example"
        assert result["payment_id"] == str(payment.id)
        assert payment.status == "pending"
        assert payment.tokens_granted == package.tokens
        assert payment.amount_minor == package.amount_minor
        assert db.get(m.AITokenWallet, learner.id) is None
        assert received["method"] == method
        assert received["tokens"] == package.tokens


def test_checkout_rejects_unavailable_method_package_and_foreign_learner(db_factory, monkeypatch):
    with db_factory() as db:
        user, learner = _seed_account(db)
        other_user, other_learner = _seed_account(db)
        package = _package(db)
        with pytest.raises(HTTPException) as unavailable_package:
            asyncio.run(ai_usage_routes.create_top_up_checkout(
                learner.id, ai_usage_routes.CheckoutIn(package_id="disabled", payment_method="upi"), db, user,
            ))
        assert unavailable_package.value.status_code == 422
        with pytest.raises(HTTPException) as foreign:
            asyncio.run(ai_usage_routes.create_top_up_checkout(
                other_learner.id, ai_usage_routes.CheckoutIn(package_id=package.package_id, payment_method="upi"), db, user,
            ))
        assert foreign.value.status_code == 404
        monkeypatch.setattr(settings, "payment_supported_methods", "debit_card")
        with pytest.raises(HTTPException) as unsupported:
            check_supported("upi", package.currency)
        assert unsupported.value.status_code == 422
        with pytest.raises(HTTPException) as unsupported_currency:
            check_supported("upi", "USD")
        assert unsupported_currency.value.status_code == 422
        with pytest.raises(ValueError):
            ai_usage_routes.CheckoutIn(package_id=package.package_id, payment_method="wallet")
        with pytest.raises(ValueError):
            ai_usage_routes.CheckoutIn(package_id=package.package_id, payment_method="upi", tokens=1, amount_minor=1)


@pytest.mark.parametrize("method", ["upi", "debit_card"])
def test_provider_checkout_payload_locks_checkout_to_requested_instrument(method):
    purchase = m.AITokenPurchase(
        id=uuid.uuid4(), payment_method=method, amount_minor=49900,
        currency="INR", tokens_granted=5000,
    )
    payload = _payment_link_payload(purchase, "learner@example.com", "5,000 tokens")
    assert payload["amount"] == 49900
    assert payload["currency"] == "INR"
    assert "number" not in json.dumps(payload).lower()
    if method == "upi":
        assert payload["upi_link"] is True
    else:
        assert payload["options"]["checkout"]["method"] == {
            "card": 1, "upi": 0, "netbanking": 0, "wallet": 0,
        }
        assert payload["options"]["checkout"]["config"]["display"]["blocks"]["selected_method"]["instruments"] == [
            {"method": "card", "types": ["debit"]},
        ]


def test_invalid_razorpay_webhook_signature_is_rejected(db_factory, monkeypatch):
    monkeypatch.setattr(settings, "payment_provider", "razorpay")
    monkeypatch.setattr(settings, "razorpay_webhook_secret", "secret")
    with db_factory() as db:
        with pytest.raises(HTTPException) as invalid:
            process_razorpay_webhook(db, "event-1", b'{"event":"payment_link.paid"}', "bad")
        assert invalid.value.status_code == 401


def test_verified_paid_webhook_credits_once_and_failed_webhook_never_credits(db_factory, monkeypatch):
    monkeypatch.setattr(settings, "payment_provider", "razorpay")
    monkeypatch.setattr(settings, "razorpay_webhook_secret", "test-secret")
    with db_factory() as db:
        _, learner = _seed_account(db)
        package = _package(db)
        purchase = m.AITokenPurchase(
            learner_id=learner.id, package_id=package.package_id, provider="razorpay",
            payment_method="upi", status="pending", provider_checkout_id="plink-123",
            tokens_granted=package.tokens, amount_minor=package.amount_minor, currency="INR",
        )
        db.add(purchase)
        db.commit()
        body = {
            "event": "payment_link.paid",
            "payload": {
                "payment_link": {"entity": {"reference_id": str(purchase.id), "status": "paid", "amount": package.amount_minor, "amount_paid": package.amount_minor, "currency": "INR"}},
                "payment": {"entity": {"id": "pay-123", "status": "captured", "method": "upi"}},
            },
        }
        raw = json.dumps(body, separators=(",", ":")).encode()
        signature = hmac.new(b"test-secret", raw, hashlib.sha256).hexdigest()
        assert process_razorpay_webhook(db, "evt-paid", raw, signature)["duplicate"] is False
        assert process_razorpay_webhook(db, "evt-paid", raw, signature)["duplicate"] is True
        db.refresh(purchase)
        wallet = db.get(m.AITokenWallet, learner.id)
        grants = db.scalar(select(func.count()).select_from(m.AITokenTransaction).where(m.AITokenTransaction.transaction_type == "top_up"))
        assert purchase.status == "paid"
        assert wallet.balance_tokens == package.tokens
        assert grants == 1

        failed_body = {
            "event": "payment.failed",
            "payload": {
                "payment_link": {"entity": {"reference_id": str(purchase.id), "status": "created", "currency": "INR", "amount_paid": 0}},
                "payment": {"entity": {"id": "pay-failed", "status": "failed", "method": "upi"}},
            },
        }
        failed_raw = json.dumps(failed_body, separators=(",", ":")).encode()
        failed_sig = hmac.new(b"test-secret", failed_raw, hashlib.sha256).hexdigest()
        process_razorpay_webhook(db, "evt-failed", failed_raw, failed_sig)
        assert db.get(m.AITokenWallet, learner.id).balance_tokens == package.tokens

        refund_body = {
            "event": "refund.processed",
            "payload": {"refund": {"entity": {
                "id": "rfnd-123", "payment_id": "pay-123",
                "status": "processed", "amount": package.amount_minor,
            }}},
        }
        refund_raw = json.dumps(refund_body, separators=(",", ":")).encode()
        refund_sig = hmac.new(b"test-secret", refund_raw, hashlib.sha256).hexdigest()
        process_razorpay_webhook(db, "evt-refund", refund_raw, refund_sig)
        assert db.get(m.AITokenWallet, learner.id).balance_tokens == 0
        db.refresh(purchase)
        assert purchase.status == "refunded"


@pytest.mark.skipif(not os.getenv("CLOUDPATH_TEST_DATABASE_URL"), reason="requires an isolated PostgreSQL test database")
def test_concurrent_reservations_cannot_both_spend_the_same_remaining_balance():
    engine = create_engine(os.environ["CLOUDPATH_TEST_DATABASE_URL"], pool_size=5, max_overflow=5)
    Base.metadata.create_all(engine)
    factory = sessionmaker(engine, expire_on_commit=False)
    try:
        with factory() as db:
            user, learner = _seed_account(db, "concurrent@example.com")
            period = current_period(db, learner.id)
            period.included_token_limit = 6000
            period.included_tokens_used = 0
            db.commit()
            learner_id = learner.id

        def reserve(_):
            with factory() as db:
                learner = db.get(m.Learner, learner_id)
                try:
                    reserve_usage(db, learner, "concurrency_test", 4000, required_tokens=4000)
                    return "reserved"
                except HTTPException:
                    db.rollback()
                    return "blocked"

        with ThreadPoolExecutor(max_workers=2) as pool:
            outcomes = list(pool.map(reserve, range(2)))
        assert sorted(outcomes) == ["blocked", "reserved"]
        with factory() as db:
            period = current_period(db, learner_id)
            assert period.included_tokens_used == 4000
    finally:
        engine.dispose()
