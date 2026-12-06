from datetime import datetime, timedelta, timezone
from uuid import uuid4
from sqlalchemy import func, select

from app import models as m
from app.schemas.quiz_challenges import ChallengeAnswer
from app.services import coins, quiz_challenges
from test_quiz_challenges import seed_bank


def test_active_duel_awards_and_losses_are_per_player_and_settles_once(db_factory):
    actors, _ = seed_bank(db_factory)
    questions = [
        {'id': f'q{index}', 'correct_response': 'yes',
         'options': [{'id': 'yes'}, {'id': 'no'}]}
        for index in range(1, 6)
    ]
    first_answers = {'q1': 'yes', 'q2': 'no', 'q3': 'no', 'q4': 'yes'}
    second_answers = {'q3': 'no', 'q4': 'yes'}

    with db_factory() as db:
        first_id, second_id = actors[:2]
        first_wallet = coins.ensure_wallet(db, first_id)
        second_wallet = coins.ensure_wallet(db, second_id)
        first_wallet.balance = second_wallet.balance = 50
        first_wallet.claimable_xp = second_wallet.claimable_xp = 0
        row = m.QuizChallenge(
            challenger_id=first_id,
            recipient_id=second_id,
            pair_key=':'.join(sorted([str(first_id), str(second_id)])),
            quiz_title='Active duel',
            topic_title='Course',
            question_count=5,
            snapshot={'questions': questions},
            status='completed',
            expires_at=datetime.now(timezone.utc),
            is_active_duel=True,
            challenger_answers=first_answers,
            recipient_answers=second_answers,
        )
        db.add(row)
        db.flush()
        db.add(m.ChallengeCoinStake(
            challenge_id=row.id,
            coins_per_question=5,
            reserved_amount=5,
            challenger_reserved=False,
            recipient_reserved=False,
            status='reserved',
            settlement_version=3,
            currency_version=2,
        ))
        db.flush()

        assert coins.question_changes(questions, first_answers, second_answers, 5, version=3) == [
            (5, 0),    # First learner is correct; no charge to the unanswered opponent.
            (-5, 0),   # First learner is wrong; the unanswered opponent is unchanged.
            (-5, -5),  # Both are wrong.
            (5, 5),    # Both are correct.
            (-5, -5),  # Neither answers before the timer expires.
        ]

        coins.reconcile(db, row)
        assert (first_wallet.balance, second_wallet.balance) == (45, 45)
        assert (first_wallet.earned, second_wallet.earned) == (10, 5)
        assert row.snapshot['_active_duel_question_xp_changes'] == [
            [5, 0], [-5, 0], [-5, -5], [5, 5], [-5, -5],
        ]
        first_review = quiz_challenges.view(db, row, first_id)['review']
        assert [item['xp_change'] for item in first_review] == [5, -5, -5, 5, -5]
        assert [item['xp_change'] for item in quiz_challenges.view(db, row, second_id)['review']] == [0, 0, -5, 5, -5]
        assert (db.get(m.ChallengeCoinStake, row.id).challenger_delta,
                db.get(m.ChallengeCoinStake, row.id).recipient_delta) == (-5, -5)

        settled_transactions = db.scalar(select(func.count()).select_from(m.CoinTransaction).where(
            m.CoinTransaction.challenge_id == row.id,
            m.CoinTransaction.kind == 'challenge',
        ))
        coins.reconcile(db, row)
        assert db.scalar(select(func.count()).select_from(m.CoinTransaction).where(
            m.CoinTransaction.challenge_id == row.id,
            m.CoinTransaction.kind == 'challenge',
        )) == settled_transactions == 2


def test_active_duel_losses_floor_at_zero(db_factory):
    actors, _ = seed_bank(db_factory)
    questions = [
        {'id': f'q{index}', 'correct_response': 'yes',
         'options': [{'id': 'yes'}, {'id': 'no'}]}
        for index in range(1, 6)
    ]

    with db_factory() as db:
        first_id, second_id = actors[:2]
        first_wallet = coins.ensure_wallet(db, first_id)
        second_wallet = coins.ensure_wallet(db, second_id)
        first_wallet.balance = second_wallet.balance = 5
        first_wallet.claimable_xp = second_wallet.claimable_xp = 0
        row = m.QuizChallenge(
            challenger_id=first_id,
            recipient_id=second_id,
            pair_key=':'.join(sorted([str(first_id), str(second_id)])),
            quiz_title='Active duel',
            topic_title='Course',
            question_count=5,
            snapshot={'questions': questions},
            status='completed',
            expires_at=datetime.now(timezone.utc),
            is_active_duel=True,
            challenger_answers={f'q{index}': 'no' for index in range(1, 6)},
            recipient_answers={},
        )
        db.add(row)
        db.flush()
        db.add(m.ChallengeCoinStake(
            challenge_id=row.id,
            coins_per_question=5,
            reserved_amount=5,
            challenger_reserved=False,
            recipient_reserved=False,
            status='reserved',
            settlement_version=3,
            currency_version=2,
        ))
        db.flush()

        coins.reconcile(db, row)

        assert (first_wallet.balance, second_wallet.balance) == (0, 5)
        assert (db.get(m.ChallengeCoinStake, row.id).challenger_delta,
                db.get(m.ChallengeCoinStake, row.id).recipient_delta) == (-5, 0)
        assert row.snapshot['_active_duel_question_xp_changes'] == [
            [-5, 0], [0, 0], [0, 0], [0, 0], [0, 0],
        ]


def test_active_duel_automatically_submits_saved_selection_at_timeout(db_factory, monkeypatch):
    actors, _ = seed_bank(db_factory)
    now = datetime.now(timezone.utc)
    question_ids = [str(uuid4()) for _ in range(5)]
    questions = [
        {'id': question_id, 'correct_response': 'yes', 'options': [{'id': 'yes'}, {'id': 'no'}]}
        for question_id in question_ids
    ]

    with db_factory() as db:
        first_id, second_id = actors[:2]
        row = m.QuizChallenge(
            challenger_id=first_id,
            recipient_id=second_id,
            pair_key=':'.join(sorted([str(first_id), str(second_id)])),
            quiz_title='Active duel',
            topic_title='Course',
            question_count=5,
            snapshot={'questions': questions},
            status='accepted',
            expires_at=now + timedelta(minutes=1),
            accepted_at=now,
            question_started_at=now,
            is_active_duel=True,
            challenger_answers={},
            recipient_answers={},
        )
        db.add(row)
        db.flush()
        db.add(m.ChallengeCoinStake(
            challenge_id=row.id,
            coins_per_question=5,
            reserved_amount=5,
            challenger_reserved=False,
            recipient_reserved=False,
            status='reserved',
            settlement_version=3,
            currency_version=2,
        ))
        db.flush()

        state = quiz_challenges.answer_live(db, db.get(m.Learner, first_id), row.id,
            ChallengeAnswer(question_id=question_ids[0], response='yes', draft=True))

        assert row.challenger_answers == {}
        assert state['my_current_answer_submitted'] is False
        assert state['opponent_current_answer_submitted'] is False
        monkeypatch.setattr(quiz_challenges, 'now_utc', lambda: now + timedelta(seconds=11))

        quiz_challenges.advance_live(db, row)

        assert row.challenger_answers == {question_ids[0]: 'yes'}
        assert row.current_question == 1


def test_active_duel_timer_starts_after_both_learners_open_match(db_factory):
    actors, _ = seed_bank(db_factory)
    now = datetime.now(timezone.utc)
    questions = [
        {'id': str(uuid4()), 'correct_response': 'yes', 'options': [{'id': 'yes'}, {'id': 'no'}]}
        for _ in range(5)
    ]

    with db_factory() as db:
        first_id, second_id = actors[:2]
        row = m.QuizChallenge(
            challenger_id=first_id,
            recipient_id=second_id,
            pair_key=':'.join(sorted([str(first_id), str(second_id)])),
            quiz_title='Active duel',
            topic_title='Course',
            question_count=5,
            snapshot={'questions': questions},
            status='accepted',
            expires_at=now + timedelta(seconds=60),
            accepted_at=now,
            question_started_at=None,
            is_active_duel=True,
            challenger_answers={},
            recipient_answers={},
        )
        db.add(row)
        db.flush()
        db.add(m.ChallengeCoinStake(
            challenge_id=row.id,
            coins_per_question=5,
            reserved_amount=5,
            challenger_reserved=False,
            recipient_reserved=False,
            status='reserved',
            settlement_version=3,
            currency_version=2,
        ))
        db.flush()

        recipient_state = quiz_challenges.finish(db, row, second_id)
        assert recipient_state['waiting_for_opponent'] is True
        assert recipient_state['question_deadline_at'] is None
        assert 'questions' not in recipient_state

        challenger_state = quiz_challenges.finish(db, row, first_id)
        assert challenger_state['waiting_for_opponent'] is False
        assert challenger_state['question_deadline_at'] is not None
        assert len(challenger_state['questions']) == 1
        assert row.question_started_at is not None
