"""Expire and settle challenges without relying on a learner's next request."""
import asyncio
import logging
from sqlalchemy import select
from app import models as m
from app.services import coins, quiz_challenges as challenges

logger = logging.getLogger(__name__)
EXPIRY_INTERVAL = 10


def sweep_due(factory, limit=100):
    now = challenges.now_utc()
    with factory() as db:
        candidates = list(db.execute(select(m.QuizChallenge.id, m.QuizChallenge.challenger_id,
            m.QuizChallenge.recipient_id).where(m.QuizChallenge.status.in_(['draft', 'pending', 'accepted']),
            m.QuizChallenge.expires_at <= now).order_by(m.QuizChallenge.expires_at, m.QuizChallenge.id).limit(limit)).all())
    processed = 0
    for challenge_id, challenger_id, recipient_id in candidates:
        # Match the API's lock order: participants, challenge, then wallets.
        # Independent transactions also let multiple API workers run safely.
        with factory() as db:
            challenges.lock_pair(db, challenger_id, recipient_id)
            row = db.scalar(select(m.QuizChallenge).where(m.QuizChallenge.id == challenge_id)
                .with_for_update(skip_locked=True).execution_options(populate_existing=True))
            if row is None or row.status not in ('draft', 'pending', 'accepted'):
                continue
            challenges.expire(row, challenges.now_utc(), db)
            coins.reconcile(db, row)
            db.commit()
            processed += 1
    return processed


async def run_expiry_worker(factory):
    while True:
        try:
            # Drain overdue batches before sleeping, including after downtime.
            while await asyncio.to_thread(sweep_due, factory) == 100:
                await asyncio.sleep(0)
        except asyncio.CancelledError:
            raise
        except Exception:
            logger.exception('Challenge expiry sweep failed; retrying on the next interval')
        await asyncio.sleep(EXPIRY_INTERVAL)
