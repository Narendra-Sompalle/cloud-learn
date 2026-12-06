import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from pydantic import ValidationError
from sqlalchemy import select
from app import models as m
from app.api.routes import learner_follows as routes
from app.api.middleware import protect_cookie_writes
from app.core.config import settings
from app.database.session import get_db
from app.services import learner_follows as service, coins
from test_quiz_challenges import bank
from test_challenge_notifications import session_for


@pytest.mark.parametrize('name', ['', '   ', 'x' * 81, 'person@example.test', 'Bad\x00Name'])
def test_invalid_display_names_are_rejected(name):
    with pytest.raises(ValidationError): routes.DisplayNameUpdate(display_name=name)


def test_display_name_supports_unicode_and_normalizes_spaces():
    assert routes.DisplayNameUpdate(display_name='  నరేంద్ర   సోంపల్లె  ').display_name == 'నరేంద్ర సోంపల్లె'
    assert routes.DisplayNameUpdate(display_name="Anne-Marie O’Brien").display_name == "Anne-Marie O’Brien"


@pytest.mark.parametrize('extra', [{'coins': 9999}, {'followers_count': 100}, {'user_id': 'other'}, {'is_admin': True}])
def test_name_update_cannot_edit_server_controlled_fields(extra):
    with pytest.raises(ValidationError): routes.DisplayNameUpdate(display_name='Updated Name', **extra)


def test_name_change_persists_without_changing_keys_coins_or_relationships(db_factory, bank):
    actors, _ = bank
    with db_factory() as db:
        first, second = [db.get(m.Learner, key) for key in actors[:2]]
        key, account_id = first.profile_key, first.user_id
        db.add(m.CoinWallet(learner_id=first.id, balance=180, reserved=50, earned=30)); db.commit()
        service.request_follow(db, second, key); service.respond(db, first, second.profile_key, True)
        result = service.update_display_name(db, first, 'Updated Learner')
        assert result['display_name'] == 'Updated Learner'
        assert result['profile_key'] == key and result['coins'] == 130 and result['followers_count'] == 1
        assert first.user_id == account_id
        assert service.connections(db, second, 'following')['items'][0]['display_name'] == 'Updated Learner'
        assert any(row['display_name'] == 'Updated Learner' for row in coins.leaderboard(db, second, None, 25, 0)['items'])
    with db_factory() as db:
        first = db.get(m.Learner, actors[0])
        assert first.display_name == 'Updated Learner' and first.profile_key == key


def test_name_update_http_auth_ownership_origin_and_write_gate(db_factory, bank, monkeypatch):
    from app.api.routes import auth as auth_routes
    actors, _ = bank
    app = FastAPI(); app.include_router(routes.router); app.include_router(auth_routes.router); app.middleware('http')(protect_cookie_writes)
    def session():
        with db_factory() as db: yield db
    app.dependency_overrides[get_db] = session
    monkeypatch.setattr(settings, 'public_writes_enabled', True)
    with db_factory() as db:
        actor, token, _ = session_for(db, actors[0])
        other = db.get(m.Learner, actors[1]); other_key, other_name = other.profile_key, other.display_name
    with TestClient(app) as client:
        endpoint = '/api/v1/learner-profiles/me'
        assert client.patch(endpoint, json={'display_name':'Updated Name'}).status_code == 401
        client.cookies.set('cloudpath_session', token)
        assert client.patch(endpoint, json={'display_name':'Updated Name'}, headers={'Origin':'https://untrusted.example'}).status_code == 403
        client.headers['Origin'] = 'http://localhost:5173'
        assert client.patch(f'/api/v1/learner-profiles/{other_key}', json={'display_name':'Stolen Name'}).status_code == 405
        assert client.patch(endpoint, json={'display_name':'Updated Name','coins':9999}).status_code == 422
        updated = client.patch(endpoint, json={'display_name':'  Updated   Name '})
        assert updated.status_code == 200 and updated.headers['cache-control'] == 'no-store'
        assert updated.json()['display_name'] == 'Updated Name'
        assert client.get(endpoint).json()['display_name'] == 'Updated Name'
        assert client.get('/api/v1/auth/me').json()['display_name'] == 'Updated Name'
        monkeypatch.setattr(settings, 'public_writes_enabled', False)
        assert client.patch(endpoint, json={'display_name':'Another Name'}).status_code == 503
    with db_factory() as db:
        assert db.get(m.Learner, actors[1]).display_name == other_name
        assert db.get(m.Learner, actors[0]).display_name == 'Updated Name'
