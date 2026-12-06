import hashlib
import hmac
import json
from datetime import datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from app import models as m
from app.api.routes import payments
from app.core.config import settings
from app.database.session import get_db
from app.main import create_app
from app.services import razorpay_subscriptions
from app.services.ai_usage import usage_snapshot
from app.services.auth import get_current_user


def sign(secret, message):
    return hmac.new(secret.encode(), message, hashlib.sha256).hexdigest()


@pytest.fixture
def billing_client(db_factory, monkeypatch):
    monkeypatch.setattr(settings, "payment_provider", "razorpay")
    monkeypatch.setattr(settings, "razorpay_key_id", "rzp_live_cloudui")
    monkeypatch.setattr(settings, "razorpay_key_secret", "test-api-secret")
    monkeypatch.setattr(settings, "razorpay_webhook_secret", "test-webhook-secret")
    with db_factory() as db:
        user = m.CloudpathUser(email="learner@example.com", password_hash="test")
        other = m.CloudpathUser(email="other@example.com", password_hash="test")
        db.add_all([user, other,
            m.SubscriptionPlan(code="monthly", name="Monthly", interval_months=1, amount_minor=10000, currency="INR"),
            m.SubscriptionPlan(code="yearly", name="Yearly", interval_months=12, amount_minor=90000, currency="INR")])
        db.commit()
        user_id, other_id = user.id, other.id

    def session():
        with db_factory() as db:
            yield db

    def account():
        with db_factory() as db:
            return db.get(m.CloudpathUser, user_id)

    app = create_app()
    app.dependency_overrides[get_db] = session
    app.dependency_overrides[get_current_user] = account
    client = TestClient(app, headers={"Origin": "http://localhost:5173"})
    return client, app, other_id


@pytest.fixture
def razorpay(monkeypatch):
    subscriptions, invoices, calls = {}, {}, []

    def request(method, path, *, body=None, params=None):
        calls.append((method, path, body))
        if path == "/plans":
            return {"id": f"plan_{len(calls)}"}
        if path == "/subscriptions":
            remote_id = f"sub_{len(subscriptions) + 1}"
            subscriptions[remote_id] = {"id": remote_id, "plan_id": body["plan_id"], "status": "created", "paid_count": 0}
            return subscriptions[remote_id]
        if path == "/invoices":
            return {"items": invoices[params["subscription_id"]]}
        if path.startswith("/payments/"):
            payment_id = path.rsplit("/", 1)[-1]
            item = next(item for items in invoices.values() for item in items if item["payment_id"] == payment_id)
            status = item.get("fixture_payment_status", "captured")
            return {"id": payment_id, "status": status, "captured": status == "captured",
                    "amount": item["amount_paid"], "currency": item["currency"]}
        remote = subscriptions[path.split("/")[2]]
        if path.endswith("/cancel") and not body["cancel_at_cycle_end"]:
            remote["status"] = "cancelled"
        return remote

    monkeypatch.setattr(razorpay_subscriptions, "request", request)
    return subscriptions, invoices, calls


def create(client, plan="monthly"):
    response = client.post("/api/v1/payments/subscriptions/create", json={"plan_code": plan})
    assert response.status_code == 200, response.text
    return response.json()


def invoice(payment_id, start, end, amount=10000):
    return {"payment_id": payment_id, "billing_start": int(start.timestamp()), "billing_end": int(end.timestamp()),
            "amount_paid": amount, "currency": "INR", "status": "paid"}


def webhook(client, subscription_id, event_type, event_id, *, valid=True):
    raw = json.dumps({"event": event_type, "payload": {"subscription": {"entity": {"id": subscription_id}}}}).encode()
    return client.post("/api/v1/webhooks/razorpay-subscriptions", content=raw,
        headers={"x-razorpay-event-id": event_id,
                 "x-razorpay-signature": sign("test-webhook-secret" if valid else "wrong-secret", raw)})


def test_checkout_reuses_pending_subscription_and_reads_the_yearly_price(billing_client, razorpay):
    client, _, _ = billing_client
    _, _, calls = razorpay
    checkout = create(client, "yearly")
    assert checkout == create(client, "yearly")
    assert checkout["key_id"] == "rzp_live_cloudui"
    assert calls[0][2]["period"] == "yearly"
    assert calls[0][2]["item"]["amount"] == 90000
    assert len(calls) == 2
    assert client.post("/api/v1/payments/subscriptions/create", json={"plan_code": "monthly"}).status_code == 409
    assert client.post(f"/api/v1/payments/subscriptions/{checkout['id']}/cancel").json()["status"] == "cancelled"
    assert create(client, "monthly")["subscription_id"] != checkout["subscription_id"]


def test_checkout_requires_account_ownership_and_a_paid_invoice(billing_client, razorpay, db_factory):
    client, app, other_id = billing_client
    subscriptions, invoices, _ = razorpay
    checkout = create(client)
    remote_id = checkout["subscription_id"]
    path = f"/api/v1/payments/subscriptions/{checkout['id']}/verify"
    signature = sign("test-api-secret", f"pay_initial|{remote_id}".encode())
    proof = {"razorpay_payment_id": "pay_initial", "razorpay_subscription_id": remote_id, "razorpay_signature": signature}

    assert client.post(path, json={**proof, "razorpay_signature": "0" * 64}).status_code == 422
    with db_factory() as db:
        real_account = app.dependency_overrides[get_current_user]
        other = db.get(m.CloudpathUser, other_id)
        app.dependency_overrides[get_current_user] = lambda: other
        assert client.post(path, json=proof).status_code == 404
        app.dependency_overrides[get_current_user] = real_account

    subscriptions[remote_id]["status"] = "authenticated"
    assert client.post(path, json=proof).json()["premium_active"] is False

    # An admin price change applies to new signups. This invoice must match the original terms.
    with db_factory() as db:
        payments.update_plan_price("monthly", payments.PriceUpdate(amount_minor=15000), db, None)
    start = datetime.now(timezone.utc) - timedelta(minutes=1)
    end = start + timedelta(days=30)
    subscriptions[remote_id].update(status="active", paid_count=1, charge_at=int(end.timestamp()))
    invoices[remote_id] = [invoice("pay_initial", start, end, amount=9999)]
    assert client.post(path, json=proof).json()["premium_active"] is False
    invoices[remote_id] = [invoice("pay_initial", start, end)]
    for status in ("authorized", "failed", "refunded"):
        invoices[remote_id][0]["fixture_payment_status"] = status
        assert client.post(path, json=proof).json()["premium_active"] is False
    del invoices[remote_id][0]["fixture_payment_status"]
    first = client.post(path, json=proof)
    assert first.status_code == 200, first.text
    assert first.json()["premium_active"] is True
    assert first.json()["payment_mode"] == "live"
    assert client.post(path, json=proof).json()["expires_at"] == first.json()["expires_at"]
    with db_factory() as db:
        assert len(db.scalars(select(m.PaymentTransaction)).all()) == 1


@pytest.mark.parametrize("historical_receipt", [False, True])
def test_test_mode_capture_keeps_learner_free(billing_client, razorpay, db_factory, monkeypatch, historical_receipt):
    client, app, _ = billing_client
    subscriptions, invoices, _ = razorpay
    monkeypatch.setattr(settings, "razorpay_key_id", "rzp_test_cloudui")
    assert client.get("/api/v1/payments/plans").json()["checkout_mode"] == "test"
    checkout = create(client)
    remote_id = checkout["subscription_id"]
    start = datetime.now(timezone.utc) - timedelta(days=1)
    end = start + timedelta(days=30)
    subscriptions[remote_id].update(status="active", paid_count=1)
    invoices[remote_id] = [invoice("pay_sandbox", start, end)]

    with db_factory() as db:
        user = app.dependency_overrides[get_current_user]()
        learner = m.Learner(user_id=user.id)
        db.add(learner)
        if historical_receipt:
            sub = db.scalar(select(m.UserSubscription).where(m.UserSubscription.provider_subscription_id == remote_id))
            sub.provider_mode = None
            sub.status = "active"
            sub.started_at = start
            sub.expires_at = end
            db.add(m.PaymentTransaction(user_id=sub.user_id, subscription_id=sub.id, plan_id=sub.plan_id,
                order_id="rzp_pay_sandbox", provider_payment_id="pay_sandbox",
                amount_minor=10000, currency="INR", status="paid"))
        db.commit()
        learner_id = learner.id
        assert not usage_snapshot(db, learner_id)["premium_active"]

    path = f"/api/v1/payments/subscriptions/{checkout['id']}/verify"
    proof = {"razorpay_payment_id": "pay_sandbox", "razorpay_subscription_id": remote_id,
             "razorpay_signature": sign("test-api-secret", f"pay_sandbox|{remote_id}".encode())}
    response = client.post(path, json=proof)
    assert response.status_code == 200, response.text
    assert response.json()["payment_mode"] == "test"
    assert response.json()["expires_at"] is None
    assert response.json()["premium_active"] is False
    with db_factory() as db:
        assert db.scalars(select(m.PaymentTransaction.payment_mode)).all() == ["test"]
        usage = usage_snapshot(db, learner_id)
        assert usage["premium_active"] is False
        assert usage["review_tokens_remaining"] == 0

    monkeypatch.setattr(settings, "razorpay_key_id", "rzp_live_cloudui")
    assert client.post(path, json=proof).status_code == 409
    me = client.get("/api/v1/payments/subscriptions/me").json()
    assert me["current"] is None
    assert me["history"][0]["payment_mode"] == "test"
    assert create(client)["subscription_id"] != remote_id


def test_renewal_webhooks_and_cancellation_preserve_paid_access(billing_client, razorpay):
    client, _, _ = billing_client
    subscriptions, invoices, calls = razorpay
    checkout = create(client)
    remote_id = checkout["subscription_id"]
    start = datetime.now(timezone.utc) - timedelta(days=35)
    end = start + timedelta(days=30)
    renewed_end = end + timedelta(days=30)
    subscriptions[remote_id].update(status="active", paid_count=2)
    invoices[remote_id] = [invoice("pay_renewal", end, renewed_end), invoice("pay_first", start, end)]
    assert webhook(client, remote_id, "subscription.charged", "evt_renewed", valid=False).status_code == 401
    assert webhook(client, remote_id, "subscription.charged", "evt_renewed").json() == {"ok": True}
    assert webhook(client, remote_id, "subscription.charged", "evt_renewed").json() == {"ok": True, "duplicate": True}
    current = client.get("/api/v1/payments/subscriptions/me").json()["current"]
    assert current["premium_active"] is True
    subscriptions[remote_id]["status"] = "pending"
    assert webhook(client, remote_id, "subscription.pending", "evt_pending").status_code == 200
    past_due = client.get("/api/v1/payments/subscriptions/me").json()["current"]
    assert past_due["status"] == "past_due" and past_due["premium_active"]
    cancelled = client.post(f"/api/v1/payments/subscriptions/{checkout['id']}/cancel").json()
    assert calls[-1][2] == {"cancel_at_cycle_end": True}
    assert cancelled["premium_active"] and cancelled["cancel_at_period_end"]
    assert cancelled["expires_at"] == current["expires_at"]
