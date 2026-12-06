import base64
import struct
import zlib

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from pydantic import ValidationError
from sqlalchemy import select

from app import models as m
from app.api.middleware import protect_cookie_writes
from app.api.routes import auth, learner_appearance as routes
from app.core.config import settings
from app.database.session import get_db
from app.schemas.appearance import ExplorerAppearance
from test_cartoon_avatar import TRAITS


def png(width=2, height=2, color=b'\x58\xcc\x02\xff'):
    def chunk(kind, body):
        return struct.pack('>I', len(body)) + kind + body + struct.pack('>I', zlib.crc32(kind + body))
    header = chunk(b'IHDR', struct.pack('>IIBBBBB', width, height, 8, 6, 0, 0, 0))
    pixels = zlib.compress((b'\x00' + color * min(width, 2)) * min(height, 2))
    return 'data:image/png;base64,' + base64.b64encode(
        b'\x89PNG\r\n\x1a\n' + header + chunk(b'IDAT', pixels) + chunk(b'IEND', b'')
    ).decode()


def appearance():
    return dict(mode='motorcycle', traits=TRAITS, portrait_image=png(), ai_sprite=None, use_ai=False)


@pytest.fixture
def client(db_factory, monkeypatch):
    app = FastAPI()
    app.include_router(auth.router)
    app.include_router(routes.router)
    app.middleware('http')(protect_cookie_writes)
    def database():
        with db_factory() as db:
            yield db
    app.dependency_overrides[get_db] = database
    monkeypatch.setattr(settings, 'public_writes_enabled', True)
    with TestClient(app, base_url='http://localhost', headers={'Origin': 'http://localhost:5173'}) as http:
        yield http


def signup(client, name):
    response = client.post('/api/v1/auth/signup', json={
        'email': f'{name}@example.com', 'display_name': name, 'password': 'Example-password-123!',
    })
    assert response.status_code == 201
    return '/api/v1/learners/' + response.json()['user']['learner_id'] + '/appearance'


def login(client, name):
    assert client.post('/api/v1/auth/login', json={
        'email': f'{name}@example.com', 'password': 'Example-password-123!',
    }).status_code == 200


def test_selected_image_survives_real_logout_login_and_new_session(client, db_factory):
    endpoint = signup(client, 'First')
    assert client.get(endpoint).json() is None
    saved = appearance()
    response = client.put(endpoint, json=saved)
    assert response.status_code == 200 and response.json() == saved
    assert response.headers['cache-control'] == 'no-store'
    assert client.post('/api/v1/auth/logout').status_code == 200
    assert client.get(endpoint).status_code == 401
    login(client, 'First')
    restored = client.get(endpoint)
    assert restored.status_code == 200 and restored.json() == saved
    assert restored.headers['cache-control'] == 'no-store'
    with db_factory() as db:
        assert db.scalar(select(m.LearnerAppearance)).appearance == saved
        assert db.scalar(select(m.AIUsageEvent)) is None


def test_accounts_cannot_read_or_replace_another_learners_artwork(client):
    first = signup(client, 'First')
    saved = appearance()
    assert client.put(first, json=saved).status_code == 200
    client.post('/api/v1/auth/logout')
    second = signup(client, 'Second')
    assert client.get(second).json() is None
    assert client.get(first).status_code == 404
    assert client.put(first, json=saved).status_code == 404
    assert client.put(second, json={**saved, 'learner_id': first.split('/')[-2]}).status_code == 422
    other = {**saved, 'portrait_image': png(color=b'\xff\x00\x00\xff')}
    assert client.put(second, json=other).status_code == 200
    client.post('/api/v1/auth/logout')
    login(client, 'First')
    assert client.get(first).json() == saved


@pytest.mark.parametrize('has_glasses', [True, False])
def test_photo_scanner_hint_does_not_block_saving_or_override_selected_glasses(client, has_glasses):
    endpoint = signup(client, 'Photo')
    saved = appearance()
    # Matches the photo scanner, including hints left in already-open tabs.
    scanned = {**saved, 'traits': {**TRAITS, 'hasGlasses': has_glasses}}
    response = client.put(endpoint, json=scanned)
    assert response.status_code == 200
    assert response.json() == saved
    assert scanned['traits']['hasGlasses'] == has_glasses
    client.post('/api/v1/auth/logout')
    login(client, 'Photo')
    assert client.get(endpoint).json() == saved


def test_unrelated_appearance_fields_remain_rejected(client):
    endpoint = signup(client, 'Photo')
    saved = appearance()
    response = client.put(endpoint, json={**saved, 'traits': {**TRAITS, 'is_admin': True}})
    assert response.status_code == 422
    assert client.get(endpoint).json() is None


def test_ai_artwork_selection_and_reset_replace_saved_appearance(client):
    endpoint = signup(client, 'First')
    sprite = {'image': png(), 'crop': {'x': 0, 'y': 0, 'w': 2, 'h': 2}}
    saved = {**appearance(), 'ai_sprite': sprite, 'use_ai': True}
    assert client.put(endpoint, json=saved).json() == saved
    client.post('/api/v1/auth/logout')
    login(client, 'First')
    assert client.get(endpoint).json() == saved
    reset = {**appearance(), 'mode': 'runner', 'portrait_image': None}
    assert client.put(endpoint, json=reset).json() == reset
    assert client.get(endpoint).json() == reset


def test_failed_save_keeps_existing_image_and_rejects_cross_origin(client, monkeypatch):
    endpoint = signup(client, 'First')
    saved = appearance()
    assert client.put(endpoint, json=saved).status_code == 200
    updated = {**saved, 'portrait_image': None}
    assert client.put(endpoint, json=updated, headers={'Origin': 'https://untrusted.example'}).status_code == 403
    monkeypatch.setattr(settings, 'public_writes_enabled', False)
    assert client.put(endpoint, json=updated).status_code == 503
    assert client.get(endpoint).json() == saved


@pytest.mark.parametrize('image', [
    'https://example.com/photo.png', 'data:image/svg+xml;base64,PHN2Zy8+',
    'data:image/png;base64,invalid!', 'data:image/png;base64,YWJj',
    png(1025, 1), png(0, 2), 'data:image/png;base64,' + 'A' * 2_800_001,
])
def test_saved_artwork_rejects_external_urls_active_content_and_large_images(image):
    with pytest.raises(ValidationError):
        ExplorerAppearance(**{**appearance(), 'portrait_image': image})


def test_selection_and_sprite_crop_are_validated():
    with pytest.raises(ValidationError):
        ExplorerAppearance(**{**appearance(), 'use_ai': True})
    with pytest.raises(ValidationError):
        ExplorerAppearance(**{**appearance(), 'ai_sprite': {
            'image': png(), 'crop': {'x': 3, 'y': 0, 'w': 2, 'h': 2},
        }})
