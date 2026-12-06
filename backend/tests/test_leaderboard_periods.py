from datetime import datetime, timedelta, timezone
from uuid import uuid4
import pytest
from fastapi import HTTPException
from sqlalchemy import select
from app import models as m
from app.services import coins
from test_quiz_challenges import bank, COURSE


def record(db, learner_id, amount, at, kind='section_completed', earned=True, course_id=COURSE):
    key = f'test-period:{uuid4()}'
    wallet = coins.ensure_wallet(db, learner_id)
    coins.entry(db, wallet, kind, key, balance=amount, earned=amount if earned else 0, course_id=course_id)
    db.flush()
    db.scalar(select(m.CoinTransaction).where(m.CoinTransaction.idempotency_key == key)).created_at = at


def test_daily_and_overall_have_independent_scores_positions_and_pagination(db_factory, bank):
    actors, _ = bank
    now = datetime(2026, 11, 13, 10, tzinfo=timezone.utc)
    with db_factory() as db:
        actor = db.get(m.Learner, actors[0])
        record(db, actors[0], 200, now - timedelta(days=1))
        record(db, actors[0], 30, now)
        record(db, actors[1], 10, now - timedelta(days=1))
        record(db, actors[1], 60, now)
        record(db, actors[0], 9999, now, kind='purchase', earned=False)
        db.commit()
        daily = coins.leaderboard(db, actor, COURSE, 1, 0, 'daily', 'Asia/Kolkata', now)
        assert daily['my_rank'] == 2 and daily['my_earned'] == 30
        assert daily['items'][0]['display_name'] == 'Sam' and daily['items'][0]['earned'] == 60
        assert not daily['items'][0]['is_me']  # Own position remains available outside the visible page.
        assert daily['next_offset'] == 1
        overall = coins.leaderboard(db, actor, COURSE, 25, 0, 'overall', 'Asia/Kolkata', now)
        assert overall['my_rank'] == 1 and overall['my_earned'] == 230
        assert overall['items'][0]['is_me']
        assert overall['date'] is None and overall['window_start'] is None


def test_daily_includes_local_midnight_but_excludes_previous_and_next_days(db_factory, bank):
    actors, _ = bank
    start = datetime(2026, 11, 12, 18, 30, tzinfo=timezone.utc)
    end = start + timedelta(days=1)
    with db_factory() as db:
        actor = db.get(m.Learner, actors[0])
        record(db, actor.id, 100, start - timedelta(seconds=1))
        record(db, actor.id, 30, start)
        record(db, actor.id, 10, end - timedelta(seconds=1))
        record(db, actor.id, 200, end)
        db.commit()
        daily = coins.leaderboard(db, actor, COURSE, 25, 0, 'daily', 'Asia/Kolkata', end - timedelta(seconds=1))
        assert daily['date'] == '2026-11-13' and daily['my_earned'] == 40
        assert datetime.fromisoformat(daily['window_start']) == start
        assert datetime.fromisoformat(daily['window_end']) == end
        tomorrow = coins.leaderboard(db, actor, COURSE, 25, 0, 'daily', 'Asia/Kolkata', end)
        assert tomorrow['date'] == '2026-11-14' and tomorrow['my_earned'] == 200


def test_daily_ties_and_zero_earnings_still_show_the_learner_position(db_factory, bank):
    actors, _ = bank
    now = datetime(2026, 11, 13, 10, tzinfo=timezone.utc)
    with db_factory() as db:
        actor = db.get(m.Learner, actors[0])
        empty = coins.leaderboard(db, actor, COURSE, 25, 0, 'daily', 'UTC', now)
        assert empty['my_rank'] == 1 and empty['my_earned'] == 0
        record(db, actors[0], 30, now); record(db, actors[1], 30, now); db.commit()
        tied = coins.leaderboard(db, actor, COURSE, 25, 0, 'daily', 'UTC', now)
        assert [row['rank'] for row in tied['items']] == [1, 1, 2]


@pytest.mark.parametrize('now,hours', [
    (datetime(2026, 3, 8, 12, tzinfo=timezone.utc), 23),
    (datetime(2026, 11, 1, 12, tzinfo=timezone.utc), 25),
])
def test_daily_window_follows_timezone_daylight_saving_boundaries(db_factory, bank, now, hours):
    actors, _ = bank
    with db_factory() as db:
        board = coins.leaderboard(db, db.get(m.Learner, actors[0]), COURSE, 25, 0, 'daily', 'America/New_York', now)
        assert datetime.fromisoformat(board['window_end']) - datetime.fromisoformat(board['window_start']) == timedelta(hours=hours)


def test_invalid_reporting_period_or_timezone_is_rejected(db_factory, bank):
    actors, _ = bank
    with db_factory() as db:
        actor = db.get(m.Learner, actors[0])
        for period, zone in [('weekly', 'UTC'), ('daily', 'Not/A_Timezone')]:
            with pytest.raises(HTTPException) as error:
                coins.leaderboard(db, actor, COURSE, 25, 0, period, zone)
            assert error.value.status_code == 422


def test_period_and_timezone_query_contract_keeps_course_permissions(db_factory, bank):
    from fastapi.testclient import TestClient
    from app.main import create_app
    from app.database.session import get_db
    from app.services.auth import get_current_user
    actors, _ = bank
    with db_factory() as db:
        actor = db.get(m.Learner, actors[0])
        user = db.get(m.CloudpathUser, actor.user_id)
        app = create_app()
        def session(): yield db
        app.dependency_overrides[get_db] = session
        app.dependency_overrides[get_current_user] = lambda: user
        with TestClient(app) as client:
            daily = client.get('/api/v1/coins/leaderboard', params={'course_id': COURSE, 'period': 'daily', 'timezone': 'Asia/Kolkata'})
            assert daily.status_code == 200
            result = daily.json()
            assert result['period'] == 'daily' and result['timezone'] == 'Asia/Kolkata'
            assert result['my_rank'] == 1 and result['my_earned'] == 0
            start = datetime.fromisoformat(result['window_start'])
            assert start.hour == 18 and start.minute == 30
            assert client.get('/api/v1/coins/leaderboard', params={'course_id': COURSE}).json()['period'] == 'overall'
            assert client.get('/api/v1/coins/leaderboard', params={'course_id': COURSE, 'period': 'weekly'}).status_code == 422
            assert client.get('/api/v1/coins/leaderboard', params={'course_id': COURSE, 'period': 'daily', 'timezone': 'Invalid/Zone'}).status_code == 422
            assert client.get('/api/v1/coins/leaderboard', params={'course_id': 'other-course', 'period': 'daily'}).status_code == 403


def test_global_earnings_sum_all_courses_once_and_keep_challenges_course_scoped(db_factory, bank):
    import json
    actors, _ = bank
    now = datetime(2026, 11, 13, 10, tzinfo=timezone.utc)
    with db_factory() as db:
        actor = db.get(m.Learner, actors[0])
        other_course = m.CertificationPath(id='second-course', provider_id='challenge-provider', slug='second-course', name='Second course', level='beginner', description='', estimated_hours=1, is_published=True)
        db.add(other_course); db.flush()
        # Multiple enrollments must not duplicate anyone's earnings or ranking row.
        db.add_all([m.LearnerPath(learner_id=actors[0], path_id=other_course.id, status='completed'),
                    m.LearnerPath(learner_id=actors[1], path_id=other_course.id, status='in_progress')])
        record(db, actors[0], 100, now - timedelta(days=1))
        record(db, actors[0], 30, now)
        record(db, actors[0], 300, now, course_id=other_course.id)
        record(db, actors[0], 9999, now, kind='purchase', earned=False)
        record(db, actors[1], 200, now)
        record(db, actors[1], 500, now - timedelta(days=1), course_id=other_course.id)
        db.commit()
        overall = coins.leaderboard(db, actor, None, 1, 1, now=now)
        assert overall['scope'] == 'all_courses' and overall['course_id'] is None
        assert overall['my_earned'] == 430 and overall['my_rank'] == 1
        assert overall['metric'] == 'available_balance' and overall['my_score'] == 10529
        assert overall['items'][0]['earned'] == 700
        assert overall['items'][0]['recipient_token'] is None
        assert overall['items'][0]['match_label'] is None
        assert not any(str(key) in json.dumps(overall) for key in actors)
        daily = coins.leaderboard(db, actor, None, 25, 0, 'daily', 'Asia/Calcutta', now)
        assert daily['my_earned'] == 330 and daily['my_rank'] == 1
        assert len(daily['items']) == 3
        course = coins.leaderboard(db, actor, COURSE, 25, 0, now=now)
        assert course['my_earned'] == 130 and course['my_rank'] == 2
        assert course['scope'] == 'course'
        assert course['items'][0]['recipient_token']


def test_overall_ranks_current_bucket_including_welcome_and_purchases_not_lifetime_earnings(db_factory, bank):
    actors, _ = bank
    now = datetime(2026, 11, 13, 10, tzinfo=timezone.utc)
    with db_factory() as db:
        actor = db.get(m.Learner, actors[0])
        record(db, actors[0], 60, now)
        record(db, actors[1], 30, now)
        first = db.get(m.CoinWallet, actors[0])
        second = db.get(m.CoinWallet, actors[1])
        coins.entry(db, first, 'challenge', 'lost-coins', balance=-50, earned=0, course_id=COURSE)
        coins.entry(db, second, 'purchase', 'purchased-coins', balance=500, earned=0)
        db.commit()
        overall = coins.leaderboard(db, actor, None, 25, 0)
        assert overall['my_score'] == 110 and overall['my_rank'] == 2
        assert overall['my_earned'] == 60
        assert overall['items'][0]['display_name'] == 'Sam'
        assert overall['items'][0]['score'] == 630
        assert overall['items'][0]['level'] == 'Bronze'  # Purchases do not increase level.
        assert db.scalars(select(m.CoinReward)).all() == []
        daily = coins.leaderboard(db, actor, None, 25, 0, 'daily', 'UTC', now)
        assert daily['metric'] == 'earned' and daily['my_score'] == 60 and daily['my_rank'] == 1
        course = coins.leaderboard(db, actor, COURSE, 25, 0)
        assert course['metric'] == 'earned' and course['my_score'] == 60 and course['my_rank'] == 1
        # Reserving coins has the same available-coin effect as the header balance.
        coins.entry(db, first, 'reserve', 'reserved-coins', reserved=50)
        db.commit()
        held = coins.leaderboard(db, actor, None, 25, 0)
        assert held['my_score'] == coins.snapshot(db, actor.id)['available'] == 60
        assert held['my_rank'] == 3
        coins.entry(db, first, 'release', 'returned-coins', reserved=-50)
        db.commit()
        assert coins.leaderboard(db, actor, None, 25, 0)['my_score'] == 110


def test_overall_ties_use_bucket_coins_and_new_wallets_have_the_welcome_balance(db_factory, bank):
    actors, _ = bank
    with db_factory() as db:
        actor = db.get(m.Learner, actors[0])
        # No wallet row yet: the one-time opening balance is still 100, never zero.
        board = coins.leaderboard(db, actor, None, 1, 0)
        assert board['my_score'] == 100 and board['my_rank'] == 1
        assert board['my_earned'] == 0
        assert all(row['score'] == 100 and row['rank'] == 1 for row in board['items'])


def test_overall_returns_expired_reservations_before_ranking_like_the_header_wallet(db_factory, bank):
    from test_coins import draft
    actors, question_bank = bank
    with db_factory() as db:
        actor, _, challenge = draft(db, actors, question_bank)
        challenge.expires_at = datetime.now(timezone.utc) - timedelta(seconds=1)
        db.commit()
        assert db.get(m.CoinWallet, actor.id).reserved == 50
        result = coins.leaderboard(db, actor, None, 25, 0)
        assert challenge.status == 'expired'
        assert result['my_score'] == coins.snapshot(db, actor.id)['available'] == 100


def test_timezone_package_supports_browser_alias_without_system_database():
    import zoneinfo
    previous = zoneinfo.TZPATH
    try:
        zoneinfo.reset_tzpath(())
        zoneinfo.ZoneInfo.clear_cache()
        zone = zoneinfo.ZoneInfo('Asia/Calcutta')
        assert datetime(2026, 11, 13, tzinfo=zone).utcoffset() == timedelta(hours=5, minutes=30)
    finally:
        zoneinfo.reset_tzpath(previous)
        zoneinfo.ZoneInfo.clear_cache()


def test_global_api_requires_auth_but_does_not_require_course_selection(db_factory, bank):
    from fastapi.testclient import TestClient
    from app.main import create_app
    from app.database.session import get_db
    from app.services.auth import get_current_user
    actors, _ = bank
    with db_factory() as db:
        actor = db.get(m.Learner, actors[0])
        app = create_app()
        def session(): yield db
        app.dependency_overrides[get_db] = session
        with TestClient(app) as client:
            assert client.get('/api/v1/coins/leaderboard').status_code == 401
            app.dependency_overrides[get_current_user] = lambda: db.get(m.CloudpathUser, actor.user_id)
            overall = client.get('/api/v1/coins/leaderboard', params={'timezone': 'Invalid/Zone'})
            assert overall.status_code == 200  # All-time standings do not depend on a timezone.
            assert overall.headers['cache-control'] == 'no-store'
            assert overall.json()['scope'] == 'all_courses'
            daily = client.get('/api/v1/coins/leaderboard', params={'period': 'daily', 'timezone': 'Asia/Calcutta'})
            assert daily.status_code == 200
            assert daily.json()['timezone'] == 'Asia/Calcutta'
            assert daily.json()['my_rank'] == 1
            assert client.get('/api/v1/coins/leaderboard', params={'period': 'daily', 'timezone': 'Invalid/Zone'}).status_code == 422
