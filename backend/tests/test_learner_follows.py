import asyncio
import json
from datetime import timedelta
from uuid import UUID, uuid4
import pytest
from fastapi import HTTPException
from sqlalchemy import func, select
from app import models as m
from app.services import learner_follows as service, challenge_notifications as notifications, coins
from app.api.routes import quiz_challenges as notification_routes
from test_quiz_challenges import bank, learner, create
from test_challenge_notifications import session_for
from test_challenge_flow import parse_frame


def people(db, actors):
    return [db.get(m.Learner, key) for key in actors]


def test_follow_requires_acceptance_and_counts_are_directional(db_factory, bank):
    actors, _ = bank
    with db_factory() as db:
        first, second, third = people(db, actors)
        result = service.request_follow(db, first, second.profile_key)
        assert result['relationship'] == 'pending' and result['followers_count'] == 0
        assert result['can_view_connections'] is True
        assert result['can_view_profile'] is True
        assert service.profile(db, second, first)['incoming_request'] is True
        assert service.requests(db, first)['items'] == []
        assert service.requests(db, third)['items'] == []
        assert service.requests(db, second)['items'] == [{'display_name': first.display_name, 'profile_key': first.profile_key}]
        service.respond(db, second, first.profile_key, True)
        assert service.profile(db, first, first)['following_count'] == 1
        assert service.profile(db, first, first)['followers_count'] == 0
        assert service.profile(db, second, second)['followers_count'] == 1
        assert service.profile(db, second, second)['following_count'] == 0
        assert service.requests(db, second)['items'] == []
        # Following is not automatically reciprocal.
        assert service.profile(db, second, first)['relationship'] == 'none'
        assert service.profile(db, second, first)['follows_you'] is True
        assert service.profile(db, second, first)['can_view_profile'] is True
        assert service.profile(db, first, second)['can_view_profile'] is True


def test_profile_shares_available_coins_without_account_or_wallet_details(db_factory, bank):
    actors, _ = bank
    with db_factory() as db:
        first, second, third = people(db, actors)
        db.add(m.CoinWallet(learner_id=second.id, balance=180, reserved=50, earned=600, refund_debt=999)); db.commit()
        service.request_follow(db, first, second.profile_key); service.respond(db, second, first.profile_key, True)
        result = service.profile(db, third, second)
        assert result['can_view_profile'] is True
        assert result['coins'] == 130 and result['level'] == 'Gold'
        assert result['followers_count'] == 1 and result['following_count'] == 0
        assert result['incoming_request'] is False
        connected = service.profile(db, first, second)
        assert connected['coins'] == 130 and connected['level'] == 'Gold' and connected['followers_count'] == 1
        assert set(result) == {'profile_key', 'display_name', 'is_me', 'coins', 'level', 'followers_count', 'following_count', 'relationship', 'incoming_request', 'can_follow', 'can_view_profile', 'can_view_connections', 'follows_you'}
        serialized = json.dumps(result)
        assert str(second.id) not in serialized and str(second.user_id) not in serialized
        assert '@' not in serialized and 'refund_debt' not in serialized
        assert 'balance' not in result and 'reserved' not in result and 'earned' not in result
        with pytest.raises(HTTPException): service.target(db, str(second.id))


def test_duplicate_request_acceptance_and_unfollow_are_idempotent(db_factory, bank):
    actors, _ = bank
    with db_factory() as db:
        first, second, _ = people(db, actors)
        for _ in range(2): service.request_follow(db, first, second.profile_key)
        assert db.scalar(select(func.count()).select_from(m.LearnerFollowNotification)) == 1
        for _ in range(2): service.respond(db, second, first.profile_key, True)
        assert db.scalar(select(func.count()).select_from(m.LearnerFollowNotification)) == 2
        for _ in range(2): service.unfollow(db, first, second.profile_key)
        assert service.profile(db, first, first)['following_count'] == 0
        assert service.profile(db, second, second)['followers_count'] == 0
        assert service.profile(db, first, second)['can_view_profile'] is True
        assert service.profile(db, second, first)['can_view_profile'] is True


def test_accepting_either_crossed_request_approves_both_once(db_factory, bank):
    actors, _ = bank
    with db_factory() as db:
        first, second, _ = people(db, actors)
        service.request_follow(db, first, second.profile_key)
        service.request_follow(db, second, first.profile_key)
        assert service.profile(db, first, second)['relationship'] == 'pending'
        assert service.profile(db, second, first)['relationship'] == 'pending'
        service.respond(db, second, first.profile_key, True)
        for person, other in [(first, second), (second, first)]:
            assert service.profile(db, person, other)['relationship'] == 'accepted'
            assert service.profile(db, person, other)['follows_you'] is True
            assert service.requests(db, person)['items'] == []
            assert service.profile(db, person, person)['following_count'] == 1
            assert service.profile(db, person, person)['followers_count'] == 1
            assert [item['kind'] for item in notifications.inbox(db, person.id, unread_only=True)['items']] == ['follow_accepted']
        count = db.scalar(select(func.count()).select_from(m.LearnerFollowNotification))
        service.respond(db, second, first.profile_key, True)
        assert db.scalar(select(func.count()).select_from(m.LearnerFollowNotification)) == count


def test_follow_back_is_automatically_accepted_without_new_pending_request(db_factory, bank):
    actors, _ = bank
    with db_factory() as db:
        first, second, _ = people(db, actors)
        service.request_follow(db, first, second.profile_key); service.respond(db, second, first.profile_key, True)
        result = service.request_follow(db, second, first.profile_key)
        assert result['relationship'] == 'accepted'
        assert service.requests(db, first)['items'] == []
        assert service.requests(db, second)['items'] == []
        assert service.profile(db, first, first)['followers_count'] == 1
        count = db.scalar(select(func.count()).select_from(m.LearnerFollowNotification))
        service.request_follow(db, second, first.profile_key)
        assert db.scalar(select(func.count()).select_from(m.LearnerFollowNotification)) == count
        service.unfollow(db, second, first.profile_key)
        assert service.request_follow(db, second, first.profile_key)['relationship'] == 'accepted'


def test_normalize_old_crossed_requests_once_and_preserve_other_pending_requests(db_factory, bank):
    actors, _ = bank
    with db_factory() as db:
        first, second, third = people(db, actors)
        db.add_all([m.LearnerFollow(follower_id=first.id, followed_id=second.id, status='accepted'),
            m.LearnerFollow(follower_id=second.id, followed_id=first.id, status='pending'),
            m.LearnerFollow(follower_id=third.id, followed_id=first.id, status='pending')]); db.commit()
        assert service.approve_existing_reciprocal_requests(db) == 1
        assert service.profile(db, second, first)['relationship'] == 'accepted'
        assert service.profile(db, third, first)['relationship'] == 'pending'
        assert service.approve_existing_reciprocal_requests(db) == 0
        assert db.scalar(select(func.count()).select_from(m.LearnerFollowNotification)) == 1
        assert db.scalar(select(func.count()).select_from(m.CoinWallet)) == 0


def test_reciprocal_repair_preserves_cancelled_and_blocked_requests(db_factory, bank):
    actors, _ = bank
    with db_factory() as db:
        first, second, third = people(db, actors)
        db.add_all([m.LearnerFollow(follower_id=first.id, followed_id=second.id, status='accepted'),
            m.LearnerFollow(follower_id=second.id, followed_id=first.id, status='cancelled'),
            m.LearnerFollow(follower_id=third.id, followed_id=first.id, status='accepted'),
            m.LearnerFollow(follower_id=first.id, followed_id=third.id, status='pending'),
            m.QuizChallengeBlock(blocker_id=third.id, blocked_id=first.id)]); db.commit()
        assert service.approve_existing_reciprocal_requests(db) == 0
        assert db.get(m.LearnerFollow, (second.id, first.id)).status == 'cancelled'
        assert db.get(m.LearnerFollow, (first.id, third.id)).status == 'pending'


def test_learner_with_admin_access_still_has_a_limited_profile_and_follow_requests(db_factory, bank):
    actors, _ = bank
    with db_factory() as db:
        first, second, _ = people(db, actors)
        db.get(m.CloudpathUser, first.user_id).is_admin = True; db.commit()
        # A learner's administrative capability must not break their existing
        # leaderboard/notification references or disclose any admin data.
        assert service.target(db, first.profile_key).id == first.id
        service.request_follow(db, first, second.profile_key)
        assert service.requests(db, second)['items'][0]['profile_key'] == first.profile_key
        service.respond(db, second, first.profile_key, True)
        view = service.profile(db, second, service.target(db, first.profile_key))
        assert view['can_view_profile'] is True and view['follows_you'] is True
        assert 'is_admin' not in view and 'email' not in view and 'user_id' not in view


def test_decline_and_cancel_and_cooldown_do_not_add_followers(db_factory, bank):
    actors, _ = bank
    with db_factory() as db:
        first, second, _ = people(db, actors)
        service.request_follow(db, first, second.profile_key)
        service.respond(db, second, first.profile_key, False)
        assert service.profile(db, first, second)['relationship'] == 'none'
        assert notifications.inbox(db, second.id)['unread_count'] == 0
        with pytest.raises(HTTPException) as limited: service.request_follow(db, first, second.profile_key)
        assert limited.value.status_code == 429
        row = db.get(m.LearnerFollow, (first.id, second.id)); row.updated_at = service.now_utc() - timedelta(days=2); db.commit()
        service.request_follow(db, first, second.profile_key)
        assert notifications.inbox(db, second.id)['unread_count'] == 1
        service.unfollow(db, first, second.profile_key)
        assert service.requests(db, second)['items'] == []
        with pytest.raises(HTTPException): service.respond(db, second, first.profile_key, True)


def test_self_demo_blocked_deleted_and_nonrecipient_permissions(db_factory, bank):
    actors, _ = bank
    with db_factory() as db:
        first, second, third = people(db, actors)
        with pytest.raises(HTTPException) as own: service.request_follow(db, first, first.profile_key)
        assert own.value.status_code == 422
        service.request_follow(db, first, second.profile_key)
        with pytest.raises(HTTPException): service.respond(db, third, first.profile_key, True)
        with pytest.raises(HTTPException): service.respond(db, first, second.profile_key, True)
        db.add(m.QuizChallengeBlock(blocker_id=second.id, blocked_id=first.id)); db.commit()
        assert service.profile(db, first, second)['can_follow'] is False
        with pytest.raises(HTTPException): service.respond(db, second, first.profile_key, True)
        db.add(m.QuizChallengeBlock(blocker_id=third.id, blocked_id=second.id)); db.commit()
        with pytest.raises(HTTPException): service.request_follow(db, third, second.profile_key)
        second.is_demo = True; db.commit()
        with pytest.raises(HTTPException): service.target(db, second.profile_key)
        second.is_demo = False; second.user_id = None; db.commit()
        with pytest.raises(HTTPException): service.target(db, second.profile_key)


def test_follow_request_rate_limit_and_pagination(db_factory, bank):
    actors, _ = bank
    with db_factory() as db:
        first, second, _ = people(db, actors)
        others = [learner(db, f'Person {i}', enroll=False) for i in range(21)]; db.commit()
        for person in others[:20]: service.request_follow(db, first, person.profile_key)
        with pytest.raises(HTTPException) as limited: service.request_follow(db, first, second.profile_key)
        assert limited.value.status_code == 429
        service.request_follow(db, others[0], second.profile_key)
        service.request_follow(db, others[1], second.profile_key)
        page = service.requests(db, second, limit=1)
        assert len(page['items']) == 1 and page['next_offset'] == 1
        assert page['items'] != service.requests(db, second, limit=1, offset=1)['items']


def test_follow_notifications_use_private_combined_inbox_and_read_ownership(db_factory, bank):
    actors, _ = bank
    with db_factory() as db:
        first, second, third = people(db, actors)
        service.request_follow(db, first, second.profile_key)
        inbox = notifications.inbox(db, second.id)
        item = inbox['items'][0]
        assert inbox['unread_count'] == 1 and item['kind'] == 'follow_request'
        assert item['profile_key'] == first.profile_key and item['challenge_id'] is None
        assert str(first.id) not in json.dumps(item) and '@' not in json.dumps(item)
        assert notifications.inbox(db, third.id)['items'] == []
        with pytest.raises(HTTPException): notification_routes.read_notification(UUID(item['id']), first, db)
        notification_routes.read_notification(UUID(item['id']), second, db)
        assert notifications.inbox(db, second.id)['unread_count'] == 0
        service.respond(db, second, first.profile_key, True)
        assert notifications.inbox(db, first.id)['items'][0]['kind'] == 'follow_accepted'
        notifications.mark_all_read(db, first.id)
        assert notifications.inbox(db, first.id, unread_only=True)['items'] == []


def test_mixed_follow_and_challenge_inbox_pagination_and_mark_all(db_factory, bank):
    actors, bank_id = bank
    with db_factory() as db:
        first, second, _ = people(db, actors)
        create(db, actors, bank_id)
        service.request_follow(db, first, second.profile_key)
        page = notifications.inbox(db, second.id, limit=1)
        assert page['total_count'] == 2 and page['unread_count'] == 2 and page['next_offset'] == 1
        second_page = notifications.inbox(db, second.id, limit=1, offset=1)
        assert page['items'][0]['id'] != second_page['items'][0]['id']
        assert {page['items'][0]['kind'], second_page['items'][0]['kind']} == {'invitation', 'follow_request'}
        notifications.mark_all_read(db, second.id)
        assert notifications.inbox(db, second.id)['unread_count'] == 0


def test_live_feed_delivers_follow_request_and_acceptance(db_factory, bank, monkeypatch):
    actors, _ = bank
    monkeypatch.setattr(notifications, 'STREAM_INTERVAL', 0)
    with db_factory() as db:
        second, _, session = session_for(db, actors[1])
        async def read():
            stream = notifications.live_events(db, second, session)
            assert parse_frame(await anext(stream))['data']['unread_count'] == 0
            with db_factory() as other:
                first, recipient, _ = people(other, actors)
                service.request_follow(other, first, recipient.profile_key)
            frame = parse_frame(await anext(stream))
            assert frame['data']['items'][0]['kind'] == 'follow_request'
            await stream.aclose()
        asyncio.run(read())


def test_real_leaderboard_rows_link_to_opaque_profiles_demos_do_not(db_factory, bank):
    actors, _ = bank
    with db_factory() as db:
        first, second, _ = people(db, actors)
        demo = m.Learner(display_name='Demo person', is_demo=True); db.add(demo); db.commit()
        result = coins.leaderboard(db, first, None, 25, 0)
        assert next(row for row in result['items'] if row['display_name'] == second.display_name)['profile_key'] == second.profile_key
        assert next(row for row in result['items'] if row['is_demo'])['profile_key'] is None


def test_own_connection_lists_have_correct_direction_and_only_accepted_people(db_factory, bank):
    actors, _ = bank
    with db_factory() as db:
        first, second, third = people(db, actors)
        service.request_follow(db, first, second.profile_key)
        assert service.connections(db, first, 'following')['items'] == []
        assert service.connections(db, second, 'followers')['items'] == []
        service.respond(db, second, first.profile_key, True)
        waiting = learner(db, 'Pending learner', enroll=False); db.commit()
        service.request_follow(db, waiting, second.profile_key)  # No reciprocal request: still pending.
        service.request_follow(db, second, third.profile_key)
        service.respond(db, third, second.profile_key, True)
        following = service.connections(db, first, 'following')
        assert following['total_count'] == 1 and following['next_offset'] is None
        assert following['items'] == [{'profile_key': second.profile_key, 'display_name': second.display_name,
            'relationship': 'accepted', 'follows_you': False}]
        followers = service.connections(db, second, 'followers')
        assert followers['items'] == [{'profile_key': first.profile_key, 'display_name': first.display_name,
            'relationship': 'none', 'follows_you': True}]
        assert service.connections(db, first, 'followers')['total_count'] == 0
        assert service.connections(db, third, 'followers')['items'][0]['profile_key'] == second.profile_key
        assert str(second.id) not in json.dumps(following) and '@' not in json.dumps(following)


def test_unfollow_updates_both_private_lists_counts_and_mutual_metadata(db_factory, bank):
    actors, _ = bank
    with db_factory() as db:
        first, second, _ = people(db, actors)
        service.request_follow(db, first, second.profile_key); service.respond(db, second, first.profile_key, True)
        service.request_follow(db, second, first.profile_key); service.respond(db, first, second.profile_key, True)
        assert service.connections(db, first, 'followers')['items'][0]['relationship'] == 'accepted'
        assert service.connections(db, first, 'following')['items'][0]['follows_you'] is True
        service.unfollow(db, first, second.profile_key)
        assert service.connections(db, first, 'following')['items'] == []
        assert service.connections(db, second, 'followers')['items'] == []
        assert service.profile(db, first, first)['following_count'] == 0
        assert service.profile(db, second, second)['followers_count'] == 0
        assert service.connections(db, first, 'followers')['items'][0]['relationship'] == 'none'


def test_private_connection_pagination_and_unavailable_accounts(db_factory, bank):
    actors, _ = bank
    with db_factory() as db:
        first, second, third = people(db, actors)
        for person in [second, third]:
            service.request_follow(db, first, person.profile_key); service.respond(db, person, first.profile_key, True)
        one = service.connections(db, first, 'following', limit=1)
        two = service.connections(db, first, 'following', limit=1, offset=1)
        assert one['total_count'] == 2 and one['next_offset'] == 1 and two['next_offset'] is None
        assert one['items'][0]['profile_key'] != two['items'][0]['profile_key']
        assert service.connections(db, first, 'following', offset=20)['items'] == []
        third.is_demo = True; db.commit()
        assert service.connections(db, first, 'following')['total_count'] == 1
        assert service.profile(db, first, first)['following_count'] == 1
        second.user_id = None; db.commit()
        assert service.connections(db, first, 'following')['total_count'] == 0
        assert service.profile(db, first, first)['following_count'] == 0
        with pytest.raises(HTTPException): service.connections(db, first, 'all')


def test_leaderboard_profile_connections_visible_before_follow_acceptance(db_factory, bank):
    actors, _ = bank
    with db_factory() as db:
        viewer, owner, other = people(db, actors)
        service.request_follow(db, other, owner.profile_key); service.respond(db, owner, other.profile_key, True)
        service.request_follow(db, owner, other.profile_key); service.respond(db, other, owner.profile_key, True)
        overview = service.profile(db, viewer, owner)
        assert overview['can_view_connections'] is True and overview['can_view_profile'] is True
        assert overview['followers_count'] == 1 and overview['following_count'] == 1
        assert overview['coins'] == 100 and overview['level'] == 'Bronze'
        for kind in ['followers', 'following']:
            page = service.connections(db, viewer, kind, profile_key=owner.profile_key)
            assert page['items'] == [{'profile_key': other.profile_key, 'display_name': other.display_name,
                'relationship': 'none', 'follows_you': False}]
            assert page['total_count'] == 1
            assert '@' not in json.dumps(page) and str(other.id) not in json.dumps(page)
        # Visiting someone else's following never grants ownership of their follows.
        service.unfollow(db, viewer, other.profile_key)
        assert service.connections(db, owner, 'following')['total_count'] == 1
        service.request_follow(db, viewer, owner.profile_key)  # Pending not shown in lists.
        assert service.connections(db, other, 'followers', profile_key=owner.profile_key)['total_count'] == 1


def test_other_profile_lists_respect_blocks_and_filter_blocked_members(db_factory, bank):
    actors, _ = bank
    with db_factory() as db:
        viewer, owner, other = people(db, actors)
        service.request_follow(db, other, owner.profile_key); service.respond(db, owner, other.profile_key, True)
        db.add(m.QuizChallengeBlock(blocker_id=viewer.id, blocked_id=other.id)); db.commit()
        assert service.connections(db, viewer, 'followers', profile_key=owner.profile_key)['items'] == []
        assert service.profile(db, viewer, owner)['followers_count'] == 0
        assert service.connections(db, owner, 'followers')['total_count'] == 1
        db.add(m.QuizChallengeBlock(blocker_id=owner.id, blocked_id=viewer.id)); db.commit()
        assert service.profile(db, viewer, owner)['can_view_connections'] is False
        assert service.profile(db, viewer, owner)['followers_count'] is None
        assert service.profile(db, viewer, owner)['coins'] is None
        assert service.profile(db, viewer, owner)['level'] is None
        with pytest.raises(HTTPException) as forbidden:
            service.connections(db, viewer, 'followers', profile_key=owner.profile_key)
        assert forbidden.value.status_code == 403


def test_http_profile_auth_ownership_and_cookie_origin_protection(db_factory, bank, monkeypatch):
    from fastapi import FastAPI
    from fastapi.testclient import TestClient
    from app.api.routes import learner_follows as routes
    from app.database.session import get_db
    from app.api.middleware import protect_cookie_writes
    from app.core.config import settings
    actors, _ = bank
    monkeypatch.setattr(settings, 'public_writes_enabled', True)
    app = FastAPI(); app.include_router(routes.router); app.middleware('http')(protect_cookie_writes)
    def session():
        with db_factory() as db: yield db
    app.dependency_overrides[get_db] = session
    with db_factory() as db:
        first, token, _ = session_for(db, actors[0]); first_key = first.profile_key
        second, second_token, _ = session_for(db, actors[1]); second_key = second.profile_key
        third, third_token, _ = session_for(db, actors[2])
    with TestClient(app) as client:
        assert client.get(f'/api/v1/learner-profiles/{second_key}').status_code == 401
        assert client.get('/api/v1/learner-profiles/me/followers').status_code == 401
        client.cookies.set('cloudpath_session', token)
        assert client.get(f'/api/v1/learner-profiles/{second_key}').headers['cache-control'] == 'no-store'
        assert client.get(f'/api/v1/learner-profiles/{second_key}/followers').json()['items'] == []
        assert client.get(f'/api/v1/learner-profiles/{second_key}/following').json()['items'] == []
        assert client.get(f'/api/v1/learner-profiles/{second_key}/requests').status_code == 422
        assert client.get('/api/v1/learner-profiles/me/followers').json()['items'] == []
        assert client.get(f'/api/v1/learner-profiles/{actors[1]}').status_code == 422
        endpoint = f'/api/v1/learner-profiles/{second_key}/follow'
        assert client.post(endpoint, headers={'Origin':'https://untrusted.example'}).status_code == 403
        assert client.post(endpoint, headers={'Origin':'http://localhost:5173'}).json()['relationship'] == 'pending'
        client.cookies.set('cloudpath_session', third_token)
        assert client.post(f'/api/v1/learner-profiles/{first_key}/respond', json={'accept':True}, headers={'Origin':'http://localhost:5173'}).status_code == 404
        client.cookies.set('cloudpath_session', second_token)
        response = client.post(f'/api/v1/learner-profiles/{first_key}/respond', json={'accept':True}, headers={'Origin':'http://localhost:5173'})
        assert response.status_code == 200
        assert client.get('/api/v1/learner-profiles/me').json()['followers_count'] == 1
        followers = client.get('/api/v1/learner-profiles/me/followers')
        assert followers.headers['cache-control'] == 'no-store'
        assert followers.json()['items'][0]['profile_key'] == first_key
        assert client.get('/api/v1/learner-profiles/me/following').json()['items'] == []
        # A supplied owner cannot redirect an authenticated person's list query.
        assert client.get(f'/api/v1/learner-profiles/me/following?learner_id={actors[0]}').json()['items'] == []
        assert client.get(f'/api/v1/learner-profiles/{first_key}/following').json()['total_count'] == 1
        assert client.get('/api/v1/learner-profiles/me/followers?limit=1000').status_code == 422
