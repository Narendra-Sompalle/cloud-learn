"""Authenticated learner AI usage and top-up catalog endpoints."""
import uuid
from typing import Literal
from fastapi import APIRouter, Depends, HTTPException, Query, Request
from sqlalchemy import select
from sqlalchemy.orm import Session
from app import models as m
from app.database.session import get_db
from app.services.auth import get_current_user
from app.services.ai_usage import owned_learner, usage_snapshot
from app.schemas.common import RequestModel
from app.services.payments import check_supported, configured_provider, create_provider_checkout, process_razorpay_webhook

router = APIRouter(tags=["ai-usage"])


class CheckoutIn(RequestModel):
    package_id: str
    payment_method: Literal["upi", "debit_card"]


@router.get("/api/v1/learners/{learner_id}/ai-usage")
def learner_ai_usage(learner_id: uuid.UUID, db: Session = Depends(get_db), user: m.CloudpathUser = Depends(get_current_user)):
    learner = owned_learner(db, user)
    if learner.id != learner_id:
        raise HTTPException(404, "Learner not found")
    result = usage_snapshot(db, learner_id)
    db.commit()
    return result


@router.get("/api/v1/learners/{learner_id}/ai-usage/ledger")
def learner_ai_ledger(learner_id: uuid.UUID, limit: int = Query(10, ge=1, le=100), offset: int = Query(0, ge=0), db: Session = Depends(get_db), user: m.CloudpathUser = Depends(get_current_user)):
    learner = owned_learner(db, user)
    if learner.id != learner_id:
        raise HTTPException(404, "Learner not found")
    rows = db.scalars(select(m.AIUsageEvent).where(m.AIUsageEvent.learner_id == learner_id).order_by(m.AIUsageEvent.created_at.desc()).offset(offset).limit(limit + 1)).all()
    more = len(rows) > limit
    return {"items": [{"id": str(row.id), "created_at": row.created_at, "feature": row.feature, "model": row.model, "input_tokens": row.input_tokens, "output_tokens": row.output_tokens, "total_tokens": row.total_tokens, "charged_to": row.charged_to} for row in rows[:limit]], "next_offset": offset + limit if more else None}


@router.post("/api/v1/learners/{learner_id}/ai-usage/top-ups/checkout")
async def create_top_up_checkout(learner_id: uuid.UUID, payload: CheckoutIn, db: Session = Depends(get_db), user: m.CloudpathUser = Depends(get_current_user)):
    learner = owned_learner(db, user)
    if learner.id != learner_id:
        raise HTTPException(404, "Learner not found")
    package = db.scalar(select(m.AITokenTopUpPackage).where(m.AITokenTopUpPackage.package_id == payload.package_id, m.AITokenTopUpPackage.active.is_(True)))
    if package is None:
        raise HTTPException(422, {"code": "TOP_UP_PACKAGE_UNAVAILABLE", "message": "The selected token package is unavailable."})
    check_supported(payload.payment_method, package.currency)
    if not configured_provider():
        raise HTTPException(503, {"code": "PAYMENTS_UNAVAILABLE", "message": "Razorpay checkout is not configured on this server."})

    purchase = m.AITokenPurchase(
        learner_id=learner_id, package_id=package.package_id,
        provider="razorpay", payment_method=payload.payment_method,
        status="pending", tokens_granted=package.tokens,
        amount_minor=package.amount_minor, currency=package.currency.upper(),
    )
    db.add(purchase)
    db.commit()
    db.refresh(purchase)
    try:
        checkout = await create_provider_checkout(purchase, user.email, package.name)
    except HTTPException:
        purchase.status = "failed"
        db.commit()
        raise
    purchase.provider_checkout_id = checkout["provider_checkout_id"]
    purchase.provider_order_id = checkout.get("provider_order_id")
    db.commit()
    return {"checkout_url": checkout["checkout_url"], "payment_id": str(purchase.id)}


@router.post("/api/v1/webhooks/razorpay", include_in_schema=True)
async def razorpay_webhook(request: Request, db: Session = Depends(get_db)):
    raw_body = await request.body()
    return process_razorpay_webhook(
        db,
        request.headers.get("x-razorpay-event-id", ""),
        raw_body,
        request.headers.get("x-razorpay-signature"),
    )
