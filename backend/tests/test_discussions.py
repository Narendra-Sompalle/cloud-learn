import json
from datetime import timedelta
from uuid import UUID, uuid4
from types import SimpleNamespace
import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient
from pydantic import ValidationError
from sqlalchemy import select, func
from app import models as m
from app.services import discussions as service
from app.schemas.discussions import DiscussionQuestionWrite, DiscussionAnswerWrite
from test_quiz_challenges import bank, COURSE


def actor(db, actors, index=0):
    person = db.get(m.Learner, actors[index])
    return person, db.get(m.CloudpathUser, person.user_id)


def ask(db, actors, index=0, **changes):
    person, user = actor(db, actors, index)
    data = {'title': 'How does cloud scaling work?', 'body': 'Please explain scaling with a practical example.', 'tags': ['Azure', 'azure', 'az-900'], 'course_id': COURSE, **changes}
    return service.save_question(db, person, user, DiscussionQuestionWrite(**data))


def test_questions_are_shared_but_author_details_ids_accounts_and_private_data_are_not(db_factory, bank):
    actors, _ = bank
    with db_factory() as db:
        q = ask(db, actors)
        other, user = actor(db, actors, 1)
        result = service.questions(db, other, user)
        assert result['items'][0]['title'] == q['title']
        assert result['items'][0]['author_name'] == 'Alex'
        assert result['items'][0]['tags'] == ['az-900', 'azure']
        assert not result['items'][0]['is_owner'] and not result['items'][0]['can_delete']
        text = json.dumps(result)
        assert '@' not in text and not any(str(key) in text for key in actors)
        assert not any(key in text for key in ('password', 'email', 'learner_id', 'profile_url', 'balance'))
        db.get(m.Learner, actors[0]).display_name = 'private@example.test'; db.commit()
        assert service.detail(db, other, user, UUID(q['id']))['author_name'] == 'Learner'


def test_owner_edits_and_removes_while_other_learners_cannot(db_factory, bank):
    actors, _ = bank
    with db_factory() as db:
        q = ask(db, actors); key = UUID(q['id'])
        first, user = actor(db, actors)
        second, other = actor(db, actors, 1)
        change = DiscussionQuestionWrite(title='Updated cloud question', body='Updated question description.', tags=['network'])
        with pytest.raises(HTTPException) as denied: service.save_question(db, second, other, change, key)
        assert denied.value.status_code == 403
        with pytest.raises(HTTPException): service.remove(db, second, other, key)
        saved = service.save_question(db, first, user, change, key)
        assert saved['tags'] == ['network'] and saved['course'] is None
        assert service.questions(db, first, user, tag='azure')['items'] == []
        service.remove(db, first, user, key)
        with pytest.raises(HTTPException) as gone: service.detail(db, second, other, key)
        assert gone.value.status_code == 404
        assert service.questions(db, second, other)['items'] == []


def test_answers_votes_and_question_association_are_checked(db_factory, bank):
    actors, _ = bank
    with db_factory() as db:
        q = UUID(ask(db, actors)['id']); other_q = UUID(ask(db, actors, 2)['id'])
        first, first_user = actor(db, actors)
        second, second_user = actor(db, actors, 1)
        answer = service.save_answer(db, second, second_user, q, DiscussionAnswerWrite(body='Azure can add instances as demand grows.'))
        key = UUID(answer['id'])
        assert service.detail(db, first, first_user, q)['answer_count'] == 1
        for _ in range(2): assert service.vote(db, first, q, True, key) == {'votes': 1, 'voted': True}
        assert service.vote(db, first, q, False, key) == {'votes': 0, 'voted': False}
        with pytest.raises(HTTPException): service.vote(db, second, q, True, key)
        with pytest.raises(HTTPException) as wrong: service.vote(db, first, other_q, True, key)
        assert wrong.value.status_code == 404
        with pytest.raises(HTTPException): service.save_answer(db, first, first_user, q, DiscussionAnswerWrite(body='Foreign edit'), key)
        with pytest.raises(HTTPException): service.remove(db, first, first_user, q, key)
        service.save_answer(db, second, second_user, q, DiscussionAnswerWrite(body='Updated with a useful explanation.'), key)
        assert service.answers(db, first, first_user, q)['items'][0]['body'] == 'Updated with a useful explanation.'
        service.remove(db, second, second_user, q, key)
        assert service.answers(db, first, first_user, q)['items'] == []
        assert service.detail(db, first, first_user, q)['answer_count'] == 0


def test_question_votes_are_unique_and_self_votes_are_rejected(db_factory, bank):
    actors, _ = bank
    with db_factory() as db:
        key = UUID(ask(db, actors)['id'])
        first, user = actor(db, actors)
        second, _ = actor(db, actors, 1)
        with pytest.raises(HTTPException) as own: service.vote(db, first, key, True)
        assert own.value.status_code == 422
        assert own.value.detail == "This is your question. You can't vote for it."
        assert db.scalar(select(func.count()).select_from(m.DiscussionQuestionVote)) == 0
        service.vote(db, second, key, True); service.vote(db, second, key, True)
        assert service.detail(db, first, user, key)['votes'] == 1
        service.vote(db, second, key, False); service.vote(db, second, key, False)
        assert service.detail(db, first, user, key)['votes'] == 0


def test_search_tags_course_mine_sorts_and_pagination(db_factory, bank):
    actors, _ = bank
    with db_factory() as db:
        a = ask(db, actors, title='Why does autoscaling help?', body='Scale workers for demand spikes.', tags=['scaling'])
        b = ask(db, actors, 1, title='What does cloud storage cost?', course_id=None, tags=['storage'])
        first, user = actor(db, actors)
        second, second_user = actor(db, actors, 1)
        service.vote(db, first, UUID(b['id']), True)
        service.save_answer(db, second, second_user, UUID(a['id']), DiscussionAnswerWrite(body='Add more instances.'))
        assert [q['id'] for q in service.questions(db, first, user, search='WORKERS')['items']] == [a['id']]
        assert [q['id'] for q in service.questions(db, first, user, tag='SCALING')['items']] == [a['id']]
        assert [q['id'] for q in service.questions(db, first, user, mine=True)['items']] == [a['id']]
        assert [q['id'] for q in service.questions(db, first, user, course_id=COURSE)['items']] == [a['id']]
        assert service.questions(db, first, user, sort='unanswered')['items'][0]['id'] == b['id']
        page = service.questions(db, first, user, sort='votes', limit=1)
        assert page['items'][0]['id'] == b['id'] and page['next_offset'] == 1
        assert service.questions(db, first, user, sort='votes', limit=1, offset=1)['items'][0]['id'] == a['id']
        assert service.questions(db, first, user, search='%')['items'] == []  # Search metacharacters are literal.
        db.get(m.DiscussionQuestion, UUID(b['id'])).created_at = service.now() - timedelta(days=10); db.commit()
        assert service.questions(db, first, user, sort='trending')['items'][0]['id'] == a['id']


def test_removed_questions_hide_answers_and_reject_writes_and_votes(db_factory, bank):
    actors, _ = bank
    with db_factory() as db:
        first, user = actor(db, actors)
        second, other = actor(db, actors, 1)
        key = UUID(ask(db, actors)['id'])
        service.save_answer(db, second, other, key, DiscussionAnswerWrite(body='An answer.'))
        service.remove(db, first, user, key)
        for action in [lambda: service.answers(db, second, other, key), lambda: service.vote(db, second, key, True), lambda: service.save_answer(db, second, other, key, DiscussionAnswerWrite(body='Hidden answer'))]:
            with pytest.raises(HTTPException) as gone: action()
            assert gone.value.status_code == 404


def test_reports_reuse_private_support_queue_and_moderation_hides_content(db_factory, bank):
    actors, _ = bank
    with db_factory() as db:
        key = UUID(ask(db, actors)['id'])
        second, user = actor(db, actors, 1)
        service.report(db, second, key, 'This post contains abuse.')
        with pytest.raises(HTTPException) as repeated: service.report(db, second, key, 'Repeated report')
        assert repeated.value.status_code == 409
        queue = service.moderation_reports(db)
        assert queue['items'][0]['title'] == 'How does cloud scaling work?'
        assert 'contains abuse' in queue['items'][0]['reason']
        service.resolve_report(db, UUID(queue['items'][0]['id']), True)
        assert service.moderation_reports(db)['items'] == []
        with pytest.raises(HTTPException): service.detail(db, second, user, key)
        assert db.scalar(select(m.SupportTicket)).status == 'resolved'


def test_answer_reports_moderation_and_admin_delete_preserve_other_posts(db_factory, bank):
    actors, _ = bank
    with db_factory() as db:
        key = UUID(ask(db, actors)['id'])
        first, user = actor(db, actors)
        second, second_user = actor(db, actors, 1)
        moderator, admin = actor(db, actors, 2)
        admin.is_admin = True; db.commit()
        answer_id = UUID(service.save_answer(db, second, second_user, key, DiscussionAnswerWrite(body='This is an answer.'))['id'])
        service.report(db, first, key, 'Please review this answer.', answer_id)
        report_id = UUID(service.moderation_reports(db)['items'][0]['id'])
        service.resolve_report(db, report_id, False)
        assert len(service.answers(db, first, user, key)['items']) == 1  # Dismissing a report keeps content.
        service.remove(db, moderator, admin, key, answer_id)
        assert service.detail(db, first, user, key)['answer_count'] == 0
        assert service.detail(db, moderator, admin, key)['can_delete'] is True
        with pytest.raises(HTTPException):
            service.save_question(db, moderator, admin, DiscussionQuestionWrite(title='Admin rewrite', body='Must not rewrite another learner.'), key)
        service.remove(db, moderator, admin, key)
        with pytest.raises(HTTPException): service.detail(db, first, user, key)


def test_answers_sort_by_votes_and_paginate(db_factory, bank):
    actors, _ = bank
    with db_factory() as db:
        key = UUID(ask(db, actors)['id'])
        first, user = actor(db, actors)
        second, second_user = actor(db, actors, 1)
        older_id = UUID(service.save_answer(db, second, second_user, key, DiscussionAnswerWrite(body='An older helpful answer.'))['id'])
        db.get(m.DiscussionAnswer, older_id).created_at = service.now() - timedelta(days=1); db.commit()
        newer_id = UUID(service.save_answer(db, second, second_user, key, DiscussionAnswerWrite(body='A newer answer.'))['id'])
        service.vote(db, first, key, True, older_id)
        page = service.answers(db, first, user, key, limit=1)
        assert page['items'][0]['id'] == str(older_id) and page['next_offset'] == 1
        assert service.answers(db, first, user, key, limit=1, offset=1)['items'][0]['id'] == str(newer_id)
        assert service.answers(db, first, user, key, sort='newest')['items'][0]['id'] == str(newer_id)


def test_cookie_session_writes_are_protected_against_cross_origin_requests(db_factory, bank, monkeypatch):
    from app.main import create_app
    from app.database.session import get_db
    from app.services.auth import issue_session
    from app.core.config import settings
    actors, _ = bank
    monkeypatch.setattr(settings, 'public_writes_enabled', True)
    with db_factory() as db:
        _, user = actor(db, actors)
        token, _, _ = issue_session(db, user); db.commit()
        app = create_app()
        def session(): yield db
        app.dependency_overrides[get_db] = session
        with TestClient(app) as client:
            client.cookies.set('cloudpath_session', token)
            payload = {'title': 'Cloud question', 'body': 'A detailed question about cloud services.'}
            assert client.post('/api/v1/discussions', json=payload, headers={'Origin':'https://untrusted.example'}).status_code == 403
            assert client.post('/api/v1/discussions', json=payload, headers={'Origin':'http://localhost:5173'}).status_code == 201


@pytest.mark.parametrize('changes', [{'title': '  '}, {'body': ' '}, {'tags': ['bad tag']}, {'tags': ['x'] * 11}, {'author_id': str(uuid4())}])
def test_question_validation_rejects_invalid_content_or_client_authorship(changes):
    with pytest.raises(ValidationError):
        DiscussionQuestionWrite(**{'title': 'Valid title', 'body': 'Full question body.', **changes})


def test_published_courses_and_daily_post_limit(db_factory, bank):
    actors, _ = bank
    with db_factory() as db:
        first, user = actor(db, actors)
        with pytest.raises(HTTPException): ask(db, actors, course_id='missing-course')
        for i in range(10): ask(db, actors, title=f'Cloud question number {i}')
        with pytest.raises(HTTPException) as limited: ask(db, actors)
        assert limited.value.status_code == 429
        assert db.scalar(select(func.count()).select_from(m.CoinWallet)) == 0  # Discussions grant no coins.


def test_http_auth_write_gating_privacy_and_admin_permissions(db_factory, bank, monkeypatch):
    from app.main import create_app
    from app.database.session import get_db
    from app.services.auth import get_current_user
    from app.core.config import settings
    actors, _ = bank
    monkeypatch.setattr(settings, 'public_writes_enabled', True)
    with db_factory() as db:
        first, user = actor(db, actors)
        app = create_app()
        def session(): yield db
        app.dependency_overrides[get_db] = session
        with TestClient(app) as client:
            assert client.get('/api/v1/discussions').status_code == 401
            app.dependency_overrides[get_current_user] = lambda: user
            created = client.post('/api/v1/discussions', json={'title':'Cloud question', 'body':'Detailed question body.', 'tags':['AZURE']})
            assert created.status_code == 201
            key = created.json()['id']
            result = client.get('/api/v1/discussions')
            assert result.status_code == 200 and result.headers['cache-control'] == 'no-store'
            assert client.get('/api/v1/discussions/tags?search=az').json() == [{'tag':'azure','questions':1}]
            assert client.get('/api/v1/discussions/courses').json()[0]['id'] == COURSE
            assert client.get('/api/v1/discussions/moderation/reports').status_code == 403
            assert client.post('/api/v1/discussions', json={'title':'Question title','body':'Full description.', 'author_id':str(first.id)}).status_code == 422
            assert client.get('/api/v1/discussions?sort=invalid').status_code == 422
            monkeypatch.setattr(settings, 'public_writes_enabled', False)
            assert client.post(f'/api/v1/discussions/{key}/answers',json={'body':'My answer.'}).status_code == 503
            monkeypatch.setattr(settings, 'public_writes_enabled', True)
            user.is_admin = True; db.commit()
            assert client.get('/api/v1/discussions/moderation/reports').status_code == 200
