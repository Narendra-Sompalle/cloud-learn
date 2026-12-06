"""Server-owned spendable XP, idempotent challenge stakes and earned-XP ranking."""
from datetime import datetime, time, timedelta, timezone
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError
from types import SimpleNamespace
from fastapi import HTTPException
from sqlalchemy import select, func, literal, or_, and_
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert
from app import models as m
from app.services.challenge_practice import score_answer

WELCOME = 0
SECTION_REWARD = 100
ADVENTURE_BONUS = 20
PER_QUESTION = 5
CHALLENGE_STAKE = 25
REWARD_INTERVAL = 500


def level(earned):
    from app.services.level_rewards import level_number, zone_for
    number = level_number(earned)
    next_number = number + 1
    return {'name': zone_for(number), 'number': number,
        'next': {'name': zone_for(next_number), 'number': next_number,
            'starts_at': (next_number - 1) * REWARD_INTERVAL}}


def award_section(db, learner_id, path_id, topic_id):
    """Called only after the backend verifies a passing published topic quiz."""
    from app.services.xp import award_topic
    return award_topic(db, learner_id, path_id, topic_id)


def adventure_checkpoints(db, learner_id, path_id):
    """Every three published topics unlock a one-time bonus, verified from graded attempts."""
    import hashlib
    path = db.get(m.CertificationPath, path_id)
    if path is None or not path.is_published:
        raise HTTPException(404, 'Learning path not found')
    topics = db.scalars(select(m.PathTopic.topic_id).where(m.PathTopic.path_id == path_id)
        .order_by(m.PathTopic.position)).all()
    passed = set(db.scalars(select(m.QuizAttempt.topic_id).where(
        m.QuizAttempt.learner_id == learner_id, m.QuizAttempt.passed.is_(True),
        m.QuizAttempt.topic_id.in_(topics))).all())
    enrolled = db.get(m.LearnerPath, (learner_id, path_id)) is not None
    keys = {topic_id: 'adventure:' + hashlib.sha256(f'{learner_id}:{path_id}:{topic_id}'.encode()).hexdigest()
            for topic_id in topics[2::3]}
    claimed = set(db.scalars(select(m.CoinTransaction.idempotency_key).where(
        m.CoinTransaction.learner_id == learner_id,
        m.CoinTransaction.idempotency_key.in_(list(keys.values())))).all())
    return [{'topic_id': topic_id, 'after_topics': i + 1, 'eligible': enrolled and set(topics[:i + 1]) <= passed,
             'claimed': keys[topic_id] in claimed, 'xp': ADVENTURE_BONUS, '_key': keys[topic_id]}
            for i, topic_id in enumerate(topics) if (i + 1) % 3 == 0]


def claim_adventure_checkpoint(db, learner_id, path_id, topic_id):
    learner = db.get(m.Learner, learner_id)
    if learner is None or learner.is_demo:
        raise HTTPException(403, 'A learner account is required to claim this reward')
    wallet = locked_wallets(db, [learner_id])[learner_id]
    checkpoint = next((row for row in adventure_checkpoints(db, learner_id, path_id)
                       if row['topic_id'] == topic_id), None)
    if checkpoint is None:
        raise HTTPException(404, 'Bonus chest not found')
    if checkpoint['claimed']:
        return {'xp_awarded': 0, 'already_claimed': True}
    if not checkpoint['eligible']:
        raise HTTPException(409, 'Pass the preceding topic quizzes to unlock this bonus chest')
    entry(db, wallet, 'adventure_bonus', checkpoint['_key'], balance=ADVENTURE_BONUS,
          earned=ADVENTURE_BONUS, course_id=path_id)
    collect_debt(db, wallet, 'debt:' + checkpoint['_key'])
    db.flush()
    return {'xp_awarded': ADVENTURE_BONUS, 'already_claimed': False}


def ensure_wallet(db, learner_id):
    insert = sqlite_insert if db.bind.dialect.name == 'sqlite' else pg_insert
    db.execute(insert(m.CoinWallet).values(learner_id=learner_id,
        balance=WELCOME, reserved=0, earned=0, refund_debt=0).on_conflict_do_nothing(
            index_elements=['learner_id']))
    return db.get(m.CoinWallet, learner_id)


def locked_wallets(db, ids):
    ids = sorted(set(ids), key=str)
    for key in ids:
        ensure_wallet(db, key)
    return {row.learner_id: row for row in db.scalars(select(m.CoinWallet).where(
        m.CoinWallet.learner_id.in_(ids)).order_by(m.CoinWallet.learner_id).with_for_update()
        .execution_options(populate_existing=True)).all()}


def entry(db, wallet, kind, key, balance=0, reserved=0, earned=0, row=None, course_id=None, occurred_at=None, claimable=None, process_levels=True):
    if claimable is None:
        # Spend starter/login XP first. Genuine gross quiz rewards become
        # claimable; released reservations and unearned credits never do.
        losses = max(0, earned - balance)
        bonus = wallet.balance - wallet.claimable_xp
        claimable = earned - max(0, losses - bonus)
    previous_earned = wallet.earned
    wallet.claimable_xp += claimable
    wallet.balance += balance
    wallet.reserved += reserved
    wallet.earned += earned
    transaction = m.CoinTransaction(learner_id=wallet.learner_id, kind=kind,
        balance_delta=balance, reserved_delta=reserved, earned_delta=earned, claimable_delta=claimable,
        challenge_id=row.id if row else None, course_id=row.course_id if row else course_id,
        idempotency_key=key)
    if occurred_at is not None:
        transaction.created_at = occurred_at
    db.add(transaction)
    # The cursor is lazily initialized from the pre-award level, so launch never
    # retroactively grants rewards for levels already reached.
    if earned > 0 and process_levels:
        from app.services.level_rewards import process_level_ups
        process_level_ups(db, wallet, previous_earned)


def reserve(db, row, learner_id):
    stake = db.get(m.ChallengeCoinStake, row.id)
    if stake is None:
        stake = m.ChallengeCoinStake(challenge_id=row.id, coins_per_question=PER_QUESTION,
            challenger_reserved=False, recipient_reserved=False, status='reserved')
        db.add(stake); db.flush()
    attribute = 'challenger_reserved' if learner_id == row.challenger_id else 'recipient_reserved'
    if getattr(stake, attribute):
        return
    wallet = locked_wallets(db, [learner_id])[learner_id]
    amount = stake.reserved_amount
    if wallet.refund_debt or wallet.balance - wallet.reserved < amount:
        raise HTTPException(409, f'You need {amount} available XP to enter this challenge. Earn XP, convert coins back to XP, or wait for reserved XP to be released.')
    entry(db, wallet, 'reserve', f'reserve:{row.id}:{learner_id}', reserved=amount, row=row)
    setattr(stake, attribute, True)
    db.flush()


def question_changes(questions, first, second, amount, version=2):
    correctness = [(score_answer(q, first.get(q['id'])), score_answer(q, second.get(q['id']))) for q in questions]
    scores = [sum(pair[index] for pair in correctness) for index in (0, 1)]
    winner = (0 if scores[0] > scores[1] else 1) if scores[0] != scores[1] else None
    changes = []
    for question, (a, b) in zip(questions, correctness):
        first_answered = question['id'] in first
        second_answered = question['id'] in second
        if version >= 3:
            first_delta = amount if first_answered and a else -amount if first_answered or not second_answered else 0
            second_delta = amount if second_answered and b else -amount if second_answered or not first_answered else 0
            changes.append((first_delta, second_delta))
        elif version == 2 and winner is not None:
            changes.append(tuple((amount if correct else 0) if index == winner else (0 if correct else -amount)
                for index, correct in enumerate((a, b))))
        else:
            changes.append((0 if a and b else amount if a else -amount,
                            0 if a and b else amount if b else -amount))
    return changes


def reconcile(db, row):
    """Caller holds the challenge lock. Legacy challenges never acquire stakes."""
    stake = db.get(m.ChallengeCoinStake, row.id)
    if stake is None or stake.status != 'reserved' or row.status not in ('completed', 'declined', 'expired'):
        return
    participants = [row.challenger_id, row.recipient_id]
    wallets = locked_wallets(db, participants)
    changes = question_changes(row.snapshot['questions'], row.challenger_answers or {},
        row.recipient_answers or {}, stake.coins_per_question, stake.settlement_version) if row.status == 'completed' else []
    if stake.settlement_version >= 3:
        available = [wallets[key].balance - wallets[key].reserved +
            (stake.reserved_amount if reserved else 0)
            for key, reserved in zip(participants, (stake.challenger_reserved, stake.recipient_reserved))]
        applied_changes = []
        for first_delta, second_delta in changes:
            applied_pair = []
            for index, question_delta in enumerate((first_delta, second_delta)):
                applied = min(question_delta, available[index]) if question_delta > 0 else -min(-question_delta, available[index])
                available[index] += applied
                applied_pair.append(applied)
            applied_changes.append(tuple(applied_pair))
        changes = applied_changes
        if row.is_active_duel and changes:
            row.snapshot = {**row.snapshot, '_active_duel_question_xp_changes': [list(pair) for pair in changes]}
    for index, (key, reserved) in enumerate([(row.challenger_id, stake.challenger_reserved),
                                           (row.recipient_id, stake.recipient_reserved)]):
        if not reserved and not changes:
            continue
        wallet = wallets[key]
        if stake.settlement_version >= 3:
            delta = sum(item[index] for item in changes)
            earned = sum(max(0, item[index]) for item in changes)
        else:
            delta = sum(item[index] for item in changes)
            delta = max(delta, -(wallet.balance - wallet.reserved))
            earned = sum(max(0, item[index]) for item in changes)
        entry(db, wallet, 'challenge' if changes else 'release', f'settle:{row.id}:{key}',
            balance=delta, reserved=-stake.reserved_amount if reserved else 0,
            earned=earned, row=row)
        if wallet.refund_debt:
            collect_debt(db, wallet, f'debt-settle:{row.id}:{key}')
        if index == 0: stake.challenger_delta = delta
        else: stake.recipient_delta = delta
    stake.status = 'settled' if changes else 'released'
    stake.settled_at = datetime.now(timezone.utc)
    db.flush()


def reconcile_many(db, rows):
    pending = [row for row in rows if row.status in ('completed', 'declined', 'expired')
        and (stake := db.get(m.ChallengeCoinStake, row.id)) is not None and stake.status == 'reserved']
    if pending:
        locked_wallets(db, [key for row in pending for key in [row.challenger_id, row.recipient_id]])
    for row in pending: reconcile(db, row)


def correct_settlement(db, challenge_id):
    """Explicitly upgrade one settled challenge using immutable compensating ledger entries.

    The caller commits. Refuse corrections that would revoke earned milestones or spend
    reserved coins; those require a separate account reconciliation.
    """
    row = db.scalar(select(m.QuizChallenge).where(m.QuizChallenge.id == challenge_id).with_for_update())
    stake = db.scalar(select(m.ChallengeCoinStake).where(m.ChallengeCoinStake.challenge_id == challenge_id).with_for_update())
    if row is None or row.status != 'completed' or stake is None or stake.status != 'settled':
        raise HTTPException(409, 'A completed, settled coin challenge is required')
    if stake.currency_version != 2:
        raise HTTPException(409, 'Legacy coin settlements cannot change the new XP wallet')
    if stake.settlement_version == 2:
        return {'changed': False, 'adjustments': []}
    participants = [row.challenger_id, row.recipient_id]
    wallets = locked_wallets(db, participants)
    previous = question_changes(row.snapshot['questions'], row.challenger_answers or {}, row.recipient_answers or {}, stake.coins_per_question, 1)
    updated = question_changes(row.snapshot['questions'], row.challenger_answers or {}, row.recipient_answers or {}, stake.coins_per_question, 2)
    adjustments = []
    for index, person in enumerate(participants):
        original = db.scalar(select(m.CoinTransaction).where(m.CoinTransaction.idempotency_key == f'settle:{row.id}:{person}'))
        old_delta = sum(pair[index] for pair in previous)
        old_earned = sum(max(0, pair[index]) for pair in previous)
        delta = sum(pair[index] for pair in updated)
        earned = sum(max(0, pair[index]) for pair in updated)
        saved_delta = stake.challenger_delta if index == 0 else stake.recipient_delta
        if (original is None or original.learner_id != person or original.challenge_id != row.id
                or original.kind != 'challenge' or original.reserved_delta != -row.question_count * stake.coins_per_question
                or (original.balance_delta, original.earned_delta, saved_delta) != (old_delta, old_earned, old_delta)):
            raise HTTPException(409, 'The original settlement does not match its saved answers and ledger')
        balance_adjustment, earned_adjustment = delta - old_delta, earned - old_earned
        if earned_adjustment < 0 or wallets[person].balance + balance_adjustment < wallets[person].reserved:
            raise HTTPException(409, 'This correction needs a separate account reconciliation')
        # Refund only the earned XP actually consumed by the old settlement.
        # A refunded login-funded loss must return as nonclaimable login XP.
        old_eligible_loss = max(0, original.earned_delta - original.claimable_delta)
        eligible_adjustment = earned_adjustment + min(old_eligible_loss, max(0, balance_adjustment - earned_adjustment))
        adjustments.append((person, balance_adjustment, earned_adjustment, delta, eligible_adjustment))
    # Validate both accounts before writing either correction.
    for person, balance_adjustment, earned_adjustment, delta, eligible_adjustment in adjustments:
        if balance_adjustment or earned_adjustment:
            entry(db, wallets[person], 'challenge_adjustment', f'settlement-v2:{row.id}:{person}',
                balance=balance_adjustment, earned=earned_adjustment, row=row, claimable=eligible_adjustment)
            collect_debt(db, wallets[person], f'debt-settlement-v2:{row.id}:{person}')
        if person == row.challenger_id: stake.challenger_delta = delta
        else: stake.recipient_delta = delta
    stake.settlement_version = 2
    db.flush()
    return {'changed': True, 'adjustments': [{'learner_id': str(person), 'balance_adjustment': balance,
        'earned_adjustment': earned, 'challenge_result': delta} for person, balance, earned, delta, eligible in adjustments]}


def collect_debt(db, wallet, key):
    debit = min(wallet.balance - wallet.reserved, wallet.refund_debt)
    if debit:
        wallet.refund_debt -= debit
        entry(db, wallet, 'refund', key, balance=-debit)


def release_expired(db, learner_id):
    # Lock all relevant rows in deterministic order before touching any wallets.
    rows = db.scalars(select(m.QuizChallenge).join(m.ChallengeCoinStake).where(
        m.ChallengeCoinStake.status == 'reserved',
        (m.QuizChallenge.challenger_id == learner_id) | (m.QuizChallenge.recipient_id == learner_id),
        m.QuizChallenge.expires_at <= datetime.now(timezone.utc)).order_by(m.QuizChallenge.id)
        .with_for_update(of=m.QuizChallenge).execution_options(populate_existing=True)).all()
    for row in rows:
        if row.status in ('draft', 'pending', 'accepted'): row.status = 'expired'
    # Acquire all wallets in global order to avoid cross-challenge deadlocks.
    if rows:
        locked_wallets(db, [key for row in rows for key in [row.challenger_id, row.recipient_id]])
    for row in rows: reconcile(db, row)


def reward_view(row):
    return {'earned_threshold': row.earned_threshold, 'status': row.status,
        'gift_name': row.gift_name, 'voucher_code': row.voucher_code,
        'instructions': row.instructions, 'issued_at': row.issued_at}


def snapshot(db, learner_id):
    release_expired(db, learner_id)
    from app.services.xp import sync_mastery
    sync_mastery(db, learner_id)
    wallet = ensure_wallet(db, learner_id)
    return wallet_view(db, wallet)


def total_value(wallet, available=True):
    return wallet.balance - (wallet.reserved if available else 0)


def claimable_available(wallet):
    # Reservations can use either XP pool; never convert funds that are held.
    return min(wallet.claimable_xp, wallet.balance - wallet.reserved)


def wallet_view(db, wallet):
    learner_id = wallet.learner_id
    from app.services import level_rewards
    level_rewards.apply_due_expiries_and_reminders(db, learner_id=learner_id)
    db.flush()
    return {'currency_version': 2, 'base_unit': 'xp',
        'xp': {'available': wallet.balance - wallet.reserved, 'reserved': wallet.reserved, 'total': wallet.balance, 'earned': wallet.earned, 'starter_bonus': 100, 'login_bonus': 0,
            'claimable': claimable_available(wallet), 'claimable_total': wallet.claimable_xp,
            'bonus': wallet.balance - wallet.claimable_xp, 'bonus_available': max(0, wallet.balance - wallet.reserved - wallet.claimable_xp)},
        'total_value_xp': total_value(wallet, available=False), 'available_value_xp': total_value(wallet),
        'balance': wallet.balance, 'reserved': wallet.reserved,
        'available': wallet.balance - wallet.reserved, 'earned': wallet.earned,
        'refund_debt': wallet.refund_debt, 'level': level(wallet.earned),
        'xp_per_question': PER_QUESTION, 'xp_challenge_stake': CHALLENGE_STAKE,
        'next_reward_at': (wallet.earned // REWARD_INTERVAL + 1) * REWARD_INTERVAL,
        'level_rewards': [level_rewards.reward_view(row, reveal_code=True) for row in db.scalars(
            select(m.LevelReward).where(m.LevelReward.learner_id == learner_id)
            .order_by(m.LevelReward.level.desc())).all()],
        }


def leaderboard(db, actor, course_id, limit, offset, period='overall', timezone_name='UTC', now=None):
    from app.services.quiz_challenges import require_course, public_name
    if course_id is not None:
        require_course(db, actor.id, course_id)
    if period not in ('daily', 'overall'):
        raise HTTPException(422, 'Choose daily or overall rankings')
    bucket_ranking = course_id is None and period == 'overall'
    if bucket_ranking:
        # Match the header wallet's initialization and expired-reservation cleanup.
        release_expired(db, actor.id)
        ensure_wallet(db, actor.id)
        db.flush()
    day = start = end = None
    if period == 'daily':
        try:
            zone = ZoneInfo(timezone_name)
        except (ZoneInfoNotFoundError, ValueError):
            raise HTTPException(422, 'Choose a valid timezone')
        day = (now or datetime.now(timezone.utc)).astimezone(zone).date()
        start = datetime.combine(day, time.min, zone).astimezone(timezone.utc)
        end = datetime.combine(day + timedelta(days=1), time.min, zone).astimezone(timezone.utc)
    earnings_query = select(m.CoinTransaction.learner_id, func.sum(m.CoinTransaction.earned_delta).label('score')).where(m.CoinTransaction.currency_version == 2)
    if course_id is not None:
        earnings_query = earnings_query.where(m.CoinTransaction.course_id == course_id)
    if period == 'daily':
        earnings_query = earnings_query.where(m.CoinTransaction.created_at >= start, m.CoinTransaction.created_at < end)
    earned = earnings_query.group_by(m.CoinTransaction.learner_id).subquery()
    scores = select(m.Learner.id.label('learner_id'), m.Learner.profile_key, m.Learner.display_name, m.Learner.is_demo,
        m.LearnerPath.challenge_label if course_id is not None else literal(None).label('challenge_label'),
        func.coalesce(m.CoinWallet.earned, 0).label('lifetime_earned'),
        ((func.coalesce(m.CoinWallet.balance, WELCOME) - func.coalesce(m.CoinWallet.reserved, 0))
            if bucket_ranking else func.coalesce(earned.c.score, 0)).label('score'),
        func.coalesce(earned.c.score, 0).label('earned')).outerjoin(earned, earned.c.learner_id == m.Learner.id).outerjoin(
            m.CoinWallet, m.CoinWallet.learner_id == m.Learner.id).where(
        m.Learner.display_name.is_not(None), ~m.Learner.display_name.contains('@'))
    if course_id is not None:
        scores = scores.join(m.LearnerPath, m.LearnerPath.learner_id == m.Learner.id).where(
            m.LearnerPath.path_id == course_id, m.LearnerPath.status.in_(['in_progress', 'completed']))
    else:
        # Do not join enrollments: one learner may have earned coins in many courses.
        scores = scores.where((m.Learner.user_id.is_not(None)) | m.Learner.is_demo.is_(True))
    scores = scores.subquery()
    ranked = select(scores, func.dense_rank().over(order_by=scores.c.score.desc()).label('rank'),
        func.count().over(partition_by=func.lower(func.substr(func.trim(scores.c.display_name), 1, 80))).label('name_count')).subquery()
    rows = db.execute(select(ranked).order_by(ranked.c.score.desc(), ranked.c.display_name, ranked.c.learner_id)
        .offset(offset).limit(limit + 1)).mappings().all()
    mine = db.execute(select(ranked).where(ranked.c.learner_id == actor.id)).mappings().one_or_none()
    # Opaque recipient tokens preserve the existing selected-course permission checks.
    import secrets, hashlib
    # Fetch image availability/version only for the visible page. No artwork,
    # private appearance settings or learner IDs enter the ranking response.
    visible_ids = [row['learner_id'] for row in rows[:limit] if not row['is_demo']]
    pairs = db.execute(select(m.QuizChallengeBlock.blocker_id, m.QuizChallengeBlock.blocked_id).where(
        (m.QuizChallengeBlock.blocker_id == actor.id) | (m.QuizChallengeBlock.blocked_id == actor.id))).all()
    hidden = {second if first == actor.id else first for first, second in pairs}
    appearance = m.LearnerAppearance.appearance
    has_picture = or_(appearance['portrait_image'].as_string().is_not(None),
        and_(appearance['use_ai'].as_boolean().is_(True), appearance['ai_sprite']['image'].as_string().is_not(None)))
    versions = dict(db.execute(select(m.LearnerAppearance.learner_id, m.LearnerAppearance.updated_at).where(
        m.LearnerAppearance.learner_id.in_(visible_ids), has_picture)).all()) if visible_ids else {}
    items = []
    for row in rows[:limit]:
        token = None
        me = row['learner_id'] == actor.id
        if course_id is not None and not me and not row['is_demo'] and row['learner_id'] not in hidden:
            token = secrets.token_urlsafe(32)
            db.add(m.QuizChallengeSelection(token_hash=hashlib.sha256(token.encode()).hexdigest(),
                challenger_id=actor.id, recipient_id=row['learner_id'], course_id=course_id,
                expires_at=datetime.now(timezone.utc) + timedelta(minutes=10)))
        items.append({'display_name': public_name(SimpleNamespace(display_name=row['display_name'])),
            'rank': row['rank'], 'score': row['score'], 'earned': row['earned'], 'level': level(row['lifetime_earned'])['name'],
            'match_label': row['challenge_label'] if row['name_count'] > 1 and not me else None,
            'is_me': me, 'recipient_token': token, 'profile_key': row['profile_key'] if not row['is_demo'] else None})
        items[-1]['is_demo'] = row['is_demo']
        version = versions.get(row['learner_id']) if row['learner_id'] not in hidden else None
        nonce = hashlib.sha256(version.isoformat().encode()).hexdigest()[:12] if version else None
        items[-1]['avatar_url'] = f'/api/v1/learner-profiles/{row["profile_key"]}/avatar?v={nonce}' if nonce else None
    return {'items': items, 'my_rank': mine['rank'] if mine else None, 'my_earned': mine['earned'] if mine else 0,
        'metric': 'available_balance' if bucket_ranking else 'earned', 'my_score': mine['score'] if mine else 0,
        'period': period, 'course_id': course_id, 'scope': 'course' if course_id is not None else 'all_courses',
        'date': day.isoformat() if period == 'daily' else None, 'timezone': timezone_name,
        'window_start': start.isoformat() if period == 'daily' else None,
        'window_end': end.isoformat() if period == 'daily' else None,
        'next_offset': offset + limit if len(rows) > limit else None}
