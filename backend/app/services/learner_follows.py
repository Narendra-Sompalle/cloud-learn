"""Small authenticated profiles, private requests and directional follow counts."""
from datetime import timedelta
from fastapi import HTTPException
from sqlalchemy import func, select, update
from app import models as m
from app.services.coins import level, WELCOME, total_value
from app.services.quiz_challenges import blocked, now_utc, public_name, utc


def connection_query(learner_id, kind, viewer_id=None):
    if kind not in ('followers', 'following'):
        raise HTTPException(422, 'Choose followers or following')
    other = m.LearnerFollow.follower_id if kind == 'followers' else m.LearnerFollow.followed_id
    owner = m.LearnerFollow.followed_id if kind == 'followers' else m.LearnerFollow.follower_id
    query = select(m.Learner).join(m.LearnerFollow, other == m.Learner.id).join(m.CloudpathUser).where(
        owner == learner_id, m.LearnerFollow.status == 'accepted', m.Learner.is_demo.is_(False))
    if viewer_id is not None and viewer_id != learner_id:
        query = query.where(m.Learner.id.not_in(select(m.QuizChallengeBlock.blocked_id).where(
            m.QuizChallengeBlock.blocker_id == viewer_id)), m.Learner.id.not_in(select(m.QuizChallengeBlock.blocker_id).where(
                m.QuizChallengeBlock.blocked_id == viewer_id)))
    return query


def target(db, key):
    row = db.scalar(select(m.Learner).join(m.CloudpathUser).where(
        m.Learner.profile_key == key, m.Learner.is_demo.is_(False)))
    if row is None:
        raise HTTPException(404, 'Learner profile not available')
    return row


def profile(db, actor, person):
    outgoing = db.get(m.LearnerFollow, (actor.id, person.id))
    incoming = db.get(m.LearnerFollow, (person.id, actor.id))
    unavailable = blocked(db, actor.id, person.id) if actor.id != person.id else False
    follows_you = bool(incoming and incoming.status == 'accepted')
    # The learner-facing summary matches leaderboard visibility. Following is
    # approval-based, but viewing the coin balance does not require a follow.
    can_view = not unavailable
    wallet = db.get(m.CoinWallet, person.id) if can_view else None
    return {'profile_key': person.profile_key, 'display_name': public_name(person), 'is_me': actor.id == person.id,
        'can_view_profile': can_view, 'can_view_connections': not unavailable, 'follows_you': follows_you,
        'xp': (total_value(wallet) if wallet else WELCOME) if can_view else None,
        'level': level(wallet.earned if wallet else 0)['name'] if can_view else None,
        'followers_count': db.scalar(select(func.count()).select_from(connection_query(person.id, 'followers', actor.id).subquery())) if not unavailable else None,
        'following_count': db.scalar(select(func.count()).select_from(connection_query(person.id, 'following', actor.id).subquery())) if not unavailable else None,
        'relationship': outgoing.status if outgoing and outgoing.status in ('pending', 'accepted') else 'none',
        'incoming_request': bool(incoming and incoming.status == 'pending'),
        'can_follow': actor.id != person.id and not unavailable}


def update_display_name(db, actor, name):
    # Ownership is derived from the session, never from the edit payload.
    person = db.scalar(select(m.Learner).where(m.Learner.id == actor.id)
        .with_for_update().execution_options(populate_existing=True))
    if person is None:
        raise HTTPException(404, 'Learner profile not available')
    person.display_name = name
    db.flush()
    result = profile(db, person, person)
    db.commit()
    return result


def connections(db, actor, kind, limit=20, offset=0, *, profile_key=None):
    # Names and public references are browseable by authenticated learners.
    # Relationship metadata and every mutation still belong to the viewer.
    person = target(db, profile_key) if profile_key is not None else actor
    if person.id != actor.id and blocked(db, actor.id, person.id):
        raise HTTPException(403, 'Connections are not available for this learner')
    base = connection_query(person.id, kind, actor.id)
    total = db.scalar(select(func.count()).select_from(base.subquery()))
    rows = db.scalars(base.order_by(m.LearnerFollow.updated_at.desc(), m.Learner.id)
        .limit(limit).offset(offset)).all()
    ids = [person.id for person in rows]
    outgoing = dict(db.execute(select(m.LearnerFollow.followed_id, m.LearnerFollow.status).where(
        m.LearnerFollow.follower_id == actor.id, m.LearnerFollow.followed_id.in_(ids),
        m.LearnerFollow.status.in_(['pending', 'accepted']))).all()) if ids else {}
    incoming = set(db.scalars(select(m.LearnerFollow.follower_id).where(
        m.LearnerFollow.followed_id == actor.id, m.LearnerFollow.follower_id.in_(ids),
        m.LearnerFollow.status == 'accepted')).all()) if ids else set()
    return {'items': [{'profile_key': person.profile_key, 'display_name': public_name(person),
        'relationship': outgoing.get(person.id, 'none'), 'follows_you': person.id in incoming} for person in rows],
        'total_count': total, 'next_offset': offset + len(rows) if offset + len(rows) < total else None}


def lock_pair(db, actor, person):
    # All mutations lock both participants in the same order, including opposite requests.
    db.scalars(select(m.Learner).where(m.Learner.id.in_([actor.id, person.id]))
        .order_by(m.Learner.id).with_for_update()).all()


def accept_follow(db, relation):
    if relation.status == 'accepted':
        return
    relation.status = 'accepted'; relation.updated_at = now_utc()
    db.add(m.LearnerFollowNotification(learner_id=relation.follower_id,
        actor_id=relation.followed_id, kind='follow_accepted'))
    db.execute(update(m.LearnerFollowNotification).where(
        m.LearnerFollowNotification.learner_id == relation.followed_id,
        m.LearnerFollowNotification.actor_id == relation.follower_id,
        m.LearnerFollowNotification.kind == 'follow_request', m.LearnerFollowNotification.read_at.is_(None)
    ).values(read_at=now_utc()))


def request_follow(db, actor, key):
    person = target(db, key)
    if actor.id == person.id:
        raise HTTPException(422, "You can't follow yourself")
    lock_pair(db, actor, person)
    if blocked(db, actor.id, person.id):
        raise HTTPException(403, 'Follow requests are not available for this learner')
    relation = db.get(m.LearnerFollow, (actor.id, person.id), populate_existing=True)
    reverse = db.get(m.LearnerFollow, (person.id, actor.id), populate_existing=True)
    if reverse and reverse.status == 'accepted':
        # A follow-back to an accepted follower does not need a second approval.
        if relation is None:
            relation = m.LearnerFollow(follower_id=actor.id, followed_id=person.id, status='pending')
            db.add(relation)
        accept_follow(db, relation)
        db.flush()
        result = profile(db, actor, person)
        db.commit()
        return result
    if relation and relation.status in ('pending', 'accepted'):
        return profile(db, actor, person)
    now = now_utc()
    if relation and utc(relation.updated_at) > now - timedelta(days=1):
        raise HTTPException(429, 'Wait 24 hours before requesting to follow this learner again')
    recent = db.scalar(select(func.count()).select_from(m.LearnerFollowNotification).where(
        m.LearnerFollowNotification.actor_id == actor.id, m.LearnerFollowNotification.kind == 'follow_request',
        m.LearnerFollowNotification.created_at >= now - timedelta(days=1)))
    if recent >= 20:
        raise HTTPException(429, 'You can send up to 20 follow requests in 24 hours')
    if relation:
        relation.status = 'pending'; relation.updated_at = now
    else:
        relation = m.LearnerFollow(follower_id=actor.id, followed_id=person.id, status='pending')
        db.add(relation)
    if reverse and reverse.status == 'accepted':
        accept_follow(db, relation)
    else:
        db.add(m.LearnerFollowNotification(learner_id=person.id, actor_id=actor.id, kind='follow_request'))
    db.flush()
    result = profile(db, actor, person)
    db.commit()
    return result


def respond(db, actor, key, accept):
    person = target(db, key)
    lock_pair(db, actor, person)
    relation = db.get(m.LearnerFollow, (person.id, actor.id), populate_existing=True)
    desired = 'accepted' if accept else 'declined'
    if relation is None or relation.status not in ('pending', desired):
        raise HTTPException(404, 'No pending follow request from this learner')
    if accept and blocked(db, actor.id, person.id):
        raise HTTPException(403, 'Follow requests are not available for this learner')
    if relation.status == 'pending':
        if accept:
            accept_follow(db, relation)
        else:
            relation.status = desired; relation.updated_at = now_utc()
    if accept:
        reverse = db.get(m.LearnerFollow, (actor.id, person.id), populate_existing=True)
        if reverse and reverse.status == 'pending':
            accept_follow(db, reverse)
    db.execute(update(m.LearnerFollowNotification).where(
        m.LearnerFollowNotification.learner_id == actor.id, m.LearnerFollowNotification.actor_id == person.id,
        m.LearnerFollowNotification.kind == 'follow_request', m.LearnerFollowNotification.read_at.is_(None)
    ).values(read_at=now_utc()))
    db.flush()
    result = profile(db, actor, person)
    db.commit()
    return result


def approve_existing_reciprocal_requests(db):
    """Normalize old crossed requests under participant locks; safe to repeat."""
    from sqlalchemy.orm import aliased
    reverse = aliased(m.LearnerFollow)
    pairs = db.execute(select(m.LearnerFollow.follower_id, m.LearnerFollow.followed_id).join(reverse,
        (reverse.follower_id == m.LearnerFollow.followed_id) & (reverse.followed_id == m.LearnerFollow.follower_id)
    ).where(m.LearnerFollow.status == 'pending', reverse.status == 'accepted')).all()
    approved = 0
    for follower_id, followed_id in pairs:
        follower, followed = db.get(m.Learner, follower_id), db.get(m.Learner, followed_id)
        if follower is None or followed is None or follower.user_id is None or followed.user_id is None or follower.is_demo or followed.is_demo:
            continue
        lock_pair(db, follower, followed)
        relation = db.get(m.LearnerFollow, (follower_id, followed_id), populate_existing=True)
        existing = db.get(m.LearnerFollow, (followed_id, follower_id), populate_existing=True)
        if relation and existing and relation.status == 'pending' and existing.status == 'accepted' and not blocked(db, follower_id, followed_id):
            accept_follow(db, relation)
            approved += 1
        db.commit()  # Release each pair before acquiring a different pair's locks.
    db.commit()
    return approved


def unfollow(db, actor, key):
    person = target(db, key)
    lock_pair(db, actor, person)
    relation = db.get(m.LearnerFollow, (actor.id, person.id), populate_existing=True)
    if relation and relation.status in ('pending', 'accepted'):
        relation.status = 'cancelled'; relation.updated_at = now_utc()
        db.execute(update(m.LearnerFollowNotification).where(
            m.LearnerFollowNotification.learner_id == person.id, m.LearnerFollowNotification.actor_id == actor.id,
            m.LearnerFollowNotification.kind == 'follow_request', m.LearnerFollowNotification.read_at.is_(None)
        ).values(read_at=now_utc()))
    db.flush()
    result = profile(db, actor, person)
    db.commit()
    return result


def requests(db, actor, limit=20, offset=0):
    # Only the recipient sees pending requesters; this is not a follower list.
    rows = db.scalars(select(m.Learner).join(m.LearnerFollow, m.LearnerFollow.follower_id == m.Learner.id)
        .join(m.CloudpathUser).where(m.LearnerFollow.followed_id == actor.id, m.LearnerFollow.status == 'pending',
            m.Learner.is_demo.is_(False))
        .order_by(m.LearnerFollow.updated_at.desc(), m.Learner.id).limit(limit + 1).offset(offset)).all()
    return {'items': [{'profile_key': row.profile_key, 'display_name': public_name(row)} for row in rows[:limit]],
        'next_offset': offset + limit if len(rows) > limit else None}
