"""Private challenges using course practice questions; legacy quiz history is preserved."""
import random
import secrets
import hashlib
from datetime import datetime, timedelta, timezone
from fastapi import HTTPException
from sqlalchemy import case, delete, exists, func, or_, select
from sqlalchemy.orm import Session
from sqlalchemy.exc import IntegrityError
from app import models as m
from app.services.challenge_practice import course_bank, public_question, score_answer
from app.services import coins

FORMATS = (5, 10)
ELIGIBLE_COURSE_STATUSES = ('in_progress', 'completed')


def now_utc():
    return datetime.now(timezone.utc)


def utc(value):
    return value if value.tzinfo else value.replace(tzinfo=timezone.utc)


def public_name(learner):
    name = (learner.display_name or '').strip() if learner else ''
    return name[:80] if name and '@' not in name else 'Learner'


def blocked(db, first, second):
    return db.scalar(select(m.QuizChallengeBlock).where(or_(
        (m.QuizChallengeBlock.blocker_id == first) & (m.QuizChallengeBlock.blocked_id == second),
        (m.QuizChallengeBlock.blocker_id == second) & (m.QuizChallengeBlock.blocked_id == first),
    ))) is not None


def lock_pair(db, first, second):
    # Lock in a stable order so simultaneous reciprocal invitations have one
    # clear winner and concurrent accept/create actions cannot double-book.
    db.scalars(select(m.Learner).where(m.Learner.id.in_([first, second])).order_by(m.Learner.id).with_for_update()).all()


def require_course(db, learner_id, course_id, lock=False):
    query = select(m.LearnerPath).join(m.CertificationPath, m.CertificationPath.id == m.LearnerPath.path_id).join(
        m.Learner, m.Learner.id == m.LearnerPath.learner_id,
    ).join(m.CloudpathUser, m.CloudpathUser.id == m.Learner.user_id).where(
        m.LearnerPath.learner_id == learner_id, m.LearnerPath.path_id == course_id,
        m.LearnerPath.status.in_(ELIGIBLE_COURSE_STATUSES), m.CertificationPath.is_published.is_(True),
        m.Learner.is_demo.is_(False),
    ).execution_options(populate_existing=True)
    if lock:
        query = query.with_for_update(of=m.LearnerPath)
    enrollment = db.scalar(query)
    if enrollment is None:
        raise HTTPException(403, 'Enrollment in this published course is required')
    return enrollment


def courses(db, actor):
    rows = db.execute(select(m.CertificationPath, m.LearnerPath.challenge_label, m.LearnerPath.status).join(
        m.LearnerPath, m.LearnerPath.path_id == m.CertificationPath.id).where(
        m.LearnerPath.learner_id == actor.id, m.LearnerPath.status.in_(ELIGIBLE_COURSE_STATUSES),
        m.CertificationPath.is_published.is_(True),
    ).order_by(m.CertificationPath.name)).all()
    return [{'id': path.id, 'name': path.name, 'my_match_label': label, 'status': status} for path, label, status in rows]


ACTIVE_WINDOW = timedelta(seconds=60)
ONLINE_WINDOW = timedelta(minutes=2)
QUIZ_INVITATION_WINDOW = timedelta(hours=48)


def recommendations(db: Session, actor: m.Learner, course_id=None, *, active_only=False, name='', limit=100):
    """Only authenticated, unblocked learners in a shared published course.

    Each shared course has its own short-lived selection token. No learner IDs
    are exposed, and the eventual send still revalidates the token and access.
    """
    mine = {item['id']: item for item in courses(db, actor)}
    if course_id:
        require_course(db, actor.id, course_id)
        mine = {course_id: mine[course_id]}
    now = now_utc()
    wallet = coins.ensure_wallet(db, actor.id)
    available = wallet.balance - wallet.reserved
    minimum = 5 if active_only else coins.CHALLENGE_STAKE
    reason = None
    if available < minimum or wallet.refund_debt:
        reason = f'You need at least {minimum} available XP to challenge. Study a course to earn XP.'
    playing = db.scalar(select(m.QuizChallenge.id).where(
        or_(m.QuizChallenge.challenger_id == actor.id, m.QuizChallenge.recipient_id == actor.id),
        m.QuizChallenge.is_active_duel.is_(True), m.QuizChallenge.status == 'accepted',
        m.QuizChallenge.expires_at > now).limit(1))
    if active_only and playing:
        reason = 'Finish your live match before sending another challenge.'
    result = {'users': [], 'has_more': False, 'can_challenge': reason is None, 'available_xp': available,
              'challenge_block_reason': reason, 'observed_at': now.isoformat()}
    if not mine or actor.is_demo or (active_only and playing):
        db.commit()
        return result
    seen = select(m.QuizChallengePresence.learner_id,
        func.max(m.QuizChallengePresence.last_seen_at).label('last_seen_at')).group_by(
        m.QuizChallengePresence.learner_id).subquery()
    blocked_pair = exists(select(m.QuizChallengeBlock.blocker_id).where(or_(
        (m.QuizChallengeBlock.blocker_id == actor.id) & (m.QuizChallengeBlock.blocked_id == m.Learner.id),
        (m.QuizChallengeBlock.blocked_id == actor.id) & (m.QuizChallengeBlock.blocker_id == m.Learner.id))))
    query = select(m.Learner, m.LearnerPath, seen.c.last_seen_at, m.CoinWallet.earned,
        m.CoinWallet.balance, m.CoinWallet.reserved, m.CoinWallet.refund_debt).join(
        m.CloudpathUser, m.CloudpathUser.id == m.Learner.user_id).join(
        m.LearnerPath, m.LearnerPath.learner_id == m.Learner.id).join(
        m.CoinWallet, m.CoinWallet.learner_id == m.Learner.id, isouter=True).outerjoin(
        seen, seen.c.learner_id == m.Learner.id).where(
        m.Learner.id != actor.id, m.Learner.is_demo.is_(False),
        m.LearnerPath.path_id.in_(mine), m.LearnerPath.status.in_(ELIGIBLE_COURSE_STATUSES),
        m.Learner.display_name.is_not(None), func.trim(m.Learner.display_name) != '',
        ~m.Learner.display_name.contains('@'), ~blocked_pair)
    if active_only:
        query = query.where(m.CoinWallet.balance - m.CoinWallet.reserved >= minimum,
            m.CoinWallet.refund_debt == 0)
    if name.strip():
        query = query.where(func.lower(m.Learner.display_name).contains(name.strip().lower(), autoescape=True))
    if active_only:
        in_match = exists(select(m.QuizChallenge.id).where(
            or_(m.QuizChallenge.challenger_id == m.Learner.id, m.QuizChallenge.recipient_id == m.Learner.id),
            m.QuizChallenge.is_active_duel.is_(True), m.QuizChallenge.status == 'accepted', m.QuizChallenge.expires_at > now))
        duplicate = exists(select(m.QuizChallenge.id).where(
            or_((m.QuizChallenge.challenger_id == actor.id) & (m.QuizChallenge.recipient_id == m.Learner.id),
                (m.QuizChallenge.recipient_id == actor.id) & (m.QuizChallenge.challenger_id == m.Learner.id)),
            m.QuizChallenge.course_id == m.LearnerPath.path_id, m.QuizChallenge.is_active_duel.is_(True),
            m.QuizChallenge.status.in_(['draft', 'pending', 'accepted']), m.QuizChallenge.expires_at > now))
        query = query.where(seen.c.last_seen_at >= now - ACTIVE_WINDOW, ~in_match, ~duplicate)
    ranked = query.with_only_columns(m.Learner.id, maintain_column_froms=True).group_by(
        m.Learner.id, m.Learner.display_name, seen.c.last_seen_at).order_by(
        case((seen.c.last_seen_at >= now - ONLINE_WINDOW, 0), else_=1),
        func.count().desc(), func.lower(m.Learner.display_name), m.Learner.id).limit(limit + 1)
    ids = list(db.scalars(ranked).all())
    result['has_more'] = len(ids) > limit
    ids = ids[:limit]
    rows = db.execute(query.where(m.Learner.id.in_(ids)).order_by(m.LearnerPath.path_id)).all() if ids else []
    # Fetch image references in one batch; private artwork stays behind the
    # existing authenticated avatar endpoint.
    appearance = m.LearnerAppearance.appearance
    has_picture = case((appearance['use_ai'].as_boolean().is_(True),
        appearance['ai_sprite']['image'].as_string().is_not(None)),
        else_=appearance['portrait_image'].as_string().is_not(None))
    versions = dict(db.execute(select(m.LearnerAppearance.learner_id, m.LearnerAppearance.updated_at).where(
        m.LearnerAppearance.learner_id.in_(ids), has_picture)).all()) if ids else {}
    people = {}
    db.execute(delete(m.QuizChallengeSelection).where(m.QuizChallengeSelection.expires_at <= now).execution_options(synchronize_session='fetch'))
    for person, enrollment, last_seen, earned_xp, balance, reserved, refund_debt in rows:
        key = str(person.id)
        if key not in people:
            version = versions.get(person.id)
            nonce = hashlib.sha256(version.isoformat().encode()).hexdigest()[:12] if version else None
            people[key] = {'selection_key': hashlib.sha256(f'{actor.id}:{person.id}:{active_only}'.encode()).hexdigest(),
                'display_name': public_name(person), 'match_label': enrollment.challenge_label,
                'xp': earned_xp, 'available_xp': max(0, (balance or 0) - (reserved or 0)),
                'challenge_eligible': balance is not None and not refund_debt and balance - (reserved or 0) >= minimum,
                'required_xp': minimum,
                'avatar_url': f'/api/v1/learner-profiles/{person.profile_key}/avatar?v={nonce}' if nonce else None,
                'status': 'active' if last_seen and utc(last_seen) >= now - ONLINE_WINDOW else 'offline',
                'last_seen_at': utc(last_seen).isoformat() if last_seen else None, 'shared_courses': []}
        token = secrets.token_urlsafe(32)
        db.add(m.QuizChallengeSelection(token_hash=hashlib.sha256(token.encode()).hexdigest(),
            challenger_id=actor.id, recipient_id=person.id, course_id=enrollment.path_id,
            active_only=active_only, expires_at=now + timedelta(minutes=10)))
        people[key]['shared_courses'].append({'id': enrollment.path_id, 'name': mine[enrollment.path_id]['name'],
            'status': mine[enrollment.path_id]['status'], 'opponent_status': enrollment.status,
            'selection_token': token})
        people[key].setdefault('selection_token', token)
    result['users'] = [people[str(key)] for key in ids if str(key) in people]
    name_counts = {}
    for person in result['users']:
        key = person['display_name'].casefold()
        name_counts[key] = name_counts.get(key, 0) + 1
    for person in result['users']:
        if name_counts[person['display_name'].casefold()] == 1:
            person['match_label'] = None
    db.commit()
    return result


def active_users(db: Session, actor: m.Learner, course_id: str):
    return recommendations(db, actor, course_id, active_only=True, limit=100)


def touch_presence(db: Session, actor_id, course_id=None):
    """A heartbeat from any connected session refreshes application presence."""
    from sqlalchemy.dialects.postgresql import insert as pg_insert
    from sqlalchemy.dialects.sqlite import insert as sqlite_insert
    query = select(m.LearnerPath.path_id).join(m.CertificationPath).where(
        m.LearnerPath.learner_id == actor_id, m.LearnerPath.status.in_(ELIGIBLE_COURSE_STATUSES),
        m.CertificationPath.is_published.is_(True)).order_by(m.LearnerPath.path_id)
    if course_id:
        require_course(db, actor_id, course_id)
        query = query.where(m.LearnerPath.path_id == course_id)
    ids = db.scalars(query).all()
    now = now_utc()
    if ids:
        insert = sqlite_insert if db.bind.dialect.name == 'sqlite' else pg_insert
        statement = insert(m.QuizChallengePresence).values([
            {'learner_id': actor_id, 'course_id': key, 'last_seen_at': now} for key in ids])
        db.execute(statement.on_conflict_do_update(index_elements=['learner_id', 'course_id'],
            set_={'last_seen_at': statement.excluded.last_seen_at},
            where=m.QuizChallengePresence.last_seen_at < statement.excluded.last_seen_at))
    return now


def heartbeat(db: Session, actor: m.Learner, course_id=None):
    now = touch_presence(db, actor.id, course_id)
    db.commit()
    return {'online': True, 'last_seen_at': now.isoformat()}


def search(db: Session, actor: m.Learner, course_id: str, name: str):
    require_course(db, actor.id, course_id)
    db.scalar(select(m.Learner).where(m.Learner.id == actor.id).with_for_update(key_share=True))
    now = now_utc()
    rate = db.get(m.QuizChallengeSearchLimit, actor.id)
    if rate is None:
        rate = m.QuizChallengeSearchLimit(learner_id=actor.id, window_start=now, requests=0)
        db.add(rate)
    elif utc(rate.window_start) <= now - timedelta(minutes=1):
        rate.window_start = now; rate.requests = 0
    if rate.requests >= 60:
        raise HTTPException(429, 'Search limit reached. Try again in a minute.')
    rate.requests += 1
    db.execute(delete(m.QuizChallengeSelection).where(m.QuizChallengeSelection.expires_at <= now).execution_options(synchronize_session='fetch'))
    query_name = name.strip().lower()
    if len(query_name) < 2 or len(query_name) > 80 or '@' in query_name:
        db.commit()
        return []
    blocked_pair = exists(select(m.QuizChallengeBlock.blocker_id).where(or_(
        (m.QuizChallengeBlock.blocker_id == actor.id) & (m.QuizChallengeBlock.blocked_id == m.Learner.id),
        (m.QuizChallengeBlock.blocker_id == m.Learner.id) & (m.QuizChallengeBlock.blocked_id == actor.id),
    )))
    incoming = select(func.count()).select_from(m.QuizChallenge).where(
        m.QuizChallenge.recipient_id == m.Learner.id, m.QuizChallenge.status == 'pending',
        m.QuizChallenge.expires_at > now,
    ).correlate(m.Learner).scalar_subquery()
    query = select(m.Learner, m.LearnerPath.challenge_label).join(m.CloudpathUser, m.CloudpathUser.id == m.Learner.user_id).join(
        m.LearnerPath, m.LearnerPath.learner_id == m.Learner.id).where(
        m.LearnerPath.path_id == course_id, m.LearnerPath.status.in_(ELIGIBLE_COURSE_STATUSES),
        m.Learner.id != actor.id, ~blocked_pair, incoming < 20,
        m.Learner.is_demo.is_(False),
        m.Learner.display_name.is_not(None), ~m.Learner.display_name.contains('@'),
        func.lower(m.Learner.display_name).contains(query_name, autoescape=True),
    ).order_by(func.lower(m.Learner.display_name), m.LearnerPath.challenge_label)
    matches = db.execute(query.limit(20)).all()
    normalized_name = func.lower(func.substr(func.trim(m.Learner.display_name), 1, 80))
    counts = query.with_only_columns(normalized_name, func.count(), maintain_column_froms=True).order_by(None).group_by(normalized_name)
    names = dict(db.execute(counts).all())
    results = []
    for person, label in matches:
        token = secrets.token_urlsafe(32)
        db.add(m.QuizChallengeSelection(token_hash=hashlib.sha256(token.encode()).hexdigest(),
            challenger_id=actor.id, recipient_id=person.id, course_id=course_id,
            expires_at=now + timedelta(minutes=10)))
        results.append({'selection_token': token, 'display_name': public_name(person),
            'match_label': label if names.get(public_name(person).lower(), 0) > 1 else None})
    db.commit()
    return results


def eligible_snapshot(db, quiz_id):
    quiz = db.get(m.Quiz, quiz_id)
    if quiz is None or quiz.status != 'published':
        raise HTTPException(404, 'Published topic quiz not found')
    available = db.scalar(select(m.PathTopic.topic_id).join(m.CertificationPath, m.CertificationPath.id == m.PathTopic.path_id).where(
        m.PathTopic.topic_id == quiz.topic_id, m.CertificationPath.is_published.is_(True),
    ).limit(1))
    if available is None:
        raise HTTPException(404, 'Published topic quiz not found')
    questions = db.scalars(select(m.Question).where(
        m.Question.quiz_id == quiz.id, m.Question.topic_id == quiz.topic_id, m.Question.status == 'published',
    ).order_by(m.Question.position)).all()
    snapshots = []
    for question in questions:
        options = db.scalars(select(m.QuestionOption).where(m.QuestionOption.question_id == question.id).order_by(m.QuestionOption.position)).all()
        correct = [item for item in options if item.is_correct]
        if len(options) < 2 or len(correct) != 1:
            continue
        snapshots.append({'id': str(question.id), 'prompt': question.prompt,
            'options': [{'id': str(item.id), 'text': item.option_text} for item in options],
            'correct_option_id': str(correct[0].id), 'explanation': question.explanation or ''})
    return quiz, snapshots


def eligible_quizzes(db, actor, course_id):
    require_course(db, actor.id, course_id)
    items = []
    for quiz in db.scalars(select(m.Quiz).join(m.PathTopic, m.PathTopic.topic_id == m.Quiz.topic_id).where(m.Quiz.status == 'published', m.PathTopic.path_id == course_id).order_by(m.Quiz.title)).all():
        try:
            _, questions = eligible_snapshot(db, quiz.id)
        except HTTPException:
            continue
        formats = [count for count in FORMATS if count <= len(questions)]
        if formats:
            topic = db.get(m.Topic, quiz.topic_id)
            items.append({'id': str(quiz.id), 'title': quiz.title, 'topic': topic.title, 'formats': formats})
    return items


def practice_bank(db, actor, course_id):
    require_course(db, actor.id, course_id)
    bank, questions = course_bank(db, course_id)
    return {'available': bank is not None and len(questions) >= 5,
        'eligible_question_count': len(questions), 'question_count': 5}


def expire(row, now, db=None):
    if row.status == 'accepted' and db is not None:
        advance_live(db, row)
    if row.is_active_duel and row.status == 'pending' and db is not None:
        wallet = db.get(m.CoinWallet, row.challenger_id)
        if wallet is not None and wallet.balance - wallet.reserved < 5:
            row.status = 'expired'
            return
    if row.status in ('draft', 'pending', 'accepted') and utc(row.expires_at) <= now:
        row.status = 'expired'


def visible_to(actor_id):
    return or_(m.QuizChallenge.challenger_id == actor_id,
        (m.QuizChallenge.recipient_id == actor_id) & or_(m.QuizChallenge.challenger_first.is_(False), m.QuizChallenge.sent_at.is_not(None)))


def owned_challenge(db, challenge_id, actor_id, active_duel=None):
    filters = [m.QuizChallenge.id == challenge_id, visible_to(actor_id)]
    if active_duel is not None:
        filters.append(m.QuizChallenge.is_active_duel.is_(active_duel))
    row = db.scalar(select(m.QuizChallenge).where(*filters
    ).with_for_update().execution_options(populate_existing=True))
    if row is None:
        raise HTTPException(404, 'Quiz challenge not found')
    advance_live(db, row)
    expire(row, now_utc(), db)
    return row


def notify(db, row, learner_id, kind):
    db.add(m.QuizChallengeNotification(learner_id=learner_id, challenge_id=row.id, kind=kind))


def check_delivery(db, row):
    for participant_id in sorted([row.challenger_id, row.recipient_id]):
        require_course(db, participant_id, row.course_id, lock=True)
    if blocked(db, row.challenger_id, row.recipient_id):
        raise HTTPException(409, 'This invitation is unavailable')
    if row.snapshot.get('source') == 'practice_exam':
        bank, eligible = course_bank(db, row.course_id, row.question_set_id) if row.question_set_id else (None, [])
        if bank is None:
            raise HTTPException(409, 'The practice bank is no longer available in this course')
    else:
        quiz = db.get(m.Quiz, row.quiz_id) if row.quiz_id else None
        if quiz is None or db.get(m.PathTopic, (row.course_id, quiz.topic_id)) is None:
            raise HTTPException(409, 'The quiz is no longer available in this course')
        _, eligible = eligible_snapshot(db, row.quiz_id)
    if not {q['id'] for q in row.snapshot['questions']}.issubset({q['id'] for q in eligible}):
        raise HTTPException(409, 'The question bank changed. Decline this invitation and request a new challenge.')


def view(db, row, actor_id, details=True):
    if row.is_active_duel and row.status == 'accepted' and row.question_started_at is None:
        ready = dict(row.snapshot.get('_active_duel_ready', {}))
        ready['challenger' if actor_id == row.challenger_id else 'recipient'] = True
        row.snapshot = {**row.snapshot, '_active_duel_ready': ready}
        if ready.get('challenger') and ready.get('recipient'):
            row.question_started_at = now_utc()
            row.expires_at = row.question_started_at + timedelta(seconds=60)
    advance_live(db, row)
    coins.reconcile(db, row)
    is_sender = row.challenger_id == actor_id
    opponent_id = row.recipient_id if is_sender else row.challenger_id
    opponent = db.get(m.Learner, opponent_id)
    opponent_enrollment = db.get(m.LearnerPath, (opponent_id, row.course_id)) if row.course_id else None
    prefix = 'challenger' if is_sender else 'recipient'
    other = 'recipient' if is_sender else 'challenger'
    submitted = getattr(row, f'{prefix}_submitted_at') is not None
    reveal = row.status == 'completed' or (row.status == 'expired' and row.accepted_at is not None)
    data = {'id': str(row.id), 'quiz_title': row.quiz_title, 'topic': row.topic_title,
        'question_count': row.question_count, 'status': row.status, 'direction': 'sent' if is_sender else 'received',
        'active_duel': row.is_active_duel,
        'waiting_for_opponent': row.is_active_duel and row.status == 'accepted' and row.question_started_at is None,
        'opponent': {'display_name': public_name(opponent), 'match_label': row.snapshot.get('recipient_label' if is_sender else 'challenger_label') or (opponent_enrollment.challenge_label if opponent_enrollment else None)}, 'course_name': row.course_name or 'Earlier challenge',
        'created_at': utc(row.created_at).isoformat(), 'expires_at': utc(row.expires_at).isoformat(),
        'challenger_first': row.challenger_first, 'sent_at': utc(row.sent_at).isoformat() if row.sent_at else None,
        'my_submitted': submitted, 'challenger_submitted': row.challenger_submitted_at is not None,
        'blocked_by_me': db.get(m.QuizChallengeBlock, (actor_id, opponent_id)) is not None,
        'current_question': row.current_question,
        'question_deadline_at': (utc(row.question_started_at) + timedelta(seconds=10)).isoformat() if row.is_active_duel and row.status == 'accepted' and row.question_started_at else None,
        'results': None}
    stake = db.get(m.ChallengeCoinStake, row.id)
    coin_changes = []
    my_index = 0 if is_sender else 1
    if stake:
        coin_changes = coins.question_changes(row.snapshot['questions'], row.challenger_answers or {}, row.recipient_answers or {},
            stake.coins_per_question, stake.settlement_version) if reveal and stake.status == 'settled' else []
        saved_active_changes = row.snapshot.get('_active_duel_question_xp_changes') if row.is_active_duel else None
        if saved_active_changes and len(saved_active_changes) == len(coin_changes):
            coin_changes = [tuple(pair) for pair in saved_active_changes]
        my_reserved = stake.challenger_reserved if is_sender else stake.recipient_reserved
        data['xp_stake'] = {'unit': 'XP', 'per_question': stake.coins_per_question,
            'stake': stake.reserved_amount, 'status': stake.status,
            'settlement_version': stake.settlement_version,
            'my_earned': sum(max(0, pair[my_index]) for pair in coin_changes) if reveal else None,
            'my_lost': sum(max(0, -pair[my_index]) for pair in coin_changes) if reveal else None,
            'reserved_returned': stake.reserved_amount if reveal and my_reserved and stake.status != 'reserved' else None,
            'my_delta': (stake.challenger_delta if is_sender else stake.recipient_delta) if reveal else None}
    # Older invitations were sent before the challenger answered. Let that
    # challenger finish the saved five questions while acceptance is pending.
    pending_sender = row.status == 'pending' and is_sender and row.challenger_submitted_at is None
    if details and row.status == 'accepted' and row.is_active_duel and row.question_started_at is not None and row.current_question < row.question_count:
        question = row.snapshot['questions'][row.current_question]
        mine = row.challenger_answers if is_sender else row.recipient_answers
        theirs = row.recipient_answers if is_sender else row.challenger_answers
        data['questions'] = [public_question(question, redact_answer_metadata=row.is_active_duel)]
        data['my_current_answer'] = (mine or {}).get(question['id'])
        data['my_current_answer_submitted'] = question['id'] in (mine or {})
        data['opponent_current_answer'] = (theirs or {}).get(question['id'])
        data['opponent_current_answer_submitted'] = question['id'] in (theirs or {})
    elif details and ((row.status == 'draft' and is_sender or pending_sender)
            or (row.status == 'accepted' and not row.is_active_duel)) and not submitted:
        data['questions'] = [public_question(q, redact_answer_metadata=True) for q in row.snapshot['questions']]
    if reveal:
        mine = getattr(row, f'{prefix}_score') or 0
        theirs = getattr(row, f'{other}_score') or 0
        outcome = 'unfinished' if row.status == 'expired' else 'tie' if mine == theirs else 'won' if mine > theirs else 'lost'
        data['results'] = {'my_score': mine, 'opponent_score': theirs, 'outcome': outcome,
            'my_finished': submitted, 'opponent_finished': getattr(row, f'{other}_submitted_at') is not None}
        if details:
            from app.services.subscriptions import premium_expiry
            data['review_available'] = premium_expiry(db, actor_id) is not None
        if data.get('review_available'):
            my_answers = getattr(row, f'{prefix}_answers') or {}
            their_answers = getattr(row, f'{other}_answers') or {}
            if row.is_active_duel:
                # Live Active Users duels only reveal the learner's own answer
                # and grading result. Never serialize the answer key/explanation.
                question_changes = coin_changes or [(0, 0)] * len(row.snapshot['questions'])
                data['review'] = [{**public_question(q, redact_answer_metadata=True), 'my_answer': my_answers.get(q['id']),
                    'is_correct': score_answer(q, my_answers.get(q['id'])), 'xp_change': question_changes[index][my_index]}
                    for index, q in enumerate(row.snapshot['questions'])]
            else:
                data['review'] = [{**public_question(q), 'correct_response': q.get('correct_response', q.get('correct_option_id')),
                    'explanation': q.get('explanation', ''), 'my_answer': my_answers.get(q['id']), 'opponent_answer': their_answers.get(q['id']),
                    'is_correct': score_answer(q, my_answers.get(q['id']))} for q in row.snapshot['questions']]
    return data


def finish(db, row, actor_id):
    data = view(db, row, actor_id)
    db.commit()
    return data


def advance_live(db, row):
    """Advance a duel once both answers arrive or its ten-second question ends."""
    if not row.is_active_duel or row.status != 'accepted' or row.question_started_at is None:
        return
    now = now_utc()
    while row.current_question < row.question_count:
        question = row.snapshot['questions'][row.current_question]
        first = row.challenger_answers or {}
        second = row.recipient_answers or {}
        deadline = utc(row.question_started_at) + timedelta(seconds=10) if row.question_started_at else now
        if now >= deadline:
            drafts = dict(row.snapshot.get('_active_duel_draft_answers', {}))
            question_drafts = drafts.get(question['id'], {})
            for key, role in (('challenger_answers', 'challenger'), ('recipient_answers', 'recipient')):
                answers = dict(getattr(row, key) or {})
                draft_response = question_drafts.get(role)
                if question['id'] not in answers and role in question_drafts and draft_response not in (None, '', [], {}):
                    answers[question['id']] = draft_response
                    setattr(row, key, answers)
            drafts.pop(question['id'], None)
            snapshot = dict(row.snapshot)
            if drafts:
                snapshot['_active_duel_draft_answers'] = drafts
            else:
                snapshot.pop('_active_duel_draft_answers', None)
            row.snapshot = snapshot
            first = row.challenger_answers or {}
            second = row.recipient_answers or {}
        both_answered = question['id'] in first and question['id'] in second
        if not both_answered and now < deadline:
            break
        if both_answered:
            drafts = dict(row.snapshot.get('_active_duel_draft_answers', {}))
            if question['id'] in drafts:
                drafts.pop(question['id'], None)
                snapshot = dict(row.snapshot)
                if drafts:
                    snapshot['_active_duel_draft_answers'] = drafts
                else:
                    snapshot.pop('_active_duel_draft_answers', None)
                row.snapshot = snapshot
        row.current_question += 1
        if row.current_question >= row.question_count:
            row.status = 'completed'
            row.challenger_score = sum(score_answer(q, first.get(q['id'])) for q in row.snapshot['questions'])
            row.recipient_score = sum(score_answer(q, second.get(q['id'])) for q in row.snapshot['questions'])
            row.challenger_submitted_at = row.challenger_submitted_at or now
            row.recipient_submitted_at = row.recipient_submitted_at or now
            for learner_id in [row.challenger_id, row.recipient_id]:
                notify(db, row, learner_id, 'results')
            coins.reconcile(db, row)
            break
        row.question_started_at = now if both_answered else deadline


def answer_live(db, actor, challenge_id, payload):
    invitation = db.scalar(select(m.QuizChallenge).where(m.QuizChallenge.id == challenge_id, visible_to(actor.id), m.QuizChallenge.is_active_duel.is_(True)))
    if invitation is None:
        raise HTTPException(404, 'Quiz challenge not found')
    lock_pair(db, invitation.challenger_id, invitation.recipient_id)
    row = owned_challenge(db, challenge_id, actor.id, active_duel=True)
    advance_live(db, row)
    key = 'challenger_answers' if row.challenger_id == actor.id else 'recipient_answers'
    answers = dict(getattr(row, key) or {})
    if str(payload.question_id) in answers:
        return finish(db, row, actor.id)
    if row.status != 'accepted':
        raise HTTPException(409, 'This challenge is not accepting answers.')
    question = row.snapshot['questions'][row.current_question]
    if str(payload.question_id) != question['id']:
        raise HTTPException(409, 'That question is no longer active.')
    response = payload.response if payload.response is not None else str(payload.selected_option_id) if payload.selected_option_id else None
    role = 'challenger' if row.challenger_id == actor.id else 'recipient'
    if payload.draft:
        drafts = dict(row.snapshot.get('_active_duel_draft_answers', {}))
        question_drafts = dict(drafts.get(question['id'], {}))
        if response in (None, '', [], {}):
            question_drafts.pop(role, None)
        else:
            question_drafts[role] = response
        if question_drafts:
            drafts[question['id']] = question_drafts
        else:
            drafts.pop(question['id'], None)
        snapshot = dict(row.snapshot)
        if drafts:
            snapshot['_active_duel_draft_answers'] = drafts
        else:
            snapshot.pop('_active_duel_draft_answers', None)
        row.snapshot = snapshot
        return finish(db, row, actor.id)
    answers[question['id']] = response
    setattr(row, key, answers)
    drafts = dict(row.snapshot.get('_active_duel_draft_answers', {}))
    question_drafts = dict(drafts.get(question['id'], {}))
    question_drafts.pop(role, None)
    if question_drafts:
        drafts[question['id']] = question_drafts
    else:
        drafts.pop(question['id'], None)
    snapshot = dict(row.snapshot)
    if drafts:
        snapshot['_active_duel_draft_answers'] = drafts
    else:
        snapshot.pop('_active_duel_draft_answers', None)
    row.snapshot = snapshot
    advance_live(db, row)
    return finish(db, row, actor.id)


def create(db, actor, payload, active_duel=False):
    require_course(db, actor.id, payload.course_id)
    selection = db.get(m.QuizChallengeSelection, hashlib.sha256(payload.recipient_token.encode()).hexdigest())
    if selection is None or selection.challenger_id != actor.id or selection.course_id != payload.course_id or selection.active_only != active_duel or utc(selection.expires_at) <= now_utc():
        raise HTTPException(422, 'Search again and select a learner from this course')
    recipient_id = selection.recipient_id
    if actor.id == recipient_id:
        raise HTTPException(422, 'You cannot challenge yourself')
    lock_pair(db, actor.id, recipient_id)
    # Serialize sends and retries against the same learner's XP balance.
    db.scalar(select(m.Learner).where(m.Learner.id == actor.id).with_for_update())
    if utc(selection.expires_at) <= now_utc():
        raise HTTPException(422, 'Search again and select a learner from this course')
    if payload.request_id:
        prior = db.scalar(select(m.QuizChallenge).where(m.QuizChallenge.challenger_id == actor.id,
            m.QuizChallenge.request_id == payload.request_id).with_for_update().execution_options(populate_existing=True))
        if prior:
            if prior.recipient_id != recipient_id or prior.course_id != payload.course_id or prior.is_active_duel != active_duel:
                raise HTTPException(409, 'This send request was already used for a different challenge.')
            expire(prior, now_utc(), db)
            return finish(db, prior, actor.id)
    enrollments = db.scalars(select(m.LearnerPath).where(
        m.LearnerPath.learner_id.in_([actor.id, recipient_id]), m.LearnerPath.path_id == payload.course_id,
    ).order_by(m.LearnerPath.learner_id).with_for_update().execution_options(populate_existing=True)).all()
    recipient = db.scalar(select(m.Learner).join(m.CloudpathUser, m.CloudpathUser.id == m.Learner.user_id).where(
        m.Learner.id == recipient_id,
    ))
    if len(enrollments) != 2 or any(row.status not in ELIGIBLE_COURSE_STATUSES for row in enrollments) or recipient is None or recipient.is_demo or actor.is_demo or blocked(db, actor.id, recipient_id):
        raise HTTPException(422, 'This learner is no longer eligible for a challenge in this course')
    course = db.get(m.CertificationPath, payload.course_id)
    if not course or not course.is_published:
        raise HTTPException(422, 'This course is unavailable')
    now = now_utc()
    if selection.active_only and not db.scalar(select(m.QuizChallengePresence.learner_id).where(
            m.QuizChallengePresence.learner_id == recipient_id,
            m.QuizChallengePresence.last_seen_at >= now - ACTIVE_WINDOW)):
        raise HTTPException(409, 'This learner is unavailable: they have been offline for more than a minute. Choose another active learner.')
    wallets = coins.locked_wallets(db, [actor.id, recipient_id])
    challenger_wallet, recipient_wallet = wallets[actor.id], wallets[recipient_id]
    minimum_xp = 5 if active_duel else coins.CHALLENGE_STAKE
    if challenger_wallet.refund_debt or challenger_wallet.balance - challenger_wallet.reserved < minimum_xp:
        raise HTTPException(409, f'You need at least {minimum_xp} available XP to challenge. Study a course to earn more XP.')
    if recipient_wallet.refund_debt or recipient_wallet.balance - recipient_wallet.reserved < minimum_xp:
        raise HTTPException(409, 'This learner is no longer eligible for a challenge.')
    if active_duel:
        in_match = db.scalar(select(m.QuizChallenge.id).where(
            or_(m.QuizChallenge.challenger_id.in_([actor.id, recipient_id]),
                m.QuizChallenge.recipient_id.in_([actor.id, recipient_id])),
            m.QuizChallenge.status == 'accepted', m.QuizChallenge.is_active_duel.is_(True),
            m.QuizChallenge.expires_at > now).limit(1))
        if in_match:
            raise HTTPException(409, 'You or this learner are already in a live match. Try again when it finishes.')
    pair_key = ':'.join(sorted([str(actor.id), str(recipient.id)]))
    active = db.scalars(select(m.QuizChallenge).where(
        m.QuizChallenge.pair_key == pair_key, m.QuizChallenge.is_active_duel.is_(active_duel),
        m.QuizChallenge.status.in_(['draft', 'pending', 'accepted']),
    ).order_by(m.QuizChallenge.id).with_for_update()).all()
    for row in active:
        expire(row, now, db)
        coins.reconcile(db, row)
    if active_duel and any(row.course_id == payload.course_id and row.status in ('draft', 'pending', 'accepted') for row in active):
        raise HTTPException(409, 'An active challenge for this course already exists between you')
    db.flush()
    recent = db.scalar(select(func.count()).select_from(m.QuizChallenge).where(m.QuizChallenge.challenger_id == actor.id, m.QuizChallenge.is_active_duel.is_(active_duel), m.QuizChallenge.created_at > now - timedelta(days=1)))
    pending = db.scalar(select(func.count()).select_from(m.QuizChallenge).where(m.QuizChallenge.challenger_id == actor.id, m.QuizChallenge.is_active_duel.is_(active_duel), m.QuizChallenge.status.in_(['draft', 'pending']), m.QuizChallenge.expires_at > now))
    incoming = db.scalar(select(func.count()).select_from(m.QuizChallenge).where(m.QuizChallenge.recipient_id == recipient.id, m.QuizChallenge.is_active_duel.is_(active_duel), m.QuizChallenge.status == 'pending', m.QuizChallenge.expires_at > now))
    if recent >= 10 or pending >= 5:
        raise HTTPException(429, 'Challenge limit reached: at most 10 per day and 5 pending invitations')
    if incoming >= 20:
        raise HTTPException(429, 'This learner cannot receive more invitations right now')
    bank, questions = course_bank(db, payload.course_id)
    if bank is None or len(questions) < 5:
        raise HTTPException(422, 'This course needs at least five eligible published practice questions for a challenge')
    exam = db.get(m.CertificationExam, bank.exam_id)
    row = m.QuizChallenge(challenger_id=actor.id, recipient_id=recipient.id, pair_key=pair_key, request_id=payload.request_id,
        question_set_id=bank.id, course_id=course.id, course_name=course.name,
        quiz_title=f'{exam.name} · 5-question challenge', topic_title=course.name, question_count=5,
        snapshot={'source': 'practice_exam', 'question_set_id': str(bank.id), 'course_id': course.id,
            'challenger_label': next(item.challenge_label for item in enrollments if item.learner_id == actor.id),
            'recipient_label': next(item.challenge_label for item in enrollments if item.learner_id == recipient.id),
            'questions': random.SystemRandom().sample(questions, 5)},
        status='pending' if active_duel else 'draft', challenger_first=True, is_active_duel=active_duel,
        created_at=now, sent_at=now if active_duel else None,
        expires_at=now + (timedelta(seconds=30) if active_duel else QUIZ_INVITATION_WINDOW))
    db.add(row)
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, 'An active challenge for this course already exists between you')
    db.add(m.ChallengeCoinStake(challenge_id=row.id, coins_per_question=5,
        reserved_amount=5 if active_duel else coins.CHALLENGE_STAKE,
        challenger_reserved=False, recipient_reserved=False, status='reserved',
        # Score both learners against each question. Version 2 depended on the
        # overall winner, which made ties and shared correct answers settle
        # differently from the 5 XP per-question rule.
        settlement_version=3, currency_version=2))
    db.flush()
    if not active_duel:
        coins.reserve(db, row, actor.id)
    if active_duel:
        notify(db, row, row.recipient_id, 'invitation')
    return finish(db, row, actor.id)


def decide(db, actor, challenge_id, decision, active_duel=False):
    invitation = db.scalar(select(m.QuizChallenge).where(m.QuizChallenge.id == challenge_id, visible_to(actor.id), m.QuizChallenge.is_active_duel.is_(active_duel)))
    if invitation is None:
        raise HTTPException(404, 'Quiz challenge not found')
    lock_pair(db, invitation.challenger_id, invitation.recipient_id)
    row = owned_challenge(db, challenge_id, actor.id, active_duel=active_duel)
    if row.recipient_id != actor.id:
        raise HTTPException(403, 'Only the recipient can accept or decline')
    if row.status != 'pending':
        coins.reconcile(db, row)
        db.commit()
        raise HTTPException(409, 'This invitation is no longer pending')
    if not active_duel and row.challenger_submitted_at is None:
        raise HTTPException(409, 'The challenger must submit their answers before you can accept this invitation.')
    if decision == 'accept':
        existing_match = db.scalar(select(m.QuizChallenge.id).where(
            m.QuizChallenge.id != row.id,
            or_(m.QuizChallenge.challenger_id.in_([row.challenger_id, row.recipient_id]),
                m.QuizChallenge.recipient_id.in_([row.challenger_id, row.recipient_id])),
            m.QuizChallenge.is_active_duel.is_(row.is_active_duel),
            m.QuizChallenge.status == 'accepted', m.QuizChallenge.expires_at > now_utc()).limit(1))
        if existing_match:
            raise HTTPException(409, 'Finish your current challenge before accepting another invitation.')
        if row.course_id is None:
            raise HTTPException(409, 'This invitation has no current course. Decline it and request a new course challenge.')
        check_delivery(db, row)
        wallets = coins.locked_wallets(db, [row.challenger_id, row.recipient_id])
        wallet = wallets[row.challenger_id]
        accepted_at = now_utc()
        recipient_wallet = wallets[row.recipient_id]
        if utc(row.expires_at) <= accepted_at:
            row.status = 'expired'
            coins.reconcile(db, row)
            db.commit()
            raise HTTPException(409, 'This invitation has expired. Reserved XP has been released.')
        if wallet.refund_debt or recipient_wallet.refund_debt:
            raise HTTPException(409, 'You or your opponent cannot enter a challenge with the current XP balance.')
        if row.is_active_duel:
            if wallet.balance - wallet.reserved < 5 or recipient_wallet.balance - recipient_wallet.reserved < 5:
                row.status = 'expired'
                coins.reconcile(db, row)
                return finish(db, row, actor.id)
        else:
            coins.reserve(db, row, row.recipient_id)
        row.status = 'accepted'; row.accepted_at = accepted_at
        row.expires_at = accepted_at + (timedelta(seconds=60) if row.is_active_duel else QUIZ_INVITATION_WINDOW)
        row.current_question = 0
        row.question_started_at = None
    else:
        row.status = 'declined'
    return finish(db, row, actor.id)


def submit(db, actor, challenge_id, payload):
    invitation = db.scalar(select(m.QuizChallenge).where(m.QuizChallenge.id == challenge_id, visible_to(actor.id), m.QuizChallenge.is_active_duel.is_(False)))
    if invitation is None:
        raise HTTPException(404, 'Quiz challenge not found')
    lock_pair(db, invitation.challenger_id, invitation.recipient_id)
    row = owned_challenge(db, challenge_id, actor.id, active_duel=False)
    if row.is_active_duel:
        raise HTTPException(409, 'Submit one answer at a time in a live challenge.')
    draft = row.status == 'draft' and row.challenger_id == actor.id
    pending_sender = row.status == 'pending' and row.challenger_id == actor.id and row.challenger_submitted_at is None
    if row.status != 'accepted' and not draft and not pending_sender:
        db.commit()
        raise HTTPException(409, 'This challenge is not open for submission')
    prefix = 'challenger' if row.challenger_id == actor.id else 'recipient'
    if getattr(row, f'{prefix}_submitted_at') is not None:
        raise HTTPException(409, 'Your answers have already been submitted')
    answers = {str(item.question_id): item.response if item.response is not None else str(item.selected_option_id) if item.selected_option_id else None for item in payload.answers}
    questions = {q['id']: q for q in row.snapshot['questions']}
    if not set(answers).issubset(questions):
        raise HTTPException(422, 'Answer only questions from this challenge')
    score = sum(score_answer(question, answers.get(key)) for key, question in questions.items())
    if draft or pending_sender:
        check_delivery(db, row)
    if draft:
        incoming = db.scalar(select(func.count()).select_from(m.QuizChallenge).where(m.QuizChallenge.recipient_id == row.recipient_id, m.QuizChallenge.status == 'pending', m.QuizChallenge.expires_at > now_utc()))
        if incoming >= 20:
            raise HTTPException(429, 'This learner cannot receive more invitations right now')
    setattr(row, f'{prefix}_answers', answers); setattr(row, f'{prefix}_score', score)
    setattr(row, f'{prefix}_submitted_at', now_utc())
    if draft:
        row.status = 'pending'; row.sent_at = now_utc(); row.expires_at = row.sent_at + QUIZ_INVITATION_WINDOW
        notify(db, row, row.recipient_id, 'invitation')
    elif row.challenger_submitted_at is not None and row.recipient_submitted_at is not None:
        row.status = 'completed'
        for learner_id in [row.challenger_id, row.recipient_id]:
            notify(db, row, learner_id, 'results')
    return finish(db, row, actor.id)


def set_block(db, actor, challenge_id, enabled):
    invitation = db.scalar(select(m.QuizChallenge).where(m.QuizChallenge.id == challenge_id, visible_to(actor.id), m.QuizChallenge.is_active_duel.is_(False)))
    if invitation is None:
        raise HTTPException(404, 'Quiz challenge not found')
    target_id = invitation.recipient_id if invitation.challenger_id == actor.id else invitation.challenger_id
    lock_pair(db, actor.id, target_id)
    row = db.get(m.QuizChallengeBlock, (actor.id, target_id))
    if enabled and row is None:
        db.add(m.QuizChallengeBlock(blocker_id=actor.id, blocked_id=target_id))
    elif not enabled and row is not None:
        db.delete(row)
    if enabled:
        invitations = db.scalars(select(m.QuizChallenge).where(m.QuizChallenge.status.in_(['draft', 'pending']),
            m.QuizChallenge.pair_key == ':'.join(sorted([str(actor.id), str(target_id)]))).order_by(m.QuizChallenge.id).with_for_update()).all()
        for invitation in invitations:
            expire(invitation, now_utc(), db)
            if invitation.status in ('draft', 'pending'):
                invitation.status = 'declined'
            coins.reconcile(db, invitation)
    db.commit()
    return {'blocked': enabled}


def report(db, actor, challenge_id, reason):
    db.scalar(select(m.Learner).where(m.Learner.id == actor.id).with_for_update(key_share=True))
    row = owned_challenge(db, challenge_id, actor.id, active_duel=False)
    subject = f'Quiz challenge {row.id}'
    if db.scalar(select(m.SupportTicket.id).where(m.SupportTicket.learner_id == actor.id, m.SupportTicket.category == 'challenge_abuse', m.SupportTicket.subject == subject)):
        raise HTTPException(409, 'You already reported this challenge')
    count = db.scalar(select(func.count()).select_from(m.SupportTicket).where(
        m.SupportTicket.learner_id == actor.id, m.SupportTicket.category == 'challenge_abuse',
        m.SupportTicket.created_at > now_utc() - timedelta(days=1)))
    if count >= 10:
        raise HTTPException(429, 'Report limit reached. Please contact support about existing reports.')
    ticket = m.SupportTicket(learner_id=actor.id, category='challenge_abuse', subject=subject,
        message=f'Challenge ID: {row.id}\nReason: {reason}', status='open')
    db.add(ticket); db.commit()
    return {'reported': True, 'ticket_id': str(ticket.id)}
