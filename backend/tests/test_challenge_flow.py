import asyncio
import json
from datetime import timedelta
from types import SimpleNamespace
from uuid import UUID, uuid4
import pytest
from fastapi import HTTPException
from sqlalchemy import func, select
from app import models as m
from app.api.routes import quiz_challenges as routes
from app.core.config import settings
from app.schemas.quiz_challenges import ChallengeSubmission
from app.services import quiz_challenges as service
from app.services import challenge_ai
from app.services.ai_usage import current_period
from test_quiz_challenges import bank, create, payload, request_for, COURSE


def test_private_draft_then_delivery_and_one_notification(db_factory, bank, monkeypatch):
    actors, bank_id = bank
    with db_factory() as db:
        first, second = [db.get(m.Learner, key) for key in actors[:2]]
        draft = service.create(db, first, request_for(db, first, second, bank_id))
        challenge_id = UUID(draft['id'])
        row = db.get(m.QuizChallenge, challenge_id)
        assert draft['status'] == 'draft' and len(draft['questions']) == 5
        assert draft['sent_at'] is None and draft['results'] is None
        assert routes.history('received', 50, 0, second, db) == []
        assert routes.notifications(second, db)['unread_count'] == 0
        assert routes.notifications(second, db)['items'] == []
        for action in [lambda: service.owned_challenge(db, challenge_id, second.id),
                       lambda: service.decide(db, second, challenge_id, 'accept'),
                       lambda: service.submit(db, second, challenge_id, payload(row)),
                       lambda: service.set_block(db, second, challenge_id, True),
                       lambda: service.report(db, second, challenge_id, 'Unwanted challenge')]:
            with pytest.raises(HTTPException) as hidden:
                action()
            assert hidden.value.status_code == 404
        assert row.status == 'draft' and row.challenger_submitted_at is None
        sent_time = service.now_utc() + timedelta(hours=2)
        monkeypatch.setattr(service, 'now_utc', lambda: sent_time)
        delivered = service.submit(db, first, challenge_id, payload(row))
        assert delivered['status'] == 'pending' and delivered['my_submitted']
        assert delivered['results'] is None and 'review' not in delivered
        assert service.utc(row.expires_at) == sent_time + timedelta(hours=24)
        received = routes.history('received', 50, 0, second, db)
        assert len(received) == 1 and received[0]['results'] is None
        notifications = routes.notifications(second, db)
        assert notifications['unread_count'] == 1
        assert notifications['items'][0]['kind'] == 'invitation'
        assert not any(str(key) in json.dumps(notifications) for key in actors)
        with pytest.raises(HTTPException):
            service.submit(db, first, challenge_id, payload(row))
        assert routes.notifications(second, db)['unread_count'] == 1
        accepted = service.decide(db, second, challenge_id, 'accept')
        assert accepted['questions'] == draft['questions']
        result = service.submit(db, second, challenge_id, payload(row, correct=False))
        assert result['status'] == 'completed'
        assert result['results']['my_score'] == 0 and result['results']['opponent_score'] == 5
        assert len(result['review']) == 5
        assert routes.notifications(first, db)['items'][0]['kind'] == 'results'
        assert len(routes.notifications(second, db)['items']) == 2


@pytest.mark.parametrize('sender_count,recipient_count', [(0, 0), (0, 3), (3, 0), (3, 3), (5, 2)])
def test_submit_missing_answers_delivers_locks_and_scores_zero_for_each_omitted_question(db_factory, bank, sender_count, recipient_count):
    actors, bank_id = bank
    with db_factory() as db:
        first, second = [db.get(m.Learner, key) for key in actors[:2]]
        draft = service.create(db, first, request_for(db, first, second, bank_id))
        row = db.get(m.QuizChallenge, UUID(draft['id']))
        sent = service.submit(db, first, row.id, ChallengeSubmission(answers=payload(row).answers[:sender_count]))
        assert sent['status'] == 'pending' and sent['results'] is None
        assert row.challenger_score == sender_count and row.challenger_submitted_at is not None
        assert 'review' not in sent and 'questions' not in sent
        assert routes.notifications(second, db)['unread_count'] == 1
        with pytest.raises(HTTPException) as repeated:
            service.submit(db, first, row.id, payload(row))
        assert repeated.value.status_code == 409
        service.decide(db, second, row.id, 'accept')
        result = service.submit(db, second, row.id, ChallengeSubmission(answers=payload(row).answers[:recipient_count]))
        assert result['status'] == 'completed'
        assert result['results']['my_score'] == recipient_count
        assert result['results']['opponent_score'] == sender_count
        assert sum(item['is_correct'] for item in result['review']) == recipient_count
        assert all(item['my_answer'] is None and not item['is_correct'] for item in result['review'][recipient_count:])
        if sender_count == recipient_count:
            assert result['results']['outcome'] == 'tie'
        assert routes.notifications(first, db)['items'][0]['kind'] == 'results'
        assert len(routes.notifications(second, db)['items']) == 2
        assert db.get(m.CoinWallet, first.id).reserved == db.get(m.CoinWallet, second.id).reserved == 0
        expected_first = 100 + 10 * sender_count if sender_count > recipient_count else 100 - 10 * (5 - sender_count)
        expected_second = 100 + 10 * recipient_count if recipient_count > sender_count else 100 - 10 * (5 - recipient_count)
        assert db.get(m.CoinWallet, first.id).balance == expected_first
        assert db.get(m.CoinWallet, second.id).balance == expected_second


@pytest.mark.parametrize('kind', ['multiple_select', 'yes_no_statements', 'dropdown', 'html'])
def test_partly_answered_structured_question_scores_zero_and_does_not_block_submission(db_factory, bank, kind):
    actors, bank_id = bank
    with db_factory() as db:
        for question in db.scalars(select(m.ExamQuestion).where(m.ExamQuestion.question_set_id == bank_id)).all():
            if kind == 'multiple_select':
                question.question_type = kind
                for option in db.scalars(select(m.ExamQuestionOption).where(m.ExamQuestionOption.question_id == question.id)).all():
                    option.is_correct = True
            else:
                question.question_type = 'yes_no_statements' if kind == 'yes_no_statements' else 'dropdown'
                question.answer_key_json = {'responses': {'s1': 'yes', 's2': 'no'}}
                question.content_json = {'statements': [{'id': 's1', 'text': 'One statement'}, {'id': 's2', 'text': 'Another statement'}]}
                if kind == 'dropdown':
                    question.content_json = {'responses': [{'id': key, 'text_before': text, 'options': [{'id': 'yes', 'text': 'Yes'}, {'id': 'no', 'text': 'No'}]} for key, text in [('s1', 'First answer'), ('s2', 'Second answer')]]}
                if kind == 'html':
                    question.question_type = 'single_choice'
                    question.content_json = {'question_html': '<label>First<select name="s1"><option value="yes">Yes</option><option value="no">No</option></select></label><label>Second<select name="s2"><option value="yes">Yes</option><option value="no">No</option></select></label>'}
                    question.answer_key_json = {'html': {'s1': 'yes', 's2': 'no'}}
        db.commit()
        first, second = [db.get(m.Learner, key) for key in actors[:2]]
        draft = service.create(db, first, request_for(db, first, second, bank_id))
        row = db.get(m.QuizChallenge, UUID(draft['id']))
        partial = payload(row).answers[:4]
        expected = row.snapshot['questions'][3]['correct_response']
        partial[3].response = expected[:1] if isinstance(expected, list) else {'s1': 'yes'}
        service.submit(db, first, row.id, ChallengeSubmission(answers=partial))
        assert row.challenger_score == 3
        service.decide(db, second, row.id, 'accept')
        service.submit(db, second, row.id, ChallengeSubmission())
        review = service.finish(db, row, first.id)['review']
        assert not review[3]['is_correct'] and not review[4]['is_correct']
        assert review[4]['my_answer'] is None


def test_notifications_are_owned_and_mark_read_idempotently(db_factory, bank):
    actors, bank_id = bank
    with db_factory() as db:
        created = create(db, actors, bank_id)
        first, second, stranger = [db.get(m.Learner, key) for key in actors]
        notification = routes.notifications(second, db)['items'][0]
        assert routes.notifications(first, db)['items'] == []
        assert routes.notifications(stranger, db)['items'] == []
        for person in [first, stranger]:
            with pytest.raises(HTTPException) as denied:
                routes.read_notification(UUID(notification['id']), person, db)
            assert denied.value.status_code == 404
        assert routes.read_notification(UUID(notification['id']), second, db)['read'] is True
        assert routes.read_notification(UUID(notification['id']), second, db)['read'] is True
        assert routes.notifications(second, db)['unread_count'] == 0


@pytest.mark.parametrize('change', ['blocked', 'recipient_removed', 'unpublished'])
def test_draft_delivery_rechecks_eligibility(db_factory, bank, change):
    actors, bank_id = bank
    with db_factory() as db:
        first, second = [db.get(m.Learner, key) for key in actors[:2]]
        draft = service.create(db, first, request_for(db, first, second, bank_id))
        row = db.get(m.QuizChallenge, UUID(draft['id']))
        if change == 'blocked':
            db.add(m.QuizChallengeBlock(blocker_id=second.id, blocked_id=first.id))
        elif change == 'recipient_removed':
            db.delete(db.get(m.LearnerPath, (second.id, COURSE)))
        else:
            db.get(m.ExamQuestionSet, bank_id).status = 'draft'
        db.commit()
        with pytest.raises(HTTPException):
            service.submit(db, first, row.id, payload(row))
        assert row.status == 'draft' and row.challenger_submitted_at is None
        assert db.scalar(select(func.count()).select_from(m.QuizChallengeNotification)) == 0


def test_expired_unsent_draft_never_appears_to_recipient(db_factory, bank, monkeypatch):
    actors, bank_id = bank
    with db_factory() as db:
        first, second = [db.get(m.Learner, key) for key in actors[:2]]
        draft = service.create(db, first, request_for(db, first, second, bank_id))
        row = db.get(m.QuizChallenge, UUID(draft['id']))
        now = service.utc(row.expires_at) + timedelta(seconds=1)
        monkeypatch.setattr(service, 'now_utc', lambda: now)
        assert service.finish(db, service.owned_challenge(db, row.id, first.id), first.id)['status'] == 'expired'
        assert routes.history('received', 50, 0, second, db) == []
        with pytest.raises(HTTPException) as denied:
            service.owned_challenge(db, row.id, second.id)
        assert denied.value.status_code == 404
        assert routes.notifications(second, db)['items'] == []


@pytest.fixture
def fake_ai(monkeypatch):
    from google import genai
    calls = []
    class Models:
        fail = False
        async def count_tokens(self, **kwargs):
            calls.append(('count', kwargs['contents']))
            return SimpleNamespace(total_tokens=40)
        fail_after_first = False
        async def generate_content_stream(self, **kwargs):
            calls.append(('generate', kwargs['contents']))
            if self.fail:
                raise RuntimeError('Test provider failure')
            async def chunks():
                try:
                    calls.append(('chunk', 'first'))
                    yield SimpleNamespace(text='### Why this answer is correct\n\n', usage_metadata=None, candidates=[])
                    if self.fail_after_first:
                        raise RuntimeError('Test interrupted provider stream')
                    calls.append(('chunk', 'second'))
                    yield SimpleNamespace(text='The platform manages the operating system.',
                        usage_metadata=SimpleNamespace(prompt_token_count=40, candidates_token_count=20), candidates=[])
                finally:
                    calls.append(('stream_closed', None))
            return chunks()
    models = Models()
    async def close():
        calls.append(('close', None))
    monkeypatch.setattr(genai, 'Client', lambda **kwargs: SimpleNamespace(aio=SimpleNamespace(models=models, aclose=close)))
    for key, value in [('ai_generation_enabled', True), ('public_writes_enabled', True), ('google_api_key', 'test-key')]:
        monkeypatch.setattr(settings, key, value)
    return models, calls


def completed(db, actors, bank_id):
    created = create(db, actors, bank_id)
    row = db.get(m.QuizChallenge, created['id'])
    recipient = db.get(m.Learner, actors[1])
    service.decide(db, recipient, row.id, 'accept')
    service.submit(db, recipient, row.id, payload(row))
    return row


def test_ai_review_uses_owned_snapshot_and_charges_only_requester(db_factory, bank, fake_ai):
    actors, bank_id = bank
    _, calls = fake_ai
    with db_factory() as db:
        row = completed(db, actors, bank_id)
        actor = db.get(m.Learner, actors[0])
        question = row.snapshot['questions'][0]
        frames = asyncio.run(read_explanation(db, actor, row.id, UUID(question['id'])))
        assert [frame['event'] for frame in frames] == ['meta', 'delta', 'delta', 'done']
        assert 'Why this answer' in frames[-1]['data']['answer']
        event = db.scalar(select(m.AIUsageEvent))
        assert event.learner_id == actor.id and event.feature == 'challenge_explanation'
        assert event.total_tokens == 60 and event.status == 'succeeded'
        assert current_period(db, actor.id).included_tokens_used == 60
        assert current_period(db, actors[1]).included_tokens_used == 0
        prompt = next(value for kind, value in calls if kind == 'generate')
        assert question['prompt'] in prompt and 'correct_answer' in prompt and 'your_answer' in prompt
        assert 'opponent_answer' not in prompt


@pytest.mark.parametrize('state', ['locked', 'stranger', 'wrong_question', 'no_tokens'])
def test_ai_review_rejects_locked_foreign_or_unfunded_requests(db_factory, bank, fake_ai, state):
    actors, bank_id = bank
    _, calls = fake_ai
    with db_factory() as db:
        if state == 'locked':
            result = create(db, actors, bank_id)
            row = db.get(m.QuizChallenge, result['id'])
        else:
            row = completed(db, actors, bank_id)
        actor = db.get(m.Learner, actors[2] if state == 'stranger' else actors[0])
        qid = uuid4() if state == 'wrong_question' else UUID(row.snapshot['questions'][0]['id'])
        if state == 'no_tokens':
            period = current_period(db, actor.id)
            period.included_tokens_used = period.included_token_limit
            db.commit()
        with pytest.raises(HTTPException) as denied:
            asyncio.run(challenge_ai.explain_question(db, actor, row.id, qid))
        assert denied.value.status_code == {'locked': 409, 'stranger': 404, 'wrong_question': 404, 'no_tokens': 403}[state]
        assert calls == []


def test_ai_failure_refunds_reserved_tokens(db_factory, bank, fake_ai):
    actors, bank_id = bank
    models, _ = fake_ai
    models.fail = True
    with db_factory() as db:
        row = completed(db, actors, bank_id)
        actor = db.get(m.Learner, actors[0])
        frames = asyncio.run(read_explanation(db, actor, row.id, UUID(row.snapshot['questions'][0]['id'])))
        assert frames[-1]['event'] == 'error'
        assert 'reserved tokens were returned' in frames[-1]['data']['message']
        assert current_period(db, actor.id).included_tokens_used == 0
        assert db.scalar(select(m.AIUsageEvent)).status == 'failed'


def parse_frame(frame):
    lines = frame.splitlines()
    return {'event': lines[0].removeprefix('event: '), 'data': json.loads(next(line[6:] for line in lines if line.startswith('data: ')))}


async def read_explanation(db, actor, challenge_id, question_id):
    stream = await challenge_ai.explain_question(db, actor, challenge_id, question_id)
    return [parse_frame(frame) async for frame in stream]


def test_ai_stream_delivers_first_delta_before_provider_finishes_and_cancels_cleanly(db_factory, bank, fake_ai):
    actors, bank_id = bank
    _, calls = fake_ai
    with db_factory() as db:
        row = completed(db, actors, bank_id)
        actor = db.get(m.Learner, actors[0])
        async def partial():
            response = await routes.explain(row.id, UUID(row.snapshot['questions'][0]['id']), actor, db)
            assert response.media_type == 'text/event-stream'
            assert response.headers['x-accel-buffering'] == 'no'
            assert 'no-store' in response.headers['cache-control']
            stream = response.body_iterator
            assert parse_frame(await anext(stream))['event'] == 'meta'
            delta = parse_frame(await anext(stream))
            assert delta['event'] == 'delta' and 'Why this answer' in delta['data']['text']
            assert ('chunk', 'second') not in calls
            await stream.aclose()
        asyncio.run(partial())
        assert ('stream_closed', None) in calls and ('close', None) in calls
        assert current_period(db, actor.id).included_tokens_used == 0
        assert db.scalar(select(m.AIUsageEvent)).status == 'failed'


def test_ai_partial_stream_failure_returns_error_and_refunds(db_factory, bank, fake_ai):
    actors, bank_id = bank
    models, calls = fake_ai
    models.fail_after_first = True
    with db_factory() as db:
        row = completed(db, actors, bank_id)
        actor = db.get(m.Learner, actors[0])
        frames = asyncio.run(read_explanation(db, actor, row.id, UUID(row.snapshot['questions'][0]['id'])))
        assert [item['event'] for item in frames] == ['meta', 'delta', 'error']
        assert ('close', None) in calls
        assert current_period(db, actor.id).included_tokens_used == 0
