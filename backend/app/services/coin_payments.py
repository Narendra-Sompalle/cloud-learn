"""Coin purchase events are dispatched only after Razorpay signature validation."""
from uuid import UUID
from fastapi import HTTPException
from sqlalchemy import select
from app import models as m
from app.services import coins


def process_coin_event(db, event_id, body):
    entities = body.get('payload') or {}
    link = (entities.get('payment_link') or {}).get('entity') or {}
    payment = (entities.get('payment') or {}).get('entity') or {}
    refund = (entities.get('refund') or {}).get('entity') or {}
    reference = link.get('reference_id')
    purchase = None
    if reference:
        try:
            purchase = db.scalar(select(m.CoinPurchase).where(m.CoinPurchase.id == UUID(str(reference))).with_for_update())
        except (ValueError, TypeError):
            pass
    payment_id = refund.get('payment_id') or payment.get('id')
    if purchase is None and payment_id:
        purchase = db.scalar(select(m.CoinPurchase).where(m.CoinPurchase.provider_payment_id == payment_id).with_for_update())
    if purchase is None:
        return None
    if db.get(m.CoinPaymentEvent, event_id):
        return {'received': True, 'duplicate': True}
    # Gold purchases belong to the archived currency. A delayed paid/refund
    # webhook must never credit or deduct replacement XP after the reset.
    if db.get(m.CurrencyReset, 'spendable_xp_v2') is not None:
        db.add(m.CoinPaymentEvent(event_id=event_id, purchase_id=purchase.id))
        db.commit()
        return {'received': True, 'duplicate': False, 'legacy_currency': True}
    event = body['event']
    refund_id = refund.get('id') if event == 'refund.processed' else None
    if refund_id and db.scalar(select(m.CoinPaymentEvent).where(m.CoinPaymentEvent.refund_id == refund_id)):
        return {'received': True, 'duplicate': True}
    db.add(m.CoinPaymentEvent(event_id=event_id, purchase_id=purchase.id, refund_id=refund_id))
    if event == 'payment_link.paid' and purchase.status in ('pending', 'expired', 'failed'):
        method = payment.get('method')
        matches = ((purchase.payment_method == 'upi' and method == 'upi') or
            (purchase.payment_method == 'debit_card' and method == 'card' and (payment.get('card') or {}).get('type') == 'debit'))
        if not (link.get('id') == purchase.provider_checkout_id and link.get('status') == 'paid'
                and link.get('amount_paid') == purchase.amount_minor and link.get('amount') == purchase.amount_minor
                and link.get('currency') == purchase.currency and payment.get('currency') == purchase.currency
                and payment.get('amount') == purchase.amount_minor and payment.get('status') == 'captured'
                and isinstance(payment_id, str) and payment_id and matches):
            raise HTTPException(422, 'Coin payment does not match the saved order')
        wallet = coins.locked_wallets(db, [purchase.learner_id])[purchase.learner_id]
        coins.entry(db, wallet, 'purchase', f'purchase:{purchase.id}', balance=purchase.coins_granted)
        coins.collect_debt(db, wallet, f'debt-purchase:{purchase.id}')
        purchase.status = 'paid'; purchase.provider_payment_id = payment_id
    elif event == 'payment_link.expired' and purchase.status == 'pending':
        purchase.status = 'expired'
    elif event == 'payment_link.cancelled' and purchase.status == 'pending':
        purchase.status = 'failed'
    elif event == 'refund.processed' and purchase.status == 'paid':
        amount = refund.get('amount')
        if not (refund_id and refund.get('status') == 'processed' and type(amount) is int and amount > 0
                and purchase.refunded_minor + amount <= purchase.amount_minor):
            raise HTTPException(422, 'Invalid coin refund')
        purchase.refunded_minor += amount
        target = (purchase.coins_granted * purchase.refunded_minor + purchase.amount_minor - 1) // purchase.amount_minor
        debit = target - purchase.reversed_coins
        wallet = coins.locked_wallets(db, [purchase.learner_id])[purchase.learner_id]
        wallet.refund_debt += debit
        coins.collect_debt(db, wallet, f'refund:{purchase.id}:{refund_id}')
        purchase.reversed_coins = target
        if purchase.refunded_minor == purchase.amount_minor:
            purchase.status = 'refunded'
    db.commit()
    return {'received': True, 'duplicate': False}
