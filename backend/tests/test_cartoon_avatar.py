import asyncio
import base64
import uuid

import httpx
import pytest
from fastapi import HTTPException
from sqlalchemy import select

from app import models as m
from app.api.routes import cartoon_avatar as avatar
from app.core.config import settings
from app.services.ai_usage import current_period, usage_snapshot
from conftest import grant_test_premium

PNG = base64.b64encode(b'\x89PNG\r\n\x1a\nfixture-pixels').decode()
TRAITS = dict(skinHex='#E8B084', skinName='Warm Sand', hairHex='#261A14', hairColorLabel='Dark Hair', hairStyle='short', glassesStyle='none', beardStyle='none', headwearColorId='orange')


def seed(db):
    user = m.CloudpathUser(email=f'{uuid.uuid4()}@example.test', password_hash='unused')
    db.add(user)
    db.flush()
    learner = m.Learner(user_id=user.id, display_name='Cartoon explorer')
    db.add(learner)
    db.flush()
    grant_test_premium(db, learner)
    return user, learner


def provider(monkeypatch, *, fail=False, body=None, status=200, failure=None):
    calls = []
    class Client:
        def __init__(self, **kwargs):
            pass
        async def __aenter__(self):
            return self
        async def __aexit__(self, *args):
            pass
        async def post(self, url, **kwargs):
            calls.append((url, kwargs))
            if failure is not None:
                raise failure
            if fail:
                raise httpx.ReadTimeout('provider timed out')
            return httpx.Response(status, request=httpx.Request('POST', url), json=body if body is not None else {
                'candidates': [{'content': {'parts': [{'inlineData': {'mimeType': 'image/png', 'data': PNG}}]}}],
                'usageMetadata': {'promptTokenCount': 430, 'candidatesTokenCount': 1290},
            })
    monkeypatch.setattr(avatar.httpx, 'AsyncClient', Client)
    monkeypatch.setattr(settings, 'google_api_key', 'server-only-test-key')
    monkeypatch.setattr(settings, 'ai_generation_enabled', True)
    monkeypatch.setattr(settings, 'public_writes_enabled', True)
    return calls


def test_cartoon_generation_uses_server_credentials_and_settles_owner_tokens(db_factory, monkeypatch):
    calls = provider(monkeypatch)
    with db_factory() as db:
        user, learner = seed(db)
        _, other = seed(db)
        payload = avatar.CartoonRequest(mode='runner', traits=TRAITS, reference_image=f'data:image/png;base64,{PNG}')
        result = asyncio.run(avatar.cartoon_sprite(payload, db, user))
        assert result == {'image': f'data:image/png;base64,{PNG}'}
        assert 'key=' not in calls[0][0]
        assert calls[0][1]['headers']['x-goog-api-key'] == 'server-only-test-key'
        assert calls[0][1]['json']['contents'][0]['parts'][0]['inlineData']['data'] == PNG
        assert calls[0][1]['json']['generationConfig']['responseModalities'] == ['IMAGE']
        event = db.scalar(select(m.AIUsageEvent).where(m.AIUsageEvent.learner_id == learner.id))
        assert event.feature == 'cartoon_sprite' and event.status == 'succeeded'
        assert event.total_tokens == 1720
        assert current_period(db, learner.id).included_tokens_used == 0
        assert usage_snapshot(db, learner.id)["avatar_generations_remaining"] == 1
        assert current_period(db, other.id).included_tokens_used == 0


def test_failed_generation_refunds_reserved_tokens(db_factory, monkeypatch):
    provider(monkeypatch, fail=True)
    with db_factory() as db:
        user, learner = seed(db)
        with pytest.raises(HTTPException) as error:
            asyncio.run(avatar.cartoon_sprite(avatar.CartoonRequest(traits=TRAITS), db, user))
        assert error.value.status_code == 504
        assert error.value.detail['code'] == 'AVATAR_PROVIDER_TIMEOUT'
        assert current_period(db, learner.id).included_tokens_used == 0
        event = db.scalar(select(m.AIUsageEvent))
        assert event.status == 'failed' and event.total_tokens == 0


def test_cartoon_generation_checks_allowance_before_contacting_provider(db_factory, monkeypatch):
    calls = provider(monkeypatch)
    monkeypatch.setattr(settings, "premium_daily_avatars", 0)
    with db_factory() as db:
        user, _ = seed(db)
        with pytest.raises(HTTPException) as error:
            asyncio.run(avatar.cartoon_sprite(avatar.CartoonRequest(traits=TRAITS), db, user))
        assert error.value.status_code == 403
        assert calls == []


@pytest.mark.parametrize('value', ['https://example.test/selfie.png', 'data:image/svg+xml;base64,PHN2Zy8+', 'data:image/png;base64,invalid!', 'data:image/png;base64,YWJj'])
def test_cartoon_reference_rejects_urls_active_content_and_invalid_bytes(value):
    with pytest.raises(HTTPException) as error:
        avatar.reference_part(value)
    assert error.value.status_code == 422


def test_cartoon_generation_respects_ai_disabled_setting(db_factory, monkeypatch):
    calls = provider(monkeypatch)
    monkeypatch.setattr(settings, 'ai_generation_enabled', False)
    with db_factory() as db:
        user, _ = seed(db)
        with pytest.raises(HTTPException) as error:
            asyncio.run(avatar.cartoon_sprite(avatar.CartoonRequest(traits=TRAITS), db, user))
        assert error.value.status_code == 503
        assert calls == []


def test_photo_scanner_hint_is_not_forwarded_to_gemini(db_factory, monkeypatch):
    calls = provider(monkeypatch)
    with db_factory() as db:
        user, _ = seed(db)
        payload = avatar.CartoonRequest(traits={**TRAITS, 'hasGlasses': True})
        asyncio.run(avatar.cartoon_sprite(payload, db, user))
        assert payload.traits.model_dump() == TRAITS
        assert 'hasGlasses' not in calls[0][1]['json']['contents'][0]['parts'][-1]['text']


def test_cartoon_endpoint_requires_an_authenticated_user(db_factory):
    from fastapi import FastAPI
    from fastapi.testclient import TestClient
    app = FastAPI()
    app.include_router(avatar.router)
    def database():
        with db_factory() as db:
            yield db
    app.dependency_overrides[avatar.get_db] = database
    with TestClient(app) as client:
        response = client.post('/api/v1/ai/cartoon-sprite', json={'traits': TRAITS})
    assert response.status_code == 401


@pytest.mark.parametrize('has_reference,status', [(True,422),(False,502)])
def test_actual_image_other_response_is_explained_and_refunded(db_factory, monkeypatch, has_reference, status):
    calls = provider(monkeypatch, body={'candidates':[{'finishReason':'IMAGE_OTHER','content':{'parts':[]}}], 'usageMetadata':{'promptTokenCount':424}})
    warnings=[]
    from types import SimpleNamespace
    monkeypatch.setattr(avatar, 'log', SimpleNamespace(warning=lambda *a,**kw:warnings.append(kw)))
    with db_factory() as db:
        user, learner = seed(db)
        payload=avatar.CartoonRequest(traits=TRAITS, reference_image=f'data:image/png;base64,{PNG}' if has_reference else None)
        with pytest.raises(HTTPException) as error:
            asyncio.run(avatar.cartoon_sprite(payload,db,user))
        assert error.value.status_code == status
        assert error.value.detail['code'] == 'AVATAR_NO_IMAGE'
        assert 'Your AI tokens were returned' in error.value.detail['message']
        if has_reference: assert 'Generate from appearance' in error.value.detail['message']
        assert current_period(db,learner.id).included_tokens_used == 0
        assert db.scalar(select(m.AIUsageEvent)).status == 'failed'
    assert len(calls)==1  # No silent photo removal or cross-model retry.
    assert warnings[0]['provider_finish_reasons']==['IMAGE_OTHER']
    assert PNG not in str(warnings) and 'server-only-test-key' not in str(warnings)


@pytest.mark.parametrize('body', [
    {'promptFeedback':{'blockReason':'OTHER'}},
    {'candidates':[{'finishReason':'IMAGE_SAFETY','content':{'parts':[{'inlineData':{'mimeType':'image/png','data':PNG}}]}}]},
])
def test_provider_decline_is_not_retried_or_treated_as_success(db_factory,monkeypatch,body):
    calls=provider(monkeypatch,body=body)
    with db_factory() as db:
        user,learner=seed(db)
        with pytest.raises(HTTPException) as error:
            asyncio.run(avatar.cartoon_sprite(avatar.CartoonRequest(traits=TRAITS,reference_image=f'data:image/png;base64,{PNG}'),db,user))
        assert error.value.status_code==422 and error.value.detail['code']=='AVATAR_GENERATION_DECLINED'
        assert current_period(db,learner.id).included_tokens_used==0
    assert len(calls)==1


@pytest.mark.parametrize('body', [[], {'candidates':None}, {'candidates':[{'content':{'parts':[{'inlineData':{'mimeType':'image/png','data':'not-base64!'}}]}}]}])
def test_invalid_provider_responses_refund_the_reservation(db_factory,monkeypatch,body):
    provider(monkeypatch,body=body)
    with db_factory() as db:
        user,learner=seed(db)
        with pytest.raises(HTTPException) as error:
            asyncio.run(avatar.cartoon_sprite(avatar.CartoonRequest(traits=TRAITS),db,user))
        assert error.value.status_code==502
        assert current_period(db,learner.id).included_tokens_used==0


def test_explicit_generation_without_a_photo_uses_settings_and_ignores_thought_images(db_factory,monkeypatch):
    calls=provider(monkeypatch,body={'candidates':[{'finishReason':'STOP','content':{'parts':[
        {'thought':True,'inlineData':{'mimeType':'image/png','data':'ignored'}},
        {'inlineData':{'mimeType':'image/png','data':PNG}},
    ]}}]})
    with db_factory() as db:
        user,_=seed(db)
        result=asyncio.run(avatar.cartoon_sprite(avatar.CartoonRequest(traits=TRAITS,reference_image=None),db,user))
        assert result['image']==f'data:image/png;base64,{PNG}'
    parts=calls[0][1]['json']['contents'][0]['parts']
    assert len(parts)==1 and 'text' in parts[0]
    assert TRAITS['hairHex'] in parts[0]['text']


def test_cancelled_provider_request_releases_tokens_and_propagates_cancellation(db_factory,monkeypatch):
    provider(monkeypatch,failure=asyncio.CancelledError())
    with db_factory() as db:
        user,learner=seed(db)
        with pytest.raises(asyncio.CancelledError):
            asyncio.run(avatar.cartoon_sprite(avatar.CartoonRequest(traits=TRAITS),db,user))
        assert current_period(db,learner.id).included_tokens_used==0
        assert db.scalar(select(m.AIUsageEvent)).status=='failed'
