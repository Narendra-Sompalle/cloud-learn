import pytest
from sqlalchemy import select, func
from fastapi import HTTPException
from app import models as m
from app.services import coins, quiz_challenges
from app.schemas.quiz_challenges import ChallengeCreate
from scripts.seed_leaderboard_demo import seed
from test_topic_course_completion import seed_course, answer
from test_quiz_challenges import bank, COURSE


def test_section_pass_awards_100_xp_once_and_failure_awards_nothing(db_factory):
    learner_id, path_id, rows = seed_course(db_factory)
    assert answer(db_factory, learner_id, path_id, rows[0], False)['coins_awarded'] == 0
    passed = answer(db_factory, learner_id, path_id, rows[0])
    from app.schemas.responses import QuizAttemptResponse
    assert QuizAttemptResponse.model_validate(passed).model_dump()['xp_awarded'] == 100
    assert passed['coins_awarded'] == 0
    assert answer(db_factory, learner_id, path_id, rows[0])['coins_awarded'] == 0
    assert answer(db_factory, learner_id, path_id, rows[1])['xp_awarded'] == 100
    with db_factory() as db:
        wallet = coins.ensure_wallet(db, learner_id)
        assert wallet.balance == 200 and wallet.earned == 200
        awards = db.scalars(select(m.CoinTransaction).where(m.CoinTransaction.kind == 'topic_xp')).all()
        assert len(awards) == 2 and all(row.course_id == path_id and row.earned_delta == 100 for row in awards)


def test_client_progress_cannot_create_a_completion_coin_award(db_factory, monkeypatch):
    from app.api.routes.learners import update_progress
    from app.schemas.progress import ProgressUpdate
    from app.core.config import settings
    monkeypatch.setattr(settings, 'public_writes_enabled', True)
    learner_id, path_id, rows = seed_course(db_factory)
    with db_factory() as db:
        with pytest.raises(HTTPException) as ungraded:
            update_progress(learner_id, path_id, rows[0][0], ProgressUpdate(status='mastered'), db)
        assert ungraded.value.status_code == 409
        assert coins.ensure_wallet(db, learner_id).balance == 0
        assert coins.ensure_wallet(db, learner_id).earned == 0


def test_demo_seeding_is_idempotent_and_demo_accounts_are_not_challenge_opponents(db_factory, bank):
    actors, _ = bank
    with db_factory() as db:
        first = seed(db, COURSE)
        assert first['created'] == 10
        people = db.scalars(select(m.Learner).where(m.Learner.is_demo.is_(True))).all()
        assert len(people) == 10 and all(person.user_id is None for person in people)
        scores = {person.id: db.get(m.CoinWallet, person.id).earned for person in people}
        assert all(200 <= value <= 1990 for value in scores.values())
        second = seed(db, COURSE)
        assert second['created'] == 0 and second['existing'] == 10
        assert scores == {person.id: db.get(m.CoinWallet, person.id).earned for person in people}
        actor = db.get(m.Learner, actors[0])
        board = coins.leaderboard(db, actor, COURSE, 25, 0)
        demos = [row for row in board['items'] if row['is_demo']]
        assert len(demos) == 10 and all(row['recipient_token'] is None for row in demos)
        assert quiz_challenges.search(db, actor, COURSE, 'Demo') == []
        assert db.scalar(select(func.count()).select_from(m.CoinReward)) == 0


def test_demo_flag_prevents_challenges_even_if_a_demo_is_attached_to_an_account(db_factory, bank):
    actors, bank_id = bank
    with db_factory() as db:
        actor, target = [db.get(m.Learner, key) for key in actors[:2]]
        from test_quiz_challenges import request_for
        request = request_for(db, actor, target, bank_id)
        target.is_demo = True; db.commit()
        with pytest.raises(HTTPException): quiz_challenges.create(db, actor, request)
