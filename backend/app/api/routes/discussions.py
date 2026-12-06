from typing import Literal
from uuid import UUID
import hashlib
from fastapi import APIRouter, Depends, HTTPException, Query, Response
from sqlalchemy import select, func
from sqlalchemy.orm import Session
from app import models as m
from app.api.dependencies import write_enabled
from app.api.routes.quiz_challenges import current_learner
from app.database.session import get_db
from app.services.auth import get_current_user, require_admin
from app.services import discussions as service
from app.schemas.discussions import DiscussionQuestionWrite, DiscussionAnswerWrite, DiscussionVoteWrite, DiscussionReportWrite, DiscussionReportResolution


def no_store(response: Response):
    response.headers['Cache-Control'] = 'no-store'


def public_avatar_urls(db: Session, learner_ids):
    ids = set(learner_ids)
    if not ids:
        return {}
    rows = db.execute(select(m.Learner.id, m.Learner.profile_key, m.Learner.is_demo,
            m.Learner.user_id, m.LearnerAppearance.appearance, m.LearnerAppearance.updated_at)
        .outerjoin(m.LearnerAppearance, m.LearnerAppearance.learner_id == m.Learner.id)
        .where(m.Learner.id.in_(ids))).all()
    result = {}
    for learner_id, key, is_demo, user_id, appearance, updated_at in rows:
        saved = appearance if isinstance(appearance, dict) else {}
        sprite = saved.get('ai_sprite')
        image = sprite.get('image') if saved.get('use_ai') and isinstance(sprite, dict) else saved.get('portrait_image')
        if is_demo or user_id is None or not key or not isinstance(image, str):
            continue
        version = hashlib.sha256(updated_at.isoformat().encode()).hexdigest()[:12] if updated_at else '1'
        result[learner_id] = f'/api/v1/learner-profiles/public/{key}/avatar?v={version}'
    return result


router = APIRouter(prefix='/api/v1/discussions', tags=['discussions'], dependencies=[Depends(no_store)])
writing = [Depends(write_enabled)]


@router.get('/public')
def public_questions(response: Response, limit: int = Query(20, ge=1, le=50), db: Session = Depends(get_db)):
    """Read-only public discussion preview without learner identifiers or write capabilities."""
    response.headers['Cache-Control'] = 'public, max-age=60'
    question_votes = select(func.count()).select_from(m.DiscussionQuestionVote).where(
        m.DiscussionQuestionVote.question_id == m.DiscussionQuestion.id).scalar_subquery()
    rows = db.execute(select(m.DiscussionQuestion, m.Learner.display_name,
        select(func.count()).select_from(m.DiscussionAnswer).where(
            m.DiscussionAnswer.question_id == m.DiscussionQuestion.id,
            m.DiscussionAnswer.deleted_at.is_(None)).scalar_subquery().label('answer_count'),
        question_votes.label('votes'))
        .outerjoin(m.Learner, m.Learner.id == m.DiscussionQuestion.author_id)
        .where(m.DiscussionQuestion.deleted_at.is_(None))
        .order_by(m.DiscussionQuestion.created_at.desc()).limit(limit)).all()
    question_ids = [question.id for question, *_ in rows]
    avatar_ids = [question.author_id for question, *_ in rows if question.author_id]
    tags_by_question: dict[object, list[str]] = {}
    course_ids = {question.course_id for question, *_ in rows if question.course_id}
    for question_id, tag in db.execute(select(m.DiscussionTag.question_id, m.DiscussionTag.tag)
            .where(m.DiscussionTag.question_id.in_(question_ids)).order_by(m.DiscussionTag.tag)).all() if question_ids else []:
        tags_by_question.setdefault(question_id, []).append(tag)
    course_names = dict(db.execute(select(m.CertificationPath.id, m.CertificationPath.name)
        .where(m.CertificationPath.id.in_(course_ids), m.CertificationPath.is_published.is_(True))).all()) if course_ids else {}
    answer_rows: dict[object, list[dict]] = {}
    if question_ids:
        answer = m.DiscussionAnswer
        answer_votes = select(func.count()).select_from(m.DiscussionAnswerVote).where(
            m.DiscussionAnswerVote.answer_id == answer.id).correlate(answer).scalar_subquery()
        ranked_answers = select(answer.id.label('id'), answer.question_id.label('question_id'), answer.author_id.label('author_id'),
            answer.body.label('body'), answer.created_at.label('created_at'),
            m.Learner.display_name.label('display_name'), answer_votes.label('votes'),
            func.row_number().over(partition_by=answer.question_id,
                order_by=(answer_votes.desc(), answer.created_at.asc())).label('position'))\
            .outerjoin(m.Learner, m.Learner.id == answer.author_id)\
            .where(answer.question_id.in_(question_ids), answer.deleted_at.is_(None)).subquery()
        for row in db.execute(select(ranked_answers).where(ranked_answers.c.position <= 3)
                .order_by(ranked_answers.c.question_id, ranked_answers.c.position)).mappings():
            answer_rows.setdefault(row['question_id'], []).append({
                'body': row['body'][:800],
                'author_name': (row['display_name'] or '').strip()[:80] if row['display_name'] and '@' not in row['display_name'] else 'Learner',
                'votes': row['votes'], 'created_at': row['created_at'].isoformat(),
            })
    avatar_urls = public_avatar_urls(db, avatar_ids)
    return {'items': [{'id': str(question.id), 'title': question.title, 'body': question.body[:800],
        'author_name': (name or '').strip()[:80] if name and '@' not in name else 'Learner',
        'avatar_url': avatar_urls.get(question.author_id),
        'answer_count': count, 'votes': votes, 'tags': tags_by_question.get(question.id, []),
        'course_name': course_names.get(question.course_id), 'answers': answer_rows.get(question.id, []),
        'created_at': question.created_at.isoformat()}
        for question, name, count, votes in rows]}


@router.get('/public/{question_id}/answers')
def public_answers(question_id: UUID, response: Response, sort: Literal['votes', 'newest'] = 'votes',
                   limit: int = Query(50, ge=1, le=100),
                   offset: int = Query(0, ge=0, le=10000), db: Session = Depends(get_db)):
    """Read-only public answers; learner identifiers and voting state stay private."""
    response.headers['Cache-Control'] = 'public, max-age=60'
    question = db.get(m.DiscussionQuestion, question_id)
    if question is None or question.deleted_at is not None:
        raise HTTPException(status_code=404, detail='Question not found')
    answer = m.DiscussionAnswer
    answer_votes = select(func.count()).select_from(m.DiscussionAnswerVote).where(
        m.DiscussionAnswerVote.answer_id == answer.id).correlate(answer).scalar_subquery()
    answer_order = (answer_votes.desc(), answer.created_at.asc()) if sort == 'votes' else (answer.created_at.desc(),)
    rows = db.execute(select(answer, m.Learner.display_name, answer_votes.label('votes'))
        .outerjoin(m.Learner, m.Learner.id == answer.author_id)
        .where(answer.question_id == question_id, answer.deleted_at.is_(None))
        .order_by(*answer_order)
        .offset(offset).limit(limit + 1)).all()
    avatar_urls = public_avatar_urls(db, [answer.author_id for answer, *_ in rows if answer.author_id])
    items = [{'body': answer.body[:800],
        'author_name': (name or '').strip()[:80] if name and '@' not in name else 'Learner',
        'avatar_url': avatar_urls.get(answer.author_id),
        'votes': votes, 'created_at': answer.created_at.isoformat()}
        for answer, name, votes in rows[:limit]]
    return {'items': items, 'next_offset': offset + limit if len(rows) > limit else None}


@router.get('/public/{question_id}')
def public_question(question_id: UUID, response: Response, db: Session = Depends(get_db)):
    """Read-only public question detail, with learner identifiers kept private."""
    response.headers['Cache-Control'] = 'public, max-age=60'
    question = db.get(m.DiscussionQuestion, question_id)
    if question is None or question.deleted_at is not None:
        raise HTTPException(status_code=404, detail='Question not found')
    name = db.scalar(select(m.Learner.display_name).where(m.Learner.id == question.author_id)) if question.author_id else None
    answer_count = db.scalar(select(func.count()).select_from(m.DiscussionAnswer).where(
        m.DiscussionAnswer.question_id == question_id, m.DiscussionAnswer.deleted_at.is_(None))) or 0
    votes = db.scalar(select(func.count()).select_from(m.DiscussionQuestionVote).where(
        m.DiscussionQuestionVote.question_id == question_id)) or 0
    tags = db.scalars(select(m.DiscussionTag.tag).where(
        m.DiscussionTag.question_id == question_id).order_by(m.DiscussionTag.tag)).all()
    course_name = db.scalar(select(m.CertificationPath.name).where(
        m.CertificationPath.id == question.course_id, m.CertificationPath.is_published.is_(True))) if question.course_id else None
    avatar_url = public_avatar_urls(db, [question.author_id]).get(question.author_id) if question.author_id else None
    return {'id': str(question.id), 'title': question.title, 'body': question.body[:800],
        'author_name': (name or '').strip()[:80] if name and '@' not in name else 'Learner',
        'avatar_url': avatar_url,
        'answer_count': answer_count, 'votes': votes, 'tags': tags, 'course_name': course_name,
        'answers': [], 'created_at': question.created_at.isoformat()}


@router.get('/courses')
def courses(actor=Depends(current_learner), db: Session = Depends(get_db)):
    return [{'id': q.id, 'name': q.name} for q in db.scalars(select(m.CertificationPath).where(m.CertificationPath.is_published.is_(True)).order_by(m.CertificationPath.name)).all()]


@router.get('/tags')
def tags(search: str = Query('', max_length=30), actor=Depends(current_learner), db: Session = Depends(get_db)):
    rows = db.execute(select(m.DiscussionTag.tag, func.count()).join(m.DiscussionQuestion).where(m.DiscussionQuestion.deleted_at.is_(None), m.DiscussionTag.tag.istartswith(search.strip(), autoescape=True)).group_by(m.DiscussionTag.tag).order_by(func.count().desc(), m.DiscussionTag.tag).limit(15)).all()
    return [{'tag': tag, 'questions': count} for tag, count in rows]


@router.get('/moderation/reports')
def reports(limit: int = Query(20, ge=1, le=50), offset: int = Query(0, ge=0, le=10000), admin=Depends(require_admin), db: Session = Depends(get_db)):
    return service.moderation_reports(db, limit, offset)


@router.post('/moderation/reports/{ticket_id}/resolve', dependencies=writing)
def resolve(ticket_id: UUID, payload: DiscussionReportResolution, admin=Depends(require_admin), db: Session = Depends(get_db)):
    return service.resolve_report(db, ticket_id, payload.remove_content)


@router.get('')
def questions(search: str = Query('', max_length=200), tag: str = Query('', max_length=30), course_id: str | None = Query(None, max_length=100),
              sort: Literal['trending', 'newest', 'unanswered', 'votes'] = 'trending', mine: bool = False,
              limit: int = Query(20, ge=1, le=50), offset: int = Query(0, ge=0, le=10000),
              actor=Depends(current_learner), user=Depends(get_current_user), db: Session = Depends(get_db)):
    return service.questions(db, actor, user, search, tag, course_id, sort, mine, limit, offset)


@router.post('', status_code=201, dependencies=writing)
def create(payload: DiscussionQuestionWrite, actor=Depends(current_learner), user=Depends(get_current_user), db: Session = Depends(get_db)):
    return service.save_question(db, actor, user, payload)


@router.get('/{question_id}')
def detail(question_id: UUID, actor=Depends(current_learner), user=Depends(get_current_user), db: Session = Depends(get_db)):
    return service.detail(db, actor, user, question_id)


@router.patch('/{question_id}', dependencies=writing)
def edit(question_id: UUID, payload: DiscussionQuestionWrite, actor=Depends(current_learner), user=Depends(get_current_user), db: Session = Depends(get_db)):
    return service.save_question(db, actor, user, payload, question_id)


@router.delete('/{question_id}', dependencies=writing)
def remove(question_id: UUID, actor=Depends(current_learner), user=Depends(get_current_user), db: Session = Depends(get_db)):
    return service.remove(db, actor, user, question_id)


@router.put('/{question_id}/vote', dependencies=writing)
def vote(question_id: UUID, payload: DiscussionVoteWrite, actor=Depends(current_learner), db: Session = Depends(get_db)):
    return service.vote(db, actor, question_id, payload.voted)


@router.post('/{question_id}/report', dependencies=writing)
def report(question_id: UUID, payload: DiscussionReportWrite, actor=Depends(current_learner), db: Session = Depends(get_db)):
    return service.report(db, actor, question_id, payload.reason)


@router.get('/{question_id}/answers')
def answers(question_id: UUID, sort: Literal['votes', 'newest'] = 'votes', limit: int = Query(20, ge=1, le=50), offset: int = Query(0, ge=0, le=10000),
            actor=Depends(current_learner), user=Depends(get_current_user), db: Session = Depends(get_db)):
    return service.answers(db, actor, user, question_id, sort, limit, offset)


@router.post('/{question_id}/answers', status_code=201, dependencies=writing)
def answer(question_id: UUID, payload: DiscussionAnswerWrite, actor=Depends(current_learner), user=Depends(get_current_user), db: Session = Depends(get_db)):
    return service.save_answer(db, actor, user, question_id, payload)


@router.patch('/{question_id}/answers/{answer_id}', dependencies=writing)
def edit_answer(question_id: UUID, answer_id: UUID, payload: DiscussionAnswerWrite, actor=Depends(current_learner), user=Depends(get_current_user), db: Session = Depends(get_db)):
    return service.save_answer(db, actor, user, question_id, payload, answer_id)


@router.delete('/{question_id}/answers/{answer_id}', dependencies=writing)
def remove_answer(question_id: UUID, answer_id: UUID, actor=Depends(current_learner), user=Depends(get_current_user), db: Session = Depends(get_db)):
    return service.remove(db, actor, user, question_id, answer_id)


@router.put('/{question_id}/answers/{answer_id}/vote', dependencies=writing)
def vote_answer(question_id: UUID, answer_id: UUID, payload: DiscussionVoteWrite, actor=Depends(current_learner), db: Session = Depends(get_db)):
    return service.vote(db, actor, question_id, payload.voted, answer_id)


@router.post('/{question_id}/answers/{answer_id}/report', dependencies=writing)
def report_answer(question_id: UUID, answer_id: UUID, payload: DiscussionReportWrite, actor=Depends(current_learner), db: Session = Depends(get_db)):
    return service.report(db, actor, question_id, payload.reason, answer_id)
