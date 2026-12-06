import json
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from uuid import UUID, uuid4

import pytest
from fastapi import HTTPException
from pydantic import ValidationError
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from app import models as m
from app.api.routes import quiz_challenges as routes
from app.schemas.quiz_challenges import ChallengeCreate, ChallengeSubmission
from app.services import quiz_challenges as service


COURSE = 'challenge-path'


def learner(db, name='Learner', enroll=True):
    user = m.CloudpathUser(email=f'{uuid4()}@example.test', password_hash='unused', is_admin=False)
    db.add(user); db.flush()
    row = m.Learner(user_id=user.id, display_name=name)
    db.add(row); db.flush()
    # An authenticated learner starts with the successful-login XP reward.
    from app.services.auth import issue_session
    issue_session(db, user)
    if enroll and db.get(m.CertificationPath, COURSE):
        db.add(m.LearnerPath(learner_id=row.id, path_id=COURSE, status='in_progress'))
        db.flush()
    return row


def seed_bank(db_factory):
    with db_factory() as db:
        provider = m.Provider(id='challenge-provider', slug='challenge-provider', name='Provider')
        db.add(provider); db.flush()
        path = m.CertificationPath(id='challenge-path', provider_id=provider.id, slug='challenge-path', name='Path', level='beginner', description='Path', estimated_hours=1, is_published=True)
        topic = m.Topic(id='challenge-topic', slug='challenge-topic', title='Topic', duration_minutes=10, summary='Summary', example='Example', simple_explanation='Simple', simple_example='Example')
        db.add_all([path, topic]); db.flush()
        db.add(m.PathTopic(path_id=path.id, topic_id=topic.id, position=0))
        exam = m.CertificationExam(provider_id=provider.id, name='Path', level='beginner', catalog_key='challenge-practice', availability='available')
        db.add(exam); db.flush()
        quiz = m.ExamQuestionSet(exam_id=exam.id, status='published', source='curated', version=1)
        db.add(quiz); db.flush()
        for index in range(11):
            question = m.ExamQuestion(question_set_id=quiz.id, topic_id=topic.id, difficulty='easy', prompt=f'Question {index}', explanation=f'Explanation {index}', concept='Cloud', position=index, status='published' if index < 10 else 'draft')
            db.add(question); db.flush()
            db.add_all([m.ExamQuestionOption(question_id=question.id, option_text='Correct choice', position=0, is_correct=True), m.ExamQuestionOption(question_id=question.id, option_text='Wrong choice', position=1, is_correct=False)])
        actors = [learner(db, name) for name in ['Alex', 'Sam', 'Unrelated learner']]
        db.commit()
        return [row.id for row in actors], quiz.id


@pytest.fixture
def bank(db_factory):
    return seed_bank(db_factory)

def request_for(db, actor, target, quiz_id, count=5, course_id=COURSE):
    options = service.search(db, actor, course_id, target.display_name)
    enrollment = db.get(m.LearnerPath, (target.id, course_id))
    selected = next((item for item in options if item['display_name'] == service.public_name(target) and (item['match_label'] is None or item['match_label'] == enrollment.challenge_label)), None)
    if selected is None:
        raise HTTPException(422, 'No eligible course recipient')
    return ChallengeCreate(course_id=course_id, recipient_token=selected['selection_token'], question_count=count)


def create(db, actors, quiz_id, count=5):
    actor, target = [db.get(m.Learner, key) for key in actors[:2]]
    draft = service.create(db, actor, request_for(db, actor, target, quiz_id, count))
    row = db.get(m.QuizChallenge, UUID(draft['id']))
    result = service.submit(db, actor, row.id, payload(row))
    result['id'] = UUID(result['id'])
    return result


def payload(row, correct=True):
    return ChallengeSubmission(answers=[{'question_id': q['id'], 'response': q['correct_response'] if correct else next(o['id'] for o in q['options'] if o['id'] != q['correct_response'])} for q in row.snapshot['questions']])


def test_search_is_course_scoped_authenticated_and_minimal(db_factory, bank):
    actors, quiz_id = bank
    with db_factory() as db:
        first, second = [db.get(m.Learner, key) for key in actors[:2]]
        matches = service.search(db, first, COURSE, 'sAM')
        assert len(matches) == 1 and matches[0]['display_name'] == 'Sam'
        assert set(matches[0]) == {'selection_token', 'display_name', 'match_label'}
        assert str(second.id) not in json.dumps(matches)
        assert service.search(db, first, COURSE, 'Alex') == []
        assert service.search(db, first, COURSE, str(second.id)) == []
        assert service.search(db, first, COURSE, 'Nobody matches') == []
        second.display_name = 'private@example.test'; db.commit()
        assert service.search(db, first, COURSE, 'private') == []
        assert all(any(dep.call is routes.current_learner for dep in route.dependant.dependencies) for route in routes.router.routes)
        with pytest.raises(HTTPException) as anonymous:
            routes.current_learner(db, SimpleNamespace(id=uuid4(), is_admin=False))
        assert anonymous.value.status_code == 403


def test_search_rate_limit_is_persistent(db_factory, bank):
    actors, _ = bank
    for _ in range(60):
        with db_factory() as db:
            service.search(db, db.get(m.Learner, actors[0]), COURSE, 'No match')
    with db_factory() as db:
        with pytest.raises(HTTPException) as limited:
            service.search(db, db.get(m.Learner, actors[0]), COURSE, 'Sam')
        assert limited.value.status_code == 429


def test_same_questions_no_progress_leak_before_both_submit_and_ties(db_factory, bank):
    actors, quiz_id = bank
    with db_factory() as db:
        created = create(db, actors, quiz_id)
        assert created['status'] == 'pending' and 'questions' not in created
        first, second = [db.get(m.Learner, key) for key in actors[:2]]
        active = service.decide(db, second, created['id'], 'accept')
        row = db.get(m.QuizChallenge, created['id'])
        # Route parameters are UUIDs; service helpers also accept UUID IDs.
        a = service.finish(db, row, first.id)
        b = service.finish(db, row, second.id)
        assert active['questions'] == b['questions'] == [service.public_question(q) for q in row.snapshot['questions']]
        assert len(b['questions']) == 5
        assert all(q['prompt'] != 'Question 10' for q in b['questions'])
        assert a['my_submitted'] and a['results'] is None
        assert 'questions' not in a and 'review' not in a
        assert 'correct_response' not in json.dumps(b)
        result = service.submit(db, second, row.id, payload(row))
        assert result['status'] == 'completed'
        assert result['results']['outcome'] == 'tie'
        assert result['results']['my_score'] == result['results']['opponent_score'] == 5
        assert len(result['review']) == 5


def test_answers_are_frozen_and_unanswered_submissions_score_zero(db_factory, bank):
    actors, quiz_id = bank
    with db_factory() as db:
        created = create(db, actors, quiz_id)
        first, second = [db.get(m.Learner, key) for key in actors[:2]]
        service.decide(db, second, created['id'], 'accept')
        row = db.get(m.QuizChallenge, created['id'])
        with pytest.raises(HTTPException) as repeated:
            service.submit(db, first, row.id, payload(row))
        assert repeated.value.status_code == 409
        result = service.submit(db, second, row.id, ChallengeSubmission(answers=[]))
        assert result['results']['outcome'] == 'lost'
        assert result['results']['my_score'] == 0
        assert result['results']['opponent_score'] == 5
        assert result['review'][0]['is_correct'] is False
        assert all(item['my_answer'] is None and item['is_correct'] is False for item in result['review'])
        assert service.finish(db, row, first.id)['results']['outcome'] == 'won'


def test_original_snapshot_survives_published_question_edits(db_factory, bank):
    actors, quiz_id = bank
    with db_factory() as db:
        created = create(db, actors, quiz_id)
        row = db.get(m.QuizChallenge, created['id'])
        original = row.snapshot['questions'][0]
        db.get(m.ExamQuestion, UUID(original['id'])).prompt = 'Changed by admin'
        db.get(m.ExamQuestion, UUID(original['id'])).explanation = 'Changed explanation'
        db.commit()
        service.decide(db, db.get(m.Learner, actors[1]), row.id, 'accept')
        assert service.view(db, row, actors[1])['questions'][0]['prompt'] == original['prompt']
        result = service.submit(db, db.get(m.Learner, actors[1]), row.id, payload(row))
        assert result['review'][0]['explanation'] == original['explanation']


@pytest.mark.parametrize('operation', ['view', 'submit', 'decide', 'report'])
def test_nonparticipants_cannot_view_or_act(db_factory, bank, operation):
    actors, quiz_id = bank
    with db_factory() as db:
        created = create(db, actors, quiz_id)
        stranger = db.get(m.Learner, actors[2])
        with pytest.raises(HTTPException) as denied:
            if operation == 'view':
                service.owned_challenge(db, created['id'], stranger.id)
            elif operation == 'submit':
                service.submit(db, stranger, created['id'], ChallengeSubmission())
            elif operation == 'decide':
                service.decide(db, stranger, created['id'], 'accept')
            else:
                service.report(db, stranger, created['id'], 'Unwanted challenge')
        assert denied.value.status_code == 404
        assert routes.history('all', 50, 0, stranger, db) == []


def test_state_rules_duplicate_pairs_and_database_uniqueness(db_factory, bank):
    actors, quiz_id = bank
    with db_factory() as db:
        first, second = [db.get(m.Learner, key) for key in actors[:2]]
        with pytest.raises(HTTPException):
            service.create(db, first, ChallengeCreate(course_id=COURSE, recipient_token='x' * 43))
        created = create(db, actors, quiz_id)
        with pytest.raises(HTTPException) as duplicate:
            service.create(db, second, request_for(db, second, first, quiz_id))
        assert duplicate.value.status_code == 409
        with pytest.raises(HTTPException) as sender:
            service.decide(db, first, created['id'], 'accept')
        assert sender.value.status_code == 403
        with pytest.raises(HTTPException):
            service.submit(db, second, created['id'], ChallengeSubmission())
        assert service.decide(db, second, created['id'], 'decline')['status'] == 'declined'
        new = create(db, actors, quiz_id)
        original = db.get(m.QuizChallenge, new['id'])
        db.add(m.QuizChallenge(challenger_id=first.id, recipient_id=second.id, pair_key=original.pair_key,
            question_set_id=quiz_id, course_id=COURSE, quiz_title='Duplicate', topic_title='Topic', question_count=5, snapshot=original.snapshot,
            status='pending', expires_at=original.expires_at))
        with pytest.raises(IntegrityError):
            db.commit()


def test_invalid_submissions_cannot_supply_score_or_foreign_options(db_factory, bank):
    actors, quiz_id = bank
    with pytest.raises(ValidationError):
        ChallengeSubmission(answers=[], score=100)
    with db_factory() as db:
        created = create(db, actors, quiz_id)
        service.decide(db, db.get(m.Learner, actors[1]), created['id'], 'accept')
        row = db.get(m.QuizChallenge, created['id'])
        for qid, oid in [(str(uuid4()), str(uuid4())), (row.snapshot['questions'][0]['id'], str(uuid4()))]:
            with pytest.raises(HTTPException) as invalid:
                service.submit(db, db.get(m.Learner, actors[1]), row.id, ChallengeSubmission(answers=[{'question_id': qid, 'selected_option_id': oid}]))
            assert invalid.value.status_code == 422
        q = row.snapshot['questions'][0]
        with pytest.raises(ValidationError):
            ChallengeSubmission(answers=[{'question_id': q['id'], 'selected_option_id': q['correct_response']}] * 2)


@pytest.mark.parametrize('accepted', [False, True])
def test_expiration_hides_unaccepted_content_and_finishes_without_winner(db_factory, bank, monkeypatch, accepted):
    actors, quiz_id = bank
    with db_factory() as db:
        created = create(db, actors, quiz_id)
        row = db.get(m.QuizChallenge, created['id'])
        first, second = [db.get(m.Learner, key) for key in actors[:2]]
        if accepted:
            service.decide(db, second, row.id, 'accept')
        monkeypatch.setattr(service, 'now_utc', lambda: service.utc(row.expires_at) + timedelta(seconds=1))
        detail = service.finish(db, service.owned_challenge(db, row.id, second.id), second.id)
        assert detail['status'] == 'expired'
        if accepted:
            assert detail['results']['outcome'] == 'unfinished'
            assert detail['results']['my_score'] == 0
            assert len(detail['review']) == 5
        else:
            assert detail['results'] is None and 'review' not in detail and 'questions' not in detail
        with pytest.raises(HTTPException) as late:
            service.submit(db, second, row.id, ChallengeSubmission())
        assert late.value.status_code == 409


def test_blocks_cancel_pending_and_prevent_search_and_new_requests(db_factory, bank):
    actors, quiz_id = bank
    with db_factory() as db:
        created = create(db, actors, quiz_id)
        first, second = [db.get(m.Learner, key) for key in actors[:2]]
        service.set_block(db, second, created['id'], True)
        assert db.get(m.QuizChallenge, created['id']).status == 'declined'
        assert service.search(db, first, COURSE, 'Sam') == []
        assert service.search(db, second, COURSE, 'Alex') == []
        with pytest.raises(HTTPException):
            create(db, actors, quiz_id)
        service.set_block(db, second, created['id'], False)
        assert create(db, actors, quiz_id)['status'] == 'pending'


def test_report_uses_owned_support_ticket_and_is_deduplicated(db_factory, bank):
    actors, quiz_id = bank
    with db_factory() as db:
        created = create(db, actors, quiz_id)
        reporter = db.get(m.Learner, actors[1])
        result = service.report(db, reporter, created['id'], 'Repeated unwanted invitations')
        ticket = db.get(m.SupportTicket, UUID(result['ticket_id']))
        assert ticket.learner_id == reporter.id
        assert ticket.category == 'challenge_abuse'
        assert str(created['id']) in ticket.message
        assert not any(str(learner_id) in ticket.message for learner_id in actors)
        with pytest.raises(HTTPException) as duplicate:
            service.report(db, reporter, created['id'], 'Repeated unwanted invitations')
        assert duplicate.value.status_code == 409


def test_creation_daily_limit_and_quiz_publication(db_factory, bank):
    actors, quiz_id = bank
    with db_factory() as db:
        first, second = [db.get(m.Learner, key) for key in actors[:2]]
        db.get(m.ExamQuestionSet, quiz_id).status = 'draft'; db.commit()
        with pytest.raises(HTTPException) as draft:
            create(db, actors, quiz_id)
        assert draft.value.status_code == 422
        db.get(m.ExamQuestionSet, quiz_id).status = 'published'; db.commit()
        for _ in range(10):
            row = create(db, actors, quiz_id)
            service.decide(db, second, row['id'], 'decline')
        with pytest.raises(HTTPException) as limited:
            create(db, actors, quiz_id)
        assert limited.value.status_code == 429


def test_acceptance_revalidates_selected_published_questions(db_factory, bank):
    actors, quiz_id = bank
    with db_factory() as db:
        created = create(db, actors, quiz_id)
        row = db.get(m.QuizChallenge, created['id'])
        db.get(m.ExamQuestion, UUID(row.snapshot['questions'][0]['id'])).status = 'draft'; db.commit()
        with pytest.raises(HTTPException) as changed:
            service.decide(db, db.get(m.Learner, actors[1]), row.id, 'accept')
        assert changed.value.status_code == 409


def test_selected_questions_stay_within_quiz_and_formats_match_eligible_count(db_factory, bank):
    actors, quiz_id = bank
    with db_factory() as db:
        choices = service.practice_bank(db, db.get(m.Learner, actors[0]), COURSE)
        assert choices == {'available': True, 'eligible_question_count': 10, 'question_count': 5}
        created = create(db, actors, quiz_id)
        row = db.get(m.QuizChallenge, created['id'])
        source_ids = {str(key) for key in db.scalars(select(m.ExamQuestion.id).where(m.ExamQuestion.question_set_id == quiz_id, m.ExamQuestion.status == 'published')).all()}
        assert len(row.snapshot['questions']) == 5
        assert {q['id'] for q in row.snapshot['questions']}.issubset(source_ids)
        assert str(quiz_id) == row.snapshot['question_set_id']
        assert row.quiz_id is None
        with pytest.raises(ValidationError):
            ChallengeCreate(course_id=COURSE, recipient_token='x' * 43, question_count=10)



def test_block_during_accepted_challenge_keeps_existing_match_finishable(db_factory, bank):
    actors, quiz_id = bank
    with db_factory() as db:
        created = create(db, actors, quiz_id)
        first, second = [db.get(m.Learner, key) for key in actors[:2]]
        service.decide(db, second, created['id'], 'accept')
        service.set_block(db, second, created['id'], True)
        row = db.get(m.QuizChallenge, created['id'])
        assert row.status == 'accepted'
        assert service.submit(db, second, row.id, payload(row))['status'] == 'completed'


def test_outgoing_pending_invitation_limit(db_factory, bank):
    actors, quiz_id = bank
    with db_factory() as db:
        first = db.get(m.Learner, actors[0])
        from app.services.coins import ensure_wallet
        ensure_wallet(db, first.id).balance = 1000  # Fund the request-limit test's five reservations.
        targets = [learner(db, f'Recipient {index}') for index in range(6)]
        db.commit()
        for target in targets[:5]:
            service.create(db, first, request_for(db, first, target, quiz_id))
        with pytest.raises(HTTPException) as limited:
            service.create(db, first, request_for(db, first, targets[-1], quiz_id))
        assert limited.value.status_code == 429


def test_name_search_includes_completed_but_excludes_unenrolled_and_other_course_learners(db_factory, bank):
    actors, quiz_id = bank
    with db_factory() as db:
        actor = db.get(m.Learner, actors[0])
        outsider = learner(db, 'Sam outside course', enroll=False)
        completed = learner(db, 'Sam completed')
        db.get(m.LearnerPath, (completed.id, COURSE)).status = 'completed'
        duplicate = learner(db, 'Sam')
        db.commit()
        matches = service.search(db, actor, COURSE, 'sam')
        assert len(matches) == 3
        assert {item['display_name'] for item in matches} == {'Sam', 'Sam completed'}
        labels = {item['match_label'] for item in matches if item['display_name'] == 'Sam'}
        assert len(labels) == 2 and None not in labels
        assert db.get(m.LearnerPath, (duplicate.id, COURSE)).challenge_label in labels
        assert all(set(item) == {'display_name', 'match_label', 'selection_token'} for item in matches)
        assert not any(str(key) in json.dumps(matches) for key in [*actors, outsider.id, completed.id, duplicate.id])
        target = next(item for item in matches if item['match_label'] == db.get(m.LearnerPath, (duplicate.id, COURSE)).challenge_label)
        created = service.create(db, actor, ChallengeCreate(course_id=COURSE, recipient_token=target['selection_token']))
        assert db.get(m.QuizChallenge, UUID(created['id'])).recipient_id == duplicate.id
        assert 'id' not in created['opponent']
        assert created['course_name'] == 'Path'
        assert service.search(db, actor, COURSE, '%_') == []


def test_search_and_quiz_list_require_current_course_enrollment(db_factory, bank):
    actors, quiz_id = bank
    with db_factory() as db:
        actor = db.get(m.Learner, actors[0])
        assert service.courses(db, actor)[0]['my_match_label'] == db.get(m.LearnerPath, (actor.id, COURSE)).challenge_label
        db.get(m.LearnerPath, (actor.id, COURSE)).status = 'completed'; db.commit()
        assert service.courses(db, actor)[0]['status'] == 'completed'
        assert service.search(db, actor, COURSE, 'Sam')
        assert service.practice_bank(db, actor, COURSE)['available'] is True
        service.eligible_quizzes(db, actor, COURSE)
        db.delete(db.get(m.LearnerPath, (actor.id, COURSE))); db.commit()
        assert service.courses(db, actor) == []
        for action in [lambda: service.search(db, actor, COURSE, 'Sam'), lambda: service.eligible_quizzes(db, actor, COURSE)]:
            with pytest.raises(HTTPException) as denied:
                action()
            assert denied.value.status_code == 403


@pytest.mark.parametrize('sender_status,recipient_status', [
    ('completed', 'in_progress'), ('in_progress', 'completed'), ('completed', 'completed'),
])
def test_completed_course_participants_can_select_search_and_finish_challenges(db_factory, bank, sender_status, recipient_status):
    actors, quiz_id = bank
    completed_at = datetime(2026, 11, 1, tzinfo=timezone.utc)
    with db_factory() as db:
        sender, recipient = [db.get(m.Learner, key) for key in actors[:2]]
        for person, status in [(sender, sender_status), (recipient, recipient_status)]:
            enrollment = db.get(m.LearnerPath, (person.id, COURSE))
            enrollment.status = status; enrollment.is_active = False
            if status == 'completed': enrollment.completed_at = completed_at
        db.commit()
        courses = service.courses(db, sender)
        assert courses[0]['id'] == COURSE and courses[0]['status'] == sender_status
        request = request_for(db, sender, recipient, quiz_id)
        draft = service.create(db, sender, request)
        row = db.get(m.QuizChallenge, UUID(draft['id']))
        assert len(row.snapshot['questions']) == 5
        assert service.submit(db, sender, row.id, payload(row))['status'] == 'pending'
        assert service.decide(db, recipient, row.id, 'accept')['status'] == 'accepted'
        assert service.submit(db, recipient, row.id, payload(row))['status'] == 'completed'
        for person, status in [(sender, sender_status), (recipient, recipient_status)]:
            enrollment = db.get(m.LearnerPath, (person.id, COURSE))
            assert enrollment.status == status and enrollment.is_active is False
            if status == 'completed': assert service.utc(enrollment.completed_at) == completed_at


def test_course_completion_after_search_does_not_invalidate_selection_or_invitation(db_factory, bank):
    actors, quiz_id = bank
    with db_factory() as db:
        sender, recipient = [db.get(m.Learner, key) for key in actors[:2]]
        request = request_for(db, sender, recipient, quiz_id)
        db.get(m.LearnerPath, (recipient.id, COURSE)).status = 'completed'; db.commit()
        draft = service.create(db, sender, request)
        row = db.get(m.QuizChallenge, UUID(draft['id']))
        db.get(m.LearnerPath, (sender.id, COURSE)).status = 'completed'; db.commit()
        service.submit(db, sender, row.id, payload(row))
        assert service.decide(db, recipient, row.id, 'accept')['status'] == 'accepted'


@pytest.mark.parametrize('change', ['recipient_removed', 'sender_removed', 'blocked', 'course_unpublished'])
def test_creation_rechecks_eligibility_after_a_search(db_factory, bank, change):
    actors, quiz_id = bank
    with db_factory() as db:
        actor, target = [db.get(m.Learner, key) for key in actors[:2]]
        request = request_for(db, actor, target, quiz_id)
        if change == 'recipient_removed': db.delete(db.get(m.LearnerPath, (target.id, COURSE)))
        elif change == 'sender_removed': db.delete(db.get(m.LearnerPath, (actor.id, COURSE)))
        elif change == 'blocked': db.add(m.QuizChallengeBlock(blocker_id=target.id, blocked_id=actor.id))
        else: db.get(m.CertificationPath, COURSE).is_published = False
        db.commit()
        with pytest.raises(HTTPException) as denied:
            service.create(db, actor, request)
        assert denied.value.status_code in (403, 422)


def test_selection_tokens_are_bound_to_sender_course_and_expiry(db_factory, bank, monkeypatch):
    actors, quiz_id = bank
    with db_factory() as db:
        actor, target, stranger = [db.get(m.Learner, key) for key in actors]
        request = request_for(db, actor, target, quiz_id)
        with pytest.raises(HTTPException) as stolen:
            service.create(db, stranger, request)
        assert stolen.value.status_code == 422
        second_course = m.CertificationPath(id='other-course', provider_id='challenge-provider', slug='other-course', name='Other course', level='beginner', description='Other', estimated_hours=1, is_published=True)
        db.add(second_course); db.flush()
        db.add_all([m.LearnerPath(learner_id=person.id, path_id=second_course.id, status='in_progress') for person in [actor, target]])
        db.commit()
        wrong_course = request.model_copy(update={'course_id': second_course.id})
        with pytest.raises(HTTPException) as swapped:
            service.create(db, actor, wrong_course)
        assert swapped.value.status_code == 422
        now = service.now_utc()
        monkeypatch.setattr(service, 'now_utc', lambda: now + timedelta(minutes=11))
        with pytest.raises(HTTPException) as expired:
            service.create(db, actor, request)
        assert expired.value.status_code == 422
        with pytest.raises(ValidationError):
            ChallengeCreate(course_id=COURSE, recipient_id=target.id)


def test_acceptance_rechecks_both_course_enrollments(db_factory, bank):
    actors, quiz_id = bank
    with db_factory() as db:
        created = create(db, actors, quiz_id)
        db.delete(db.get(m.LearnerPath, (actors[0], COURSE))); db.commit()
        recipient = db.get(m.Learner, actors[1])
        with pytest.raises(HTTPException) as ended:
            service.decide(db, recipient, created['id'], 'accept')
        assert ended.value.status_code == 403
        assert service.decide(db, recipient, created['id'], 'decline')['status'] == 'declined'


def test_quiz_must_belong_to_the_selected_course(db_factory, bank):
    actors, quiz_id = bank
    with db_factory() as db:
        actor, target = [db.get(m.Learner, key) for key in actors[:2]]
        another = m.CertificationPath(id='separate-course', provider_id='challenge-provider', slug='separate-course', name='Unrelated separate course', level='beginner', description='Separate', estimated_hours=1, is_published=True)
        db.add(another); db.flush()
        db.add_all([m.LearnerPath(learner_id=person.id, path_id=another.id, status='in_progress') for person in [actor, target]])
        db.commit()
        request = request_for(db, actor, target, quiz_id, course_id=another.id)
        with pytest.raises(HTTPException) as unrelated_quiz:
            service.create(db, actor, request)
        assert unrelated_quiz.value.status_code == 422
        assert service.practice_bank(db, actor, another.id)['available'] is False


def test_duplicate_visible_names_and_block_list_never_expose_learner_ids(db_factory, bank):
    actors, quiz_id = bank
    with db_factory() as db:
        actor = db.get(m.Learner, actors[0])
        prefix = 'Long learner name ' + 'x' * 62
        first = learner(db, prefix + ' A')
        second = learner(db, prefix + ' B')
        db.commit()
        matches = service.search(db, actor, COURSE, 'Long learner')
        assert len(matches) == 2
        assert len({item['display_name'] for item in matches}) == 1
        assert all(item['match_label'] for item in matches)
        created = service.create(db, actor, ChallengeCreate(course_id=COURSE, recipient_token=matches[0]['selection_token']))
        service.set_block(db, actor, UUID(created['id']), True)
        blocked = routes.blocks(actor, db)
        assert len(blocked) == 1
        assert blocked[0]['challenge_id'] == created['id']
        assert blocked[0]['match_label'] == created['opponent']['match_label']
        assert not any(str(person.id) in json.dumps(blocked) for person in [actor, first, second])


def test_enrolled_admin_can_use_learner_challenges_with_cookie_auth(db_factory, bank):
    from fastapi import FastAPI
    from fastapi.testclient import TestClient
    from app.database.session import get_db
    from app.services.auth import issue_session
    actors, _ = bank
    app = FastAPI()
    app.include_router(routes.router)
    def session():
        with db_factory() as db:
            yield db
    app.dependency_overrides[get_db] = session
    with db_factory() as db:
        first, second = [db.get(m.Learner, key) for key in actors[:2]]
        for person in [first, second]:
            db.get(m.CloudpathUser, person.user_id).is_admin = True
        token, _, _ = issue_session(db, db.get(m.CloudpathUser, first.user_id))
        db.commit()
    with TestClient(app) as client:
        assert client.get('/api/v1/quiz-challenges/courses').status_code == 401
        client.cookies.set('cloudpath_session', token)
        courses = client.get('/api/v1/quiz-challenges/courses')
        assert courses.status_code == 200 and courses.json()[0]['id'] == COURSE
        matches = client.get('/api/v1/quiz-challenges/search', params={'course_id': COURSE, 'name': 'Sam'})
        assert matches.status_code == 200 and matches.json()[0]['display_name'] == 'Sam'
        bank_info = client.get('/api/v1/quiz-challenges/practice-bank', params={'course_id': COURSE})
        assert bank_info.status_code == 200 and bank_info.json()['question_count'] == 5
        created = client.post('/api/v1/quiz-challenges', json={'course_id': COURSE, 'recipient_token': matches.json()[0]['selection_token']})
        assert created.status_code == 201 and created.json()['question_count'] == 5


@pytest.mark.parametrize('kind', ['multiple_select', 'yes_no_statements', 'dropdown', 'drag_drop_match', 'html'])
def test_practice_formats_keep_full_question_and_score_server_side(db_factory, bank, kind):
    actors, bank_id = bank
    with db_factory() as db:
        questions = db.scalars(select(m.ExamQuestion).where(m.ExamQuestion.question_set_id == bank_id, m.ExamQuestion.status == 'published')).all()
        for question in questions:
            if kind == 'multiple_select':
                question.question_type = kind
                for option in db.scalars(select(m.ExamQuestionOption).where(m.ExamQuestionOption.question_id == question.id)).all():
                    option.is_correct = True
            elif kind == 'yes_no_statements':
                question.question_type = kind
                question.content_json = {'statements': [{'id': 's1', 'text': 'The provider manages the platform.'}, {'id': 's2', 'text': 'All services are free.'}]}
                question.answer_key_json = {'responses': {'s1': 'yes', 's2': 'no'}}
            elif kind == 'dropdown':
                question.question_type = kind
                question.content_json = {'responses': [{'id': 'r1', 'text_before': 'The cloud is', 'options': [{'id': 'o1', 'text': 'scalable'}, {'id': 'o2', 'text': 'always free'}]}]}
                question.answer_key_json = {'responses': {'r1': 'o1'}}
            elif kind == 'drag_drop_match':
                question.question_type = kind
                question.content_json = {'items': [{'id': 'i1', 'text': 'Platform'}], 'answer_areas': [{'id': 'a1', 'text': 'PaaS'}]}
                question.answer_key_json = {'responses': {'a1': 'i1'}}
            else:
                question.question_type = 'single_choice'
                question.content_json = {'question_html': '<h2>Full practice scenario</h2><label>Scale<input type="radio" name="r1" value="o1"></label><label>Free<input type="radio" name="r1" value="o2"></label>'}
                question.answer_key_json = {'html': {'r1': 'o1'}}
        db.commit()
        created = create(db, actors, bank_id)
        first, second = [db.get(m.Learner, key) for key in actors[:2]]
        accepted = service.decide(db, second, created['id'], 'accept')
        assert len(accepted['questions']) == 5
        assert 'correct_response' not in json.dumps(accepted)
        assert 'explanation' not in json.dumps(accepted)
        assert accepted['questions'][0]['question_type'] == ('single_choice' if kind == 'html' else kind)
        if kind == 'html':
            assert 'Full practice scenario' in accepted['questions'][0]['question_html']
        row = db.get(m.QuizChallenge, created['id'])
        result = service.submit(db, second, row.id, payload(row))
        assert result['results']['my_score'] == 5
        assert result['results']['opponent_score'] == 5
        assert all(item['correct_response'] for item in result['review'])


def test_legacy_topic_challenge_remains_finishable(db_factory, bank):
    actors, _ = bank
    with db_factory() as db:
        first, second = [db.get(m.Learner, key) for key in actors[:2]]
        questions = [{'id': str(uuid4()), 'prompt': 'Original topic question', 'options': [{'id': str(uuid4()), 'text': 'Right'}, {'id': str(uuid4()), 'text': 'Wrong'}], 'explanation': 'Original topic explanation'} for _ in range(5)]
        for question in questions:
            question['correct_option_id'] = question['options'][0]['id']
        row = m.QuizChallenge(challenger_id=first.id, recipient_id=second.id, pair_key=':'.join(sorted([str(first.id), str(second.id)])),
            course_id=COURSE, course_name='Path', quiz_title='Earlier topic challenge', topic_title='Topic', question_count=5,
            snapshot={'questions': questions}, status='accepted', accepted_at=service.now_utc(), expires_at=service.now_utc()+timedelta(hours=1))
        db.add(row); db.commit()
        service.submit(db, first, row.id, ChallengeSubmission(answers=[{'question_id': q['id'], 'selected_option_id': q['correct_option_id']} for q in questions]))
        result = service.submit(db, second, row.id, ChallengeSubmission())
        assert result['status'] == 'completed'
        assert result['results']['opponent_score'] == 5
        assert result['review'][0]['correct_response'] == questions[0]['correct_option_id']
