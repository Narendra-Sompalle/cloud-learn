import base64
from datetime import datetime,timezone
from uuid import UUID
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from app import models as m
from app.api.routes import auth,coins,learner_follows,learner_appearance
from app.api.middleware import protect_cookie_writes
from app.core.config import settings
from app.database.session import get_db
from test_learner_appearance import png,appearance

@pytest.fixture
def client(db_factory,monkeypatch):
    app=FastAPI()
    for module in (auth,coins,learner_follows,learner_appearance):app.include_router(module.router)
    app.middleware('http')(protect_cookie_writes)
    def database():
        with db_factory() as db:yield db
    app.dependency_overrides[get_db]=database
    monkeypatch.setattr(settings,'public_writes_enabled',True)
    with TestClient(app,base_url='http://localhost',headers={'Origin':'http://localhost:5173'}) as client:yield client

def signup(client,name):
    response=client.post('/api/v1/auth/signup',json={'email':name+'@example.test','display_name':name,'password':'Example-password-123!'})
    assert response.status_code==201
    return response.json()['user']['learner_id'],client.get('/api/v1/learner-profiles/me').json()['profile_key']

def test_all_rankings_supply_image_references_without_exposing_private_artwork(client,db_factory):
    first,key=signup(client,'First');saved=appearance()
    assert client.put(f'/api/v1/learners/{first}/appearance',json=saved).status_code==200
    second,_=signup(client,'Second')
    with db_factory() as db:
        db.add(m.Provider(id='avatar-provider',slug='avatar-provider',name='Provider'));db.flush()
        db.add(m.CertificationPath(id='avatar-path',provider_id='avatar-provider',slug='avatar-path',name='Path',level='beginner',description='',estimated_hours=1,is_published=True));db.flush()
        for person in (first,second):db.add(m.LearnerPath(learner_id=UUID(person),path_id='avatar-path'))
        db.commit()
    for query in ('','?period=daily&timezone=Asia/Calcutta','?course_id=avatar-path'):
        board=client.get('/api/v1/coins/leaderboard'+query);assert board.status_code==200,board.text
        rows=board.json()['items'];row=next(r for r in rows if r['display_name']=='First')
        assert row['avatar_url'].startswith(f'/api/v1/learner-profiles/{key}/avatar?v=')
        assert next(r for r in rows if r['display_name']=='Second')['avatar_url'] is None
        assert saved['portrait_image'] not in board.text and 'traits' not in board.text and first not in board.text
        image=client.get(row['avatar_url'])
        assert image.status_code==200 and image.content==base64.b64decode(saved['portrait_image'].split(',')[1])
        assert image.headers['content-type']=='image/png' and image.headers['x-content-type-options']=='nosniff'
        assert 'private' in image.headers['cache-control'] and 'no-store' in image.headers['cache-control']

def test_selected_artwork_and_version_change_on_save(client,db_factory):
    owner,key=signup(client,'Owner');original=appearance()
    client.put(f'/api/v1/learners/{owner}/appearance',json=original)
    with db_factory() as db:
        db.get(m.LearnerAppearance,UUID(owner)).updated_at=datetime(2020,1,1,tzinfo=timezone.utc);db.commit()
    old=client.get('/api/v1/coins/leaderboard').json()['items'][0]['avatar_url']
    chosen=png(color=b'\x00\x70\xff\xff')
    changed={**original,'use_ai':True,'ai_sprite':{'image':chosen,'crop':{'x':0,'y':0,'w':2,'h':2}}}
    assert client.put(f'/api/v1/learners/{owner}/appearance',json=changed).status_code==200
    new=client.get('/api/v1/coins/leaderboard').json()['items'][0]['avatar_url'];assert old!=new
    assert client.get(new).content==base64.b64decode(chosen.split(',')[1])
    client.put(f'/api/v1/learners/{owner}/appearance',json={**original,'portrait_image':None})
    assert client.get('/api/v1/coins/leaderboard').json()['items'][0]['avatar_url'] is None
    assert client.get(f'/api/v1/learner-profiles/{key}/avatar').status_code==404

@pytest.mark.parametrize('reverse',[False,True])
def test_avatar_respects_login_and_blocks_in_both_directions(client,db_factory,reverse):
    owner,key=signup(client,'Owner');client.put(f'/api/v1/learners/{owner}/appearance',json=appearance())
    viewer,_=signup(client,'Viewer')
    with db_factory() as db:
        a,b=(viewer,owner) if reverse else (owner,viewer)
        db.add(m.QuizChallengeBlock(blocker_id=UUID(a),blocked_id=UUID(b)));db.commit()
    image=client.get(f'/api/v1/learner-profiles/{key}/avatar')
    assert image.status_code==404 and 'no-store' in image.headers['cache-control']
    assert next(r for r in client.get('/api/v1/coins/leaderboard').json()['items'] if r['display_name']=='Owner')['avatar_url'] is None
    client.post('/api/v1/auth/logout')
    assert client.get(f'/api/v1/learner-profiles/{key}/avatar').status_code==401

def test_corrupt_artwork_and_unknown_profiles_return_no_image(client,db_factory):
    owner,key=signup(client,'Owner')
    with db_factory() as db:
        db.add(m.LearnerAppearance(learner_id=UUID(owner),appearance={**appearance(),'portrait_image':'data:image/png;base64,broken'}));db.commit()
    assert client.get(f'/api/v1/learner-profiles/{key}/avatar').status_code==404
    assert client.get('/api/v1/learner-profiles/'+'f'*32+'/avatar').status_code==404
