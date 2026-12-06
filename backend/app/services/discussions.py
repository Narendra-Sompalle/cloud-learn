"""Shared learner Q&A; authorship, visibility and voting are enforced server-side."""
from datetime import datetime, timedelta, timezone
from uuid import UUID
from fastapi import HTTPException
from sqlalchemy import select, func, exists, or_, case, delete
from app import models as m


def now():
    return datetime.now(timezone.utc)


def stamp(value):
    return value.replace(tzinfo=timezone.utc).isoformat() if value.tzinfo is None else value.isoformat()


def name(person):
    value = (person.display_name or '').strip() if person else ''
    return value[:80] if value and '@' not in value else 'Learner'


def lock_writer(db, actor):
    row = db.scalar(select(m.Learner).where(m.Learner.id == actor.id).with_for_update())
    if row is None or row.is_demo:
        raise HTTPException(403, 'A learner account is required')


def post_limit(db, actor, model, limit):
    count = db.scalar(select(func.count()).select_from(model).where(model.author_id == actor.id, model.created_at >= now() - timedelta(days=1)))
    if count >= limit:
        raise HTTPException(429, 'Daily posting limit reached. Please try again tomorrow.')


def question_row(db, question_id, lock=False):
    query = select(m.DiscussionQuestion).where(m.DiscussionQuestion.id == question_id, m.DiscussionQuestion.deleted_at.is_(None))
    row = db.scalar(query.with_for_update() if lock else query)
    if row is None:
        raise HTTPException(404, 'Discussion question is unavailable or has been removed')
    return row


def answer_row(db, question_id, answer_id, lock=False):
    question_row(db, question_id, lock)
    query = select(m.DiscussionAnswer).where(m.DiscussionAnswer.id == answer_id, m.DiscussionAnswer.question_id == question_id, m.DiscussionAnswer.deleted_at.is_(None))
    row = db.scalar(query.with_for_update() if lock else query)
    if row is None:
        raise HTTPException(404, 'Discussion answer is unavailable or has been removed')
    return row


def question_query(actor):
    q, v, a = m.DiscussionQuestion, m.DiscussionQuestionVote, m.DiscussionAnswer
    votes = select(func.count()).where(v.question_id == q.id).correlate(q).scalar_subquery()
    answers = select(func.count()).where(a.question_id == q.id, a.deleted_at.is_(None)).correlate(q).scalar_subquery()
    voted = exists(select(v.question_id).where(v.question_id == q.id, v.learner_id == actor.id))
    return select(q, votes.label('votes'), answers.label('answer_count'), voted.label('voted')).where(q.deleted_at.is_(None)), votes, answers


def serialize_questions(db, rows, actor, user):
    people = {p.id: p for p in db.scalars(select(m.Learner).where(m.Learner.id.in_([q.author_id for q, *_ in rows if q.author_id]))).all()} if rows else {}
    courses = {p.id: p.name for p in db.scalars(select(m.CertificationPath).where(m.CertificationPath.id.in_([q.course_id for q, *_ in rows if q.course_id]), m.CertificationPath.is_published.is_(True))).all()} if rows else {}
    tags = {}
    for key, tag in db.execute(select(m.DiscussionTag.question_id, m.DiscussionTag.tag).where(m.DiscussionTag.question_id.in_([q.id for q, *_ in rows])).order_by(m.DiscussionTag.tag)).all() if rows else []:
        tags.setdefault(key, []).append(tag)
    return [{'id': str(q.id), 'title': q.title, 'body': q.body, 'tags': tags.get(q.id, []),
        'course': {'id': q.course_id, 'name': courses[q.course_id]} if q.course_id in courses else None,
        'author_name': name(people.get(q.author_id)), 'is_owner': q.author_id == actor.id,
        'can_delete': q.author_id == actor.id or user.is_admin, 'votes': votes, 'voted': bool(voted),
        'answer_count': count, 'created_at': stamp(q.created_at), 'updated_at': stamp(q.updated_at)}
        for q, votes, count, voted in rows]


def questions(db, actor, user, search='', tag='', course_id=None, sort='trending', mine=False, limit=20, offset=0):
    query, votes, answers = question_query(actor)
    q = m.DiscussionQuestion
    if search.strip():
        query = query.where(or_(q.title.icontains(search.strip(), autoescape=True), q.body.icontains(search.strip(), autoescape=True)))
    if tag:
        query = query.where(exists(select(m.DiscussionTag.question_id).where(m.DiscussionTag.question_id == q.id, m.DiscussionTag.tag == tag.strip().lower())))
    if course_id:
        query = query.where(q.course_id == course_id)
    if mine:
        query = query.where(q.author_id == actor.id)
    if sort == 'unanswered': query = query.where(answers == 0)
    if sort == 'trending':
        query = query.order_by(case((q.created_at >= now() - timedelta(days=7), 1), else_=0).desc(), votes.desc(), answers.desc())
    elif sort == 'votes': query = query.order_by(votes.desc())
    rows = db.execute(query.order_by(q.created_at.desc(), q.id.desc()).offset(offset).limit(limit + 1)).all()
    return {'items': serialize_questions(db, rows[:limit], actor, user), 'next_offset': offset + limit if len(rows) > limit else None}


def detail(db, actor, user, question_id):
    question_row(db, question_id)
    query, _, _ = question_query(actor)
    return serialize_questions(db, db.execute(query.where(m.DiscussionQuestion.id == question_id)).all(), actor, user)[0]


def save_question(db, actor, user, payload, question_id=None):
    lock_writer(db, actor)
    row = question_row(db, question_id, True) if question_id else None
    if row and row.author_id != actor.id: raise HTTPException(403, 'Only the author can edit this question')
    if payload.course_id:
        course = db.get(m.CertificationPath, payload.course_id)
        if course is None or not course.is_published: raise HTTPException(422, 'Choose a published course')
    if row is None:
        post_limit(db, actor, m.DiscussionQuestion, 10)
        row = m.DiscussionQuestion(author_id=actor.id)
        db.add(row)
    row.title, row.body, row.course_id = payload.title, payload.body, payload.course_id
    row.updated_at = now()
    db.flush()
    db.execute(delete(m.DiscussionTag).where(m.DiscussionTag.question_id == row.id))
    db.add_all([m.DiscussionTag(question_id=row.id, tag=tag) for tag in payload.tags])
    db.commit()
    return detail(db, actor, user, row.id)


def answers(db, actor, user, question_id, sort='votes', limit=20, offset=0):
    question_row(db, question_id)
    a, v = m.DiscussionAnswer, m.DiscussionAnswerVote
    count = select(func.count()).where(v.answer_id == a.id).correlate(a).scalar_subquery()
    voted = exists(select(v.answer_id).where(v.answer_id == a.id, v.learner_id == actor.id))
    query = select(a, count, voted).where(a.question_id == question_id, a.deleted_at.is_(None))
    if sort == 'votes': query = query.order_by(count.desc())
    rows = db.execute(query.order_by(a.created_at.desc(), a.id.desc()).offset(offset).limit(limit + 1)).all()
    people = {p.id: p for p in db.scalars(select(m.Learner).where(m.Learner.id.in_([a.author_id for a, *_ in rows if a.author_id]))).all()} if rows else {}
    return {'items': [{'id': str(a.id), 'question_id': str(a.question_id), 'body': a.body, 'author_name': name(people.get(a.author_id)),
        'is_owner': a.author_id == actor.id, 'can_delete': a.author_id == actor.id or user.is_admin,
        'votes': count, 'voted': bool(voted), 'created_at': stamp(a.created_at), 'updated_at': stamp(a.updated_at)}
        for a, count, voted in rows[:limit]], 'next_offset': offset + limit if len(rows) > limit else None}


def save_answer(db, actor, user, question_id, payload, answer_id=None):
    lock_writer(db, actor)
    question_row(db, question_id, True)
    row = answer_row(db, question_id, answer_id, True) if answer_id else None
    if row and row.author_id != actor.id: raise HTTPException(403, 'Only the author can edit this answer')
    if row is None:
        post_limit(db, actor, m.DiscussionAnswer, 50)
        row = m.DiscussionAnswer(author_id=actor.id, question_id=question_id)
        db.add(row)
    row.body, row.updated_at = payload.body, now()
    db.commit()
    return {'id': str(row.id)}


def remove(db, actor, user, question_id, answer_id=None):
    lock_writer(db, actor)
    row = answer_row(db, question_id, answer_id, True) if answer_id else question_row(db, question_id, True)
    if row.author_id != actor.id and not user.is_admin: raise HTTPException(403, 'Only the author or an administrator can remove this post')
    row.deleted_at = now()
    db.commit()
    return {'removed': True}


def vote(db, actor, question_id, voted, answer_id=None):
    lock_writer(db, actor)
    row = answer_row(db, question_id, answer_id, True) if answer_id else question_row(db, question_id, True)
    if row.author_id == actor.id:
        raise HTTPException(422, f'This is your {"answer" if answer_id else "question"}. You can\'t vote for it.')
    model = m.DiscussionAnswerVote if answer_id else m.DiscussionQuestionVote
    target = model.answer_id if answer_id else model.question_id
    existing = db.get(model, (row.id, actor.id))
    if voted and existing is None:
        db.add(model(**{'answer_id' if answer_id else 'question_id': row.id, 'learner_id': actor.id}))
    elif not voted and existing is not None: db.delete(existing)
    db.flush()
    count = db.scalar(select(func.count()).select_from(model).where(target == row.id))
    db.commit()
    return {'voted': voted, 'votes': count}


def report(db, actor, question_id, reason, answer_id=None):
    lock_writer(db, actor)
    row = answer_row(db, question_id, answer_id) if answer_id else question_row(db, question_id)
    subject = f'Discussion {"answer" if answer_id else "question"} {row.id}'
    if db.scalar(select(m.SupportTicket.id).where(m.SupportTicket.learner_id == actor.id, m.SupportTicket.category == 'discussion_abuse', m.SupportTicket.subject == subject)):
        raise HTTPException(409, 'You already reported this post')
    count = db.scalar(select(func.count()).select_from(m.SupportTicket).where(m.SupportTicket.learner_id == actor.id, m.SupportTicket.category == 'discussion_abuse', m.SupportTicket.created_at >= now() - timedelta(days=1)))
    if count >= 10: raise HTTPException(429, 'Daily report limit reached. Please contact support about existing reports.')
    db.add(m.SupportTicket(learner_id=actor.id, category='discussion_abuse', subject=subject,
        message=f'Question: {question_id}\nReason: {reason}', status='open'))
    db.commit()
    return {'reported': True}


def report_target(db, ticket):
    try:
        kind, key = ticket.subject.removeprefix('Discussion ').split(' ', 1)
        model = m.DiscussionAnswer if kind == 'answer' else m.DiscussionQuestion if kind == 'question' else None
        return db.get(model, UUID(key)) if model else None
    except (ValueError, TypeError): return None


def moderation_reports(db, limit=20, offset=0):
    rows = db.scalars(select(m.SupportTicket).where(m.SupportTicket.category == 'discussion_abuse', m.SupportTicket.status == 'open').order_by(m.SupportTicket.created_at, m.SupportTicket.id).offset(offset).limit(limit + 1)).all()
    items = []
    for ticket in rows[:limit]:
        post = report_target(db, ticket)
        items.append({'id': str(ticket.id), 'reason': ticket.message, 'body': post.body if post else 'Post no longer exists',
            'title': post.title if isinstance(post, m.DiscussionQuestion) else 'Reported answer', 'removed': post is None or post.deleted_at is not None,
            'created_at': stamp(ticket.created_at)})
    return {'items': items, 'next_offset': offset + limit if len(rows) > limit else None}


def resolve_report(db, ticket_id, remove_content):
    ticket = db.scalar(select(m.SupportTicket).where(m.SupportTicket.id == ticket_id, m.SupportTicket.category == 'discussion_abuse').with_for_update())
    if ticket is None: raise HTTPException(404, 'Discussion report not found')
    if ticket.status == 'open':
        post = report_target(db, ticket)
        if remove_content and post is not None: post.deleted_at = now()
        ticket.status = 'resolved'
        db.commit()
    return {'resolved': True}
