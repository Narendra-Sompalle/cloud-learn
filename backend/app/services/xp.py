"""Server-owned XP rewards. Exchanges never mint learning XP."""
import hashlib
import json

from sqlalchemy import select, func

from app import models as m

STARTER_XP = 100
TOPIC_XP = 100


def starter_reward(db, user):
    """One lifetime signup grant shared by password and social authentication."""
    from app.services import coins
    learner = db.scalar(select(m.Learner).where(m.Learner.user_id == user.id))
    if learner is None or learner.is_demo:
        return 0
    key = f'starter-xp:{learner.id}'
    if db.scalar(select(m.CoinTransaction.id).where(m.CoinTransaction.idempotency_key == key)):
        return 0
    wallet = coins.locked_wallets(db, [learner.id])[learner.id]
    if db.scalar(select(m.CoinTransaction.id).where(m.CoinTransaction.idempotency_key == key)):
        return 0
    # Existing starter/login grants count as the account's initial allowance,
    # including before the reconciliation migration has recorded its receipt.
    if db.scalar(select(m.CoinTransaction.id).where(
        m.CoinTransaction.learner_id == learner.id,
        m.CoinTransaction.currency_version == 2,
        m.CoinTransaction.kind.in_(['fresh_start', 'login_bonus', 'signup_bonus']),
        m.CoinTransaction.balance_delta > 0,
    ).limit(1)):
        return 0
    coins.entry(db, wallet, 'signup_bonus', key, balance=STARTER_XP, claimable=0)
    db.flush()
    return STARTER_XP


def topic_key(path_id, topic_id):
    return 'topic:' + hashlib.sha256(json.dumps([path_id, topic_id], separators=(',', ':')).encode()).hexdigest()


def award_topic(db, learner_id, path_id, topic_id, occurred_at=None):
    from app.services import coins
    learner = db.get(m.Learner, learner_id)
    if learner is None or learner.is_demo:
        return 0
    wallet = coins.locked_wallets(db, [learner_id])[learner_id]
    key = topic_key(path_id, topic_id)
    if db.scalar(select(m.LearnerXPGrant.id).where(
        m.LearnerXPGrant.learner_id == learner_id, m.LearnerXPGrant.source_key == key,
    )):
        return 0
    transaction_key = f'xp:{learner_id}:{key}'
    existing_transaction = db.scalar(select(m.CoinTransaction.id).where(
        m.CoinTransaction.idempotency_key == transaction_key,
    ))
    if existing_transaction:
        # Older or partially migrated wallets can have the XP transaction
        # without its matching mastery-grant row. Treat the transaction as
        # authoritative so retrying a completed quiz never inserts it twice.
        db.add(m.LearnerXPGrant(learner_id=learner_id, source_key=key,
            source_type='topic_mastery', xp_delta=TOPIC_XP, course_id=path_id,
            topic_id=topic_id))
        db.flush()
        return 0
    grant = m.LearnerXPGrant(learner_id=learner_id, source_key=key, source_type='topic_mastery',
        xp_delta=TOPIC_XP, course_id=path_id, topic_id=topic_id)
    if occurred_at is not None:
        grant.created_at = occurred_at
    db.add(grant)
    coins.entry(db, wallet, 'topic_xp', transaction_key, balance=TOPIC_XP,
        earned=TOPIC_XP, course_id=path_id, occurred_at=occurred_at)
    db.flush()
    return TOPIC_XP


def sync_mastery(db, learner_id):
    """Import authentic historical mastery once, preserving its earning date."""
    passed_at = select(func.min(m.QuizAttempt.attempted_at)).where(
        m.QuizAttempt.learner_id == learner_id, m.QuizAttempt.topic_id == m.TopicProgress.topic_id,
        m.QuizAttempt.passed.is_(True), m.QuizAttempt.total_questions > 0,
    ).correlate(m.TopicProgress).scalar_subquery()
    rows = db.execute(select(m.TopicProgress.path_id, m.TopicProgress.topic_id, passed_at).where(
        m.TopicProgress.learner_id == learner_id, m.TopicProgress.status != 'not_started',
        passed_at.is_not(None),
    )).all()
    known = set(db.scalars(select(m.LearnerXPGrant.source_key).where(m.LearnerXPGrant.learner_id == learner_id)).all())
    return sum(award_topic(db, learner_id, path_id, topic_id, occurred_at)
        for path_id, topic_id, occurred_at in rows if topic_key(path_id, topic_id) not in known)
