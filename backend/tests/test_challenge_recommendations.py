"""Recommendations, presence, invitation lifetimes, duplicates and refunds."""
from datetime import datetime, timedelta, timezone
from uuid import UUID, uuid4

import pytest
from fastapi import HTTPException
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError

from app import models as m
from app.schemas.quiz_challenges import ChallengeCreate
from app.services import coins, quiz_challenges as service
from app.services.challenge_expiry import sweep_due
from test_quiz_challenges import COURSE, learner, request_for, seed_bank


@pytest.fixture
def prepared(db_factory, monkeypatch):
    actors, bank = seed_bank(db_factory)
    now = datetime(2026, 11, 18, 12, tzinfo=timezone.utc)
    monkeypatch.setattr(service, 'now_utc', lambda: now)
    with db_factory() as db:
        for key in actors:
            coins.ensure_wallet(db, key).balance = 500
        db.commit()
    return actors, bank, now


def live_request(db, actor, target):
    service.heartbeat(db, target)
    people = service.recommendations(db, actor, COURSE, active_only=True)['users']
    person = next(item for item in people if item['display_name'] == target.display_name)
    return ChallengeCreate(course_id=COURSE, recipient_token=person['selection_token'])


def test_catalog_includes_completed_shared_courses_and_excludes_unrelated_blocked_accounts(db_factory, prepared):
    actors, _, _ = prepared
    with db_factory() as db:
        first, second = [db.get(m.Learner, key) for key in actors[:2]]
        db.get(m.LearnerPath, (second.id, COURSE)).status = 'completed'
        outsider = learner(db, 'Outside', enroll=False)
        detached = learner(db, 'Detached account')
        detached.user_id = None
        demo = learner(db, 'Demo'); demo.is_demo = True
        db.add(m.QuizChallengeBlock(blocker_id=actors[2], blocked_id=first.id))
        db.commit()
        result = service.recommendations(db, first)
        assert [person['display_name'] for person in result['users']] == ['Sam']
        person = result['users'][0]
        assert person['status'] == 'offline'
        assert person['shared_courses'][0]['id'] == COURSE
        assert person['shared_courses'][0]['opponent_status'] == 'completed'
        assert str(second.id) not in str(person) and str(outsider.id) not in str(result)
        created = service.create(db, first, ChallengeCreate(course_id=COURSE,
            recipient_token=person['shared_courses'][0]['selection_token']))
        assert created['course_name'] == 'Path'


@pytest.mark.parametrize('seconds,active,online', [(59, True, True), (60, True, True),
    (61, False, True), (120, False, True), (121, False, False)])
def test_presence_windows_are_distinct(db_factory, prepared, seconds, active, online):
    actors, _, now = prepared
    with db_factory() as db:
        first, second = [db.get(m.Learner, key) for key in actors[:2]]
        db.add(m.QuizChallengePresence(learner_id=second.id, course_id=COURSE,
            last_seen_at=now - timedelta(seconds=seconds)))
        db.commit()
        roster = service.recommendations(db, first, active_only=True)['users']
        assert any(person['display_name'] == 'Sam' for person in roster) is active
        quiz = service.recommendations(db, first)['users']
        person = next(person for person in quiz if person['display_name'] == 'Sam')
        assert (person['status'] == 'active') is online


def test_live_send_rechecks_presence_with_one_minute_grace(db_factory, prepared, monkeypatch):
    actors, _, now = prepared
    with db_factory() as db:
        first, second = [db.get(m.Learner, key) for key in actors[:2]]
        request = live_request(db, first, second)
        monkeypatch.setattr(service, 'now_utc', lambda: now + timedelta(seconds=61))
        with pytest.raises(HTTPException, match='unavailable') as unavailable:
            service.create(db, first, request, active_duel=True)
        assert unavailable.value.status_code == 409
        monkeypatch.setattr(service, 'now_utc', lambda: now + timedelta(seconds=59))
        result = service.create(db, first, request, active_duel=True)
        row = db.get(m.QuizChallenge, UUID(result['id']))
        assert service.utc(row.expires_at) - service.utc(row.sent_at) == timedelta(seconds=30)


def test_quiz_duplicates_have_independent_48_hour_reservations_and_retry_is_idempotent(db_factory, prepared):
    actors, bank, now = prepared
    with db_factory() as db:
        first, second = [db.get(m.Learner, key) for key in actors[:2]]
        request = request_for(db, first, second, bank).model_copy(update={'request_id': uuid4()})
        one = service.create(db, first, request)
        retry = service.create(db, first, request)
        assert one['id'] == retry['id']
        two = service.create(db, first, request.model_copy(update={'request_id': uuid4()}))
        assert one['id'] != two['id']
        wallet = db.get(m.CoinWallet, first.id)
        assert wallet.reserved == 100 and wallet.balance == 500
        for result in [one, two]:
            row = db.get(m.QuizChallenge, UUID(result['id']))
            assert service.utc(row.expires_at) == now + timedelta(hours=48)
        service.heartbeat(db, second)
        assert service.utc(db.get(m.QuizChallenge, UUID(one['id'])).expires_at) == now + timedelta(hours=48)
        assert db.scalar(select(func.count()).select_from(m.QuizChallenge)) == 2


def test_active_duplicates_block_both_directions_and_database_enforces_it(db_factory, prepared):
    actors, _, now = prepared
    with db_factory() as db:
        first, second = [db.get(m.Learner, key) for key in actors[:2]]
        request = live_request(db, first, second)
        result = service.create(db, first, request, active_duel=True)
        with pytest.raises(HTTPException) as duplicate:
            service.create(db, first, request, active_duel=True)
        assert duplicate.value.status_code == 409
        assert not service.recommendations(db, first, COURSE, active_only=True)['users']
        original = db.get(m.QuizChallenge, UUID(result['id']))
        db.add(m.QuizChallenge(challenger_id=second.id, recipient_id=first.id,
            pair_key=original.pair_key, course_id=COURSE, question_set_id=original.question_set_id,
            quiz_title='Duplicate live match', topic_title='Path', question_count=5,
            is_active_duel=True, snapshot=original.snapshot, expires_at=now + timedelta(seconds=30)))
        with pytest.raises(IntegrityError):
            db.flush()


def test_expiry_worker_releases_each_reservation_once_without_a_learner_request(db_factory, prepared, monkeypatch):
    actors, bank, now = prepared
    with db_factory() as db:
        first, second = [db.get(m.Learner, key) for key in actors[:2]]
        request = request_for(db, first, second, bank)
        ids = [service.create(db, first, request)['id'] for _ in range(2)]
    monkeypatch.setattr(service, 'now_utc', lambda: now + timedelta(hours=48))
    assert sweep_due(db_factory) == 2
    assert sweep_due(db_factory) == 0
    with db_factory() as db:
        wallet = db.get(m.CoinWallet, actors[0])
        assert wallet.balance == 500 and wallet.reserved == 0
        for key in ids:
            row = db.get(m.QuizChallenge, UUID(key))
            assert row.status == 'expired'
            assert db.get(m.ChallengeCoinStake, row.id).status == 'released'
        assert db.scalar(select(func.count()).select_from(m.CoinTransaction).where(
            m.CoinTransaction.kind == 'release')) == 2


def test_accept_at_exact_deadline_expires_and_refunds_instead(db_factory, prepared, monkeypatch):
    actors, bank, now = prepared
    with db_factory() as db:
        first, second = [db.get(m.Learner, key) for key in actors[:2]]
        result = service.create(db, first, request_for(db, first, second, bank))
        key = UUID(result['id'])
        monkeypatch.setattr(service, 'now_utc', lambda: now + timedelta(hours=48))
        with pytest.raises(HTTPException) as expired:
            service.decide(db, second, key, 'accept')
        assert expired.value.status_code == 409
        assert db.get(m.QuizChallenge, key).status == 'expired'
        assert db.get(m.CoinWallet, first.id).reserved == 0


def test_accept_before_deadline_revalidates_xp_and_uses_existing_game_window(db_factory, prepared, monkeypatch):
    actors, bank, now = prepared
    with db_factory() as db:
        first, second = [db.get(m.Learner, key) for key in actors[:2]]
        result = service.create(db, first, request_for(db, first, second, bank))
        key = UUID(result['id'])
        db.get(m.CoinWallet, second.id).balance = 0; db.commit()
        with pytest.raises(HTTPException):
            service.decide(db, second, key, 'accept')
        assert db.get(m.QuizChallenge, key).status == 'pending'
        db.get(m.CoinWallet, second.id).balance = 100; db.commit()
        accepted_at = now + timedelta(hours=47)
        monkeypatch.setattr(service, 'now_utc', lambda: accepted_at)
        service.decide(db, second, key, 'accept')
        assert service.utc(db.get(m.QuizChallenge, key).expires_at) == accepted_at + timedelta(seconds=60)


def test_declining_one_duplicate_refunds_only_its_reservation(db_factory, prepared):
    actors, bank, _ = prepared
    with db_factory() as db:
        first, second = [db.get(m.Learner, key) for key in actors[:2]]
        request = request_for(db, first, second, bank)
        one, two = [service.create(db, first, request) for _ in range(2)]
        service.decide(db, second, UUID(one['id']), 'decline')
        assert db.get(m.CoinWallet, first.id).reserved == 50
        assert db.get(m.QuizChallenge, UUID(two['id'])).status == 'pending'


def test_heartbeat_from_another_session_keeps_presence_alive(db_factory, prepared, monkeypatch):
    actors, _, now = prepared
    with db_factory() as db:
        first, second = [db.get(m.Learner, key) for key in actors[:2]]
        service.heartbeat(db, second)
    monkeypatch.setattr(service, 'now_utc', lambda: now + timedelta(seconds=50))
    with db_factory() as db:
        service.heartbeat(db, db.get(m.Learner, actors[1]))
    monkeypatch.setattr(service, 'now_utc', lambda: now + timedelta(seconds=100))
    with db_factory() as db:
        assert any(person['display_name'] == 'Sam' for person in
            service.recommendations(db, db.get(m.Learner, actors[0]), active_only=True)['users'])


def test_catalog_tokens_are_bound_to_actor_course_and_mode(db_factory, prepared):
    actors, _, _ = prepared
    with db_factory() as db:
        first = db.get(m.Learner, actors[0])
        original = db.get(m.CertificationPath, COURSE)
        other = m.CertificationPath(id='other-shared-course', provider_id=original.provider_id,
            slug='other-shared-course', name='Other shared course', level='beginner',
            description='Other', estimated_hours=1, is_published=True)
        db.add(other); db.flush()
        for key in actors[:2]:
            db.add(m.LearnerPath(learner_id=key, path_id=other.id, status='completed'))
        db.commit()
        result = service.recommendations(db, first)
        sam = next(person for person in result['users'] if person['display_name'] == 'Sam')
        assert {course['id'] for course in sam['shared_courses']} == {COURSE, other.id}
        scoped = service.recommendations(db, first, other.id)['users']
        assert len(scoped) == 1 and len(scoped[0]['shared_courses']) == 1
        token = next(course['selection_token'] for course in sam['shared_courses'] if course['id'] == COURSE)
        payload = ChallengeCreate(course_id=COURSE, recipient_token=token)
        for actor, request, active in [
            (db.get(m.Learner, actors[2]), payload, False),
            (first, payload.model_copy(update={'course_id': other.id}), False),
            (first, payload, True),
        ]:
            with pytest.raises(HTTPException) as denied:
                service.create(db, actor, request, active_duel=active)
            assert denied.value.status_code == 422


@pytest.mark.parametrize('change', ['blocked', 'unenrolled', 'detached_account'])
def test_acceptance_rechecks_access_after_a_long_pending_invitation(db_factory, prepared, change):
    actors, bank, _ = prepared
    with db_factory() as db:
        first, second = [db.get(m.Learner, key) for key in actors[:2]]
        created = service.create(db, first, request_for(db, first, second, bank))
        if change == 'blocked':
            db.add(m.QuizChallengeBlock(blocker_id=first.id, blocked_id=second.id))
        elif change == 'unenrolled':
            db.delete(db.get(m.LearnerPath, (first.id, COURSE)))
        else:
            first.user_id = None
        db.commit()
        with pytest.raises(HTTPException):
            service.decide(db, second, UUID(created['id']), 'accept')
        assert db.get(m.QuizChallenge, UUID(created['id'])).status == 'pending'


def test_authenticated_background_stream_maintains_presence_until_session_revoked(db_factory, prepared, monkeypatch):
    from app.services import challenge_notifications as notifications
    from app.services.auth import issue_session
    actors, _, now = prepared
    monkeypatch.setattr(notifications, 'now_utc', lambda: service.now_utc())
    with db_factory() as db:
        second = db.get(m.Learner, actors[1])
        _, _, session = issue_session(db, db.get(m.CloudpathUser, second.user_id))
        session.expires_at = now + timedelta(days=1)
        db.commit()
        session_id, user_id = session.id, second.user_id
    assert notifications._poll(db_factory, actors[1], user_id, session_id, None)[0] is not None
    monkeypatch.setattr(service, 'now_utc', lambda: now + timedelta(seconds=100))
    assert notifications._poll(db_factory, actors[1], user_id, session_id, None)[0] is not None
    with db_factory() as db:
        seen = db.get(m.QuizChallengePresence, (actors[1], COURSE))
        assert service.utc(seen.last_seen_at) == now + timedelta(seconds=100)
        session = db.get(m.AuthSession, session_id)
        session.revoked_at = now + timedelta(seconds=101); db.commit()
    monkeypatch.setattr(service, 'now_utc', lambda: now + timedelta(seconds=200))
    assert notifications._poll(db_factory, actors[1], user_id, session_id, None) == (None, None)
    with db_factory() as db:
        assert not service.recommendations(db, db.get(m.Learner, actors[0]), active_only=True)['users']


def test_only_one_live_match_can_be_accepted_without_changing_other_invitation_deadlines(db_factory, prepared):
    actors, _, now = prepared
    with db_factory() as db:
        first, second, third = [db.get(m.Learner, key) for key in actors]
        one = service.create(db, first, live_request(db, first, second), active_duel=True)
        two = service.create(db, third, live_request(db, third, second), active_duel=True)
        service.decide(db, second, UUID(one['id']), 'accept', active_duel=True)
        with pytest.raises(HTTPException) as busy:
            service.decide(db, second, UUID(two['id']), 'accept', active_duel=True)
        assert busy.value.status_code == 409
        remaining = db.get(m.QuizChallenge, UUID(two['id']))
        assert remaining.status == 'pending'
        assert service.utc(remaining.expires_at) == now + timedelta(seconds=30)


def test_recommendations_supply_earned_xp_and_selected_avatar_reference(db_factory, prepared):
    from test_learner_appearance import appearance
    actors, _, _ = prepared
    with db_factory() as db:
        first, second = [db.get(m.Learner, key) for key in actors[:2]]
        wallet = db.get(m.CoinWallet, second.id)
        wallet.earned = 220
        saved = appearance()
        db.add(m.LearnerAppearance(learner_id=second.id, appearance=saved))
        db.commit()
        result = service.recommendations(db, first)
        person = next(item for item in result['users'] if item['display_name'] == 'Sam')
        assert person['xp'] == 220
        assert person['xp'] != wallet.balance
        assert person['avatar_url'].startswith(f'/api/v1/learner-profiles/{second.profile_key}/avatar?v=')
        assert str(second.id) not in str(result)
        assert saved['portrait_image'] not in str(result) and 'traits' not in str(result)
        no_picture = next(item for item in result['users'] if item['display_name'] == 'Unrelated learner')
        assert no_picture['avatar_url'] is None
        saved = {**saved, 'use_ai': True, 'ai_sprite': None}
        db.get(m.LearnerAppearance, second.id).appearance = saved
        db.commit()
        person = next(item for item in service.recommendations(db, first)['users'] if item['display_name'] == 'Sam')
        assert person['avatar_url'] is None
