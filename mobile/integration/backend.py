"""Run the unchanged backend routes with an isolated in-memory test database.

No normal backend environment file, database, accounts or storage are used.
The database/schema compatibility fixture comes from the existing backend tests.
"""
import atexit
import importlib.util
import os
from pathlib import Path
import sys
import tempfile

BACKEND = Path(__file__).resolve().parents[2] / 'backend'
sys.path[:0] = [str(BACKEND), str(BACKEND / 'tests')]
os.environ['DATABASE_URL'] = 'postgresql+psycopg://unused:unused@127.0.0.1:1/isolated_integration_only'
os.environ['STORAGE_LOCAL_DIR'] = tempfile.mkdtemp(prefix='mobile-api-integration-')
os.environ['STORAGE_PROVIDER'] = 'local'
STUB_AI = '--stub-ai' in sys.argv
COMMUNITY_TEST = '--community-fixture' in sys.argv
PRACTICE_UI_TEST = '--practice-ui-fixture' in sys.argv
CHALLENGE_TEST = '--challenge-fixture' in sys.argv
ROSTER_TEST = '--roster-fixture' in sys.argv
LEADERBOARD_TEST = '--leaderboard-fixture' in sys.argv
STREAK_TEST = '--streak-fixture' in sys.argv
LESSON_TEST = '--lesson-fixture' in sys.argv
if LEADERBOARD_TEST and not CHALLENGE_TEST:
    raise SystemExit('Use --challenge-fixture with --leaderboard-fixture for the two shared courses.')
# No provider request or normal account data is used by this fixture.
os.environ['AI_GENERATION_ENABLED'] = 'true' if STUB_AI else 'false'
os.environ['GOOGLE_API_KEY'] = 'integration-provider-stub' if STUB_AI else ''
if STUB_AI:
    from types import SimpleNamespace
    from google import genai

    class StubModels:
        async def count_tokens(self, **kwargs):
            return SimpleNamespace(total_tokens=20)

        async def generate_content_stream(self, **kwargs):
            async def chunks():
                for text in ['Integration tutor answer: ', 'A cloud service shares computing resources.']:
                    yield SimpleNamespace(text=text, usage_metadata=SimpleNamespace(prompt_token_count=20, candidates_token_count=16), candidates=[])
            return chunks()

    class StubClient:
        def __init__(self, **kwargs):
            self.aio = SimpleNamespace(models=StubModels(), aclose=self.close)

        async def close(self):
            pass

    genai.Client = StubClient

spec = importlib.util.spec_from_file_location('mobile_test_db', BACKEND / 'tests' / 'conftest.py')
helpers = importlib.util.module_from_spec(spec)
spec.loader.exec_module(helpers)
generator = helpers.db_factory.__wrapped__()
factory = next(generator)
atexit.register(generator.close)

from sqlalchemy import inspect
from app import models as m
from app.database.base import Base
from app.database.session import get_db
from app.main import create_app
from app.schemas.auth import RegisterRequest, TERMS_VERSION
from app.api.routes.auth import register
from fastapi import Response
from starlette.requests import Request
from test_practice_test_api import seed_practice_bank

engine = factory.kw['bind']
existing = set(inspect(engine).get_table_names())
missing = [table for table in Base.metadata.sorted_tables if table.name not in existing]
Base.metadata.create_all(engine, tables=missing)
seed_practice_bank(factory)
if LESSON_TEST:
    with factory() as db:
        topic = db.get(m.Topic, 'practice-topic-0')
        topic.content_html = '''<!doctype html><html><head><title>Lesson fixture</title><style>body{width:980px}</style></head><body><article style="width:980px"><h1>Practice topic 0</h1><p>Cloud computing gives you computing resources when you need them.</p><h2>Learn the cloud foundations</h2>''' + '<p>A cloud provider runs shared infrastructure. You choose the resources, protect your data and pay for the services you use. Start with a small workload and review reliability, security and cost.</p>' * 5 + '''<h2>Compare your options</h2><table><thead><tr><th>Service</th><th>Your responsibility</th><th>Example</th></tr></thead><tbody><tr><td>Virtual machine</td><td>Manage your guest operating system</td><td>A development server</td></tr><tr><td>Managed database</td><td>Protect your application data</td><td>Customer records</td></tr></tbody></table><h2>Try a small example</h2><pre><code>const service = { resources: "on demand", billing: "pay as you go" };</code></pre><p>One continuous article reaches this final reading section without a Next button.</p><a href="https://aws.amazon.com/what-is-cloud-computing/">Read the official cloud overview</a></article></body></html>'''
        db.commit()
with factory() as db:
    # The real catalog requires a linked credential before exposing a course.
    category = m.CredentialCategory(provider_id='aws', area='Integration', level='beginner', position=0)
    db.add(category); db.flush()
    credential = m.Credential(category_id=category.id, code='SYNTH-TEST-001', name='Integration credential', position=0, status='current')
    db.add(credential); db.flush()
    db.add(m.PathCredential(path_id='aws-learning', credential_id=credential.id, position=0, is_primary=True))
    third_topic = m.Topic(id='practice-topic-2', slug='practice-topic-2', title='Cloud architecture, data protection, and deployment models', duration_minutes=12, summary='Learn how the pieces fit together.', example='A resilient service', simple_explanation='Small building blocks.', simple_example='A cloud application')
    db.add(third_topic); db.flush()
    db.add(m.PathTopic(path_id='aws-learning', topic_id=third_topic.id, position=2))
    for index, (role, title) in enumerate([('Cloud beginner', 'A path into cloud computing'), ('Cloud architect', 'Build your architecture skills')]):
        journey = m.CertificationJourney(id=f'integration-roadmap-{index}', provider_id='aws', area='Cloud foundations', role=role, title=title, summary='Build confidence with essential cloud skills.')
        db.add(journey); db.flush()
        db.add(m.CertificationJourneyStep(journey_id=journey.id, position=0, name='Integration credential', exam='SYNTH-TEST-001', note='Build a strong foundation.', url='https://aws.amazon.com/certification/', is_optional=True))
        db.add(m.CertificationJourneyStep(journey_id=journey.id, position=1, name='Grow your practical knowledge', exam='Integration milestone', note='Continue with hands-on practice.', url='https://aws.amazon.com/certification/', is_required=True))
    quiz = m.Quiz(topic_id='practice-topic-0', title='Integration topic quiz', status='published')
    db.add(quiz); db.flush()
    question = m.Question(quiz_id=quiz.id, topic_id='practice-topic-0', kind='single_choice', prompt='Select the integration answer', explanation='Integration example', concept='Practice topic 0', status='published', position=0)
    db.add(question); db.flush()
    db.add_all([m.QuestionOption(question_id=question.id, option_text='Correct integration answer', position=0, is_correct=True), m.QuestionOption(question_id=question.id, option_text='Other answer', position=1, is_correct=False)])
    for topic_id in ['practice-topic-1', 'practice-topic-2']:
        extra_quiz = m.Quiz(topic_id=topic_id, title='Integration checkpoint quiz', status='published')
        db.add(extra_quiz); db.flush()
        extra_question = m.Question(quiz_id=extra_quiz.id, topic_id=topic_id, kind='single_choice', prompt='Choose the correct integration answer', explanation='Integration fixture', concept=topic_id, status='published', position=0)
        db.add(extra_question); db.flush()
        db.add(m.QuestionOption(question_id=extra_question.id, option_text='Correct integration answer', position=0, is_correct=True))
    db.commit()
for suffix in ['a', 'b']:
    with factory() as db:
        request = Request({'type': 'http', 'method': 'POST', 'scheme': 'http', 'path': '/api/v1/auth/signup', 'headers': [(b'host', b'127.0.0.1:8019')], 'query_string': b''})
        register(RegisterRequest(email=f'mobile-integration-{suffix}@example.invalid', password='Integration-only-passphrase-2026', display_name=f'Integration Learner {suffix.upper()}', accepted_terms=True, terms_version=TERMS_VERSION), request, Response(), db)

# Start learner A just before an actual backend level boundary. A passing quiz
# must trigger the normal reward assignment; the app never manufactures a card.
from sqlalchemy import select
from app.services import coins, level_rewards
with factory() as db:
    user = db.scalar(select(m.CloudpathUser).where(m.CloudpathUser.email == 'mobile-integration-a@example.invalid'))
    learner = db.scalar(select(m.Learner).where(m.Learner.user_id == user.id))
    wallet = coins.ensure_wallet(db, learner.id)
    wallet.balance += 3490; wallet.earned = 3490; wallet.claimable_xp += 3490
    db.add(m.LevelRewardCursor(learner_id=learner.id, processed_level=7))
    code = 'MOBILE-INTEGRATION-TEST-ONLY'
    db.add(m.RewardVoucher(merchant_name='Mobile integration TEST ONLY', code=code, code_fingerprint=level_rewards.code_fingerprint(code), expiry_days=10, status='available'))
    db.commit()

if STREAK_TEST:
    from datetime import datetime, timedelta, timezone
    with factory() as db:
        account = db.scalar(select(m.CloudpathUser).where(m.CloudpathUser.email == 'mobile-integration-a@example.invalid'))
        player = db.scalar(select(m.Learner).where(m.Learner.user_id == account.id))
        for days_ago in [0, 1]:
            db.add(m.LearningActivity(learner_id=player.id, path_id='aws-learning', topic_id='practice-topic-0', event_type='topic_view', label='Disposable streak activity', occurred_at=datetime.now(timezone.utc)-timedelta(days=days_ago)))
        db.commit()

if CHALLENGE_TEST:
    with factory() as db:
        db.add(m.CertificationPath(id='shared-data', provider_id='aws', slug='shared-data', name='Data Fundamentals', level='beginner', description='Second shared test course', estimated_hours=1, is_published=True))
        db.add(m.Topic(id='shared-data-topic', slug='shared-data-topic', title='Data basics', duration_minutes=10, summary='Test data fundamentals', example='Example', simple_explanation='Data', simple_example='Example'))
        db.flush()
        db.add(m.PathTopic(path_id='shared-data', topic_id='shared-data-topic', position=0))
        exam = m.CertificationExam(provider_id='aws', name='Data Fundamentals', exam_code='SHARED-DATA-TEST', level='Demo', availability='available')
        db.add(exam); db.flush()
        bank = m.ExamQuestionSet(exam_id=exam.id, version=1, status='published', source='synthetic')
        db.add(bank); db.flush()
        for index in range(5):
            question = m.ExamQuestion(question_set_id=bank.id, topic_id='shared-data-topic', position=index, prompt=f'Data course question {index + 1}', explanation='Synthetic test explanation.', concept='Data basics', difficulty='easy', status='published')
            db.add(question); db.flush()
            db.add_all([m.ExamQuestionOption(question_id=question.id, option_text='Correct option', position=0, is_correct=True), m.ExamQuestionOption(question_id=question.id, option_text='Wrong option', position=1, is_correct=False)])
        for email in ['mobile-integration-a@example.invalid', 'mobile-integration-b@example.invalid']:
            account = db.scalar(select(m.CloudpathUser).where(m.CloudpathUser.email == email))
            player = db.scalar(select(m.Learner).where(m.Learner.user_id == account.id))
            if not db.get(m.LearnerPath, (player.id, 'aws-learning')):
                db.add(m.LearnerPath(learner_id=player.id, path_id='aws-learning', is_active=True, status='in_progress' if email.endswith('a@example.invalid') else 'completed'))
            db.add(m.LearnerPath(learner_id=player.id, path_id='shared-data', is_active=False, status='completed' if email.endswith('a@example.invalid') else 'in_progress'))
        db.commit()

# Optional real-route list-density fixture. These disposable learners never exist
# in the normal backend database and remain offline unless they send presence.
if CHALLENGE_TEST and (ROSTER_TEST or LEADERBOARD_TEST):
    for index in range(30 if LEADERBOARD_TEST else 12):
        with factory() as db:
            request = Request({'type': 'http', 'method': 'POST', 'scheme': 'http', 'path': '/api/v1/auth/signup', 'headers': [(b'host', b'127.0.0.1:8019')], 'query_string': b''})
            email = f'mobile-layout-{index:02d}@example.invalid'
            name = 'Layout learner with a very long display name' if index == 0 else f'Layout Learner {index + 1:02d}'
            register(RegisterRequest(email=email, password='Integration-only-passphrase-2026', display_name=name, accepted_terms=True, terms_version=TERMS_VERSION), request, Response(), db)
            account = db.scalar(select(m.CloudpathUser).where(m.CloudpathUser.email == email))
            player = db.scalar(select(m.Learner).where(m.Learner.user_id == account.id))
            db.add(m.LearnerPath(learner_id=player.id, path_id='aws-learning', is_active=True, status='in_progress'))
            db.commit()

# Ledger fixtures distinguish today's earnings, all-time available balance and
# per-course earnings. Only this disposable in-memory database receives grants.
if LEADERBOARD_TEST:
    from datetime import datetime, timedelta, timezone
    with factory() as db:
        now = datetime.now(timezone.utc)
        for suffix, awards in [
            ('a', [('aws-learning', 50, 0), ('aws-learning', 250, 2), ('shared-data', 20, 0), ('shared-data', 80, 2)]),
            ('b', [('aws-learning', 80, 0), ('shared-data', 500, 2)]),
        ]:
            account = db.scalar(select(m.CloudpathUser).where(m.CloudpathUser.email == f'mobile-integration-{suffix}@example.invalid'))
            player = db.scalar(select(m.Learner).where(m.Learner.user_id == account.id))
            wallet = coins.ensure_wallet(db, player.id)
            for index, (course_id, amount, days_ago) in enumerate(awards):
                coins.entry(db, wallet, 'quiz_reward', f'leaderboard-fixture:{suffix}:{index}', balance=amount, earned=amount, course_id=course_id, occurred_at=now-timedelta(days=days_ago), process_levels=False)
        for index in range(30):
            account = db.scalar(select(m.CloudpathUser).where(m.CloudpathUser.email == f'mobile-layout-{index:02d}@example.invalid'))
            player = db.scalar(select(m.Learner).where(m.Learner.user_id == account.id))
            amount = 10 + (index % 5) * 5
            coins.entry(db, coins.ensure_wallet(db, player.id), 'quiz_reward', f'leaderboard-fixture:roster:{index}', balance=amount, earned=amount, course_id='aws-learning', occurred_at=now, process_levels=False)
        db.commit()

# A fifty-question published bank reproduces long multi-select forms and the
# full question palette. All content and attempts live only in this test DB.
if PRACTICE_UI_TEST:
    with factory() as db:
        exam = m.CertificationExam(provider_id='aws', name='[Synthetic UI] Practice controls', exam_code='UI-CONTROLS-50', level='Demo', availability='available')
        db.add(exam); db.flush()
        bank = m.ExamQuestionSet(exam_id=exam.id, version=1, status='published', source='synthetic')
        db.add(bank); db.flush()
        for index in range(50):
            prompt = 'Which responsibilities remain with the customer? Select two answers. ' + 'Read the migration scenario carefully. The company operates cloud workloads across several regions and must manage its application data and operating systems. ' * 10 if index == 0 else f'Practice controls question {index + 1}: choose the correct service.'
            question = m.ExamQuestion(question_set_id=bank.id, topic_id='practice-topic-0', position=index, prompt=prompt, question_type='multiple_select' if index == 0 else 'single_choice', content_json={'required_selections': 2} if index == 0 else {}, explanation='Disposable UI fixture explanation.', concept='Practice topic 0', difficulty='easy', status='published')
            db.add(question); db.flush()
            choices = [('Back up application data across all regions and verify that each recovery point can restore the complete workload.', True), ('Update guest operating systems', True), ('Replace failed physical hardware', False), ('Secure the physical datacenter', False)] if index == 0 else [('Correct option', True), ('Wrong option', False)]
            for position, (label, correct) in enumerate(choices):
                db.add(m.ExamQuestionOption(question_id=question.id, option_text=label, position=position, is_correct=correct))
        db.commit()

# Community previews, pagination and ownership checks use only these disposable posts.
if COMMUNITY_TEST:
    from datetime import datetime, timedelta, timezone
    with factory() as db:
        players = {}
        for suffix in ['a', 'b']:
            account = db.scalar(select(m.CloudpathUser).where(m.CloudpathUser.email == f'mobile-integration-{suffix}@example.invalid'))
            players[suffix] = db.scalar(select(m.Learner).where(m.Learner.user_id == account.id))
        for index in range(24):
            row = m.DiscussionQuestion(author_id=players['b'].id, title='How do you compare cloud services?' if index == 0 else 'Quick cloud question' if index == 1 else f'Cloud study question {index + 1}: share your approach', body='I am learning cloud fundamentals. How do you choose between services and practise what you have learned?', created_at=datetime.now(timezone.utc)-timedelta(hours=2, minutes=index), course_id='aws-learning' if index == 0 else None)
            db.add(row); db.flush()
            for tag in (['cloud','azure','ai'] if index == 0 else [] if index == 1 else ['cloud'] if index % 2 else ['python']):
                db.add(m.DiscussionTag(question_id=row.id, tag=tag))
            if index == 0:
                db.add(m.DiscussionAnswer(question_id=row.id, author_id=players['b'].id, body='Start with the requirements, compare cost and reliability, then build a small example.'))
                db.add(m.DiscussionAnswer(question_id=row.id, author_id=players['a'].id, body='I keep a short notebook of the services I practise.'))
        db.commit()

app = create_app()
if LESSON_TEST:
    from fastapi import Body, HTTPException
    import re

    @app.post('/api/v1/__mobile_integration__/lesson-video')
    def lesson_video_fixture(payload: dict = Body(...)):
        # The browser records its own tiny test clip; no outside video or provider.
        uri = payload.get('uri', '')
        if not isinstance(uri, str) or len(uri) > 2_000_000 or not re.fullmatch(r'data:video/(?:webm|mp4)(?:;codecs=[a-zA-Z0-9., -]+)?;base64,[a-zA-Z0-9+/=]+', uri):
            raise HTTPException(422, 'Expected a small recorded test video')
        with factory() as db:
            topic = db.get(m.Topic, 'practice-topic-0')
            topic.content_html = re.sub(r'<video\b.*?</video>', '', topic.content_html or '', flags=re.DOTALL)
            topic.content_html += f'<video controls title="Cloud lesson clip"><source src="{uri}"></video>'
            db.commit()
        return {'isolated': True, 'video_ready': True}

def isolated_db():
    with factory() as db:
        yield db
app.dependency_overrides[get_db] = isolated_db
# SQLite's single test connection is serialized. Production backend behavior and
# routes are unchanged; lifecycle workers are disabled for this test process.
import asyncio
lock = asyncio.Lock()
@app.middleware('http')
async def serialize_test_connection(request, call_next):
    async with lock:
        return await call_next(request)

@app.get('/api/v1/__mobile_integration__')
def integration_marker():
    return {'isolated': True, 'lesson_fixture': LESSON_TEST, 'streak_fixture': STREAK_TEST, 'community_fixture': COMMUNITY_TEST, 'practice_ui_fixture': PRACTICE_UI_TEST, 'provider_stub': STUB_AI, 'challenge_fixture': CHALLENGE_TEST, 'roster_fixture': ROSTER_TEST, 'leaderboard_fixture': LEADERBOARD_TEST, 'source': 'unchanged-backend-routes-in-memory-test-db'}

if __name__ == '__main__':
    import argparse
    parser = argparse.ArgumentParser()
    parser.add_argument('--check-schema', action='store_true')
    parser.add_argument('--lesson-fixture', action='store_true', help='Add one published article with headings, table, code and a resource link.')
    parser.add_argument('--streak-fixture', action='store_true', help='Add two disposable study days for learner A; learner B has no activity.')
    parser.add_argument('--challenge-fixture', action='store_true', help='Enroll both disposable learners in the test course.')
    parser.add_argument('--roster-fixture', action='store_true', help='Add twelve disposable same-course learners for list layout checks.')
    parser.add_argument('--leaderboard-fixture', action='store_true', help='Add thirty ranked learners and separate daily/course ledger earnings.')
    parser.add_argument('--practice-ui-fixture', action='store_true', help='Add a fifty-question bank with long multi-select answer controls.')
    parser.add_argument('--community-fixture', action='store_true', help='Add disposable discussions, tags and answers for community acceptance.')
    parser.add_argument('--stub-ai', action='store_true', help='Use a local deterministic AI provider with real backend ownership and usage routes.')
    args = parser.parse_args()
    if args.check_schema:
        print('Isolated integration database and real API routes initialized.')
    else:
        import uvicorn
        uvicorn.run(app, host='127.0.0.1', port=8019, lifespan='off', access_log=False)
