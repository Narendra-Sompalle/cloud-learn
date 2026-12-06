from uuid import uuid4
import pytest
from fastapi import HTTPException
from sqlalchemy import func, select
from app import models as m
from app.schemas.quiz_challenges import ChallengeSubmission
from app.services import coins, quiz_challenges as service
from test_coins import bank, draft, payload, COURSE


@pytest.mark.parametrize('first_correct,second_correct,delta_first,delta_second', [
    ([0, 1], [], 20, -50), ([], [0, 1], -50, 20),
    ([0, 1, 2], [0, 1], 30, -30), ([0, 1], [0, 1, 2], -30, 30),
    ([0, 1, 2, 3, 4], [0, 1, 2, 3], 50, -10),
    ([0, 1, 4], [1, 2, 4], -10, -10),  # Existing tie rules are preserved.
    ([], [], -50, -50), ([0, 1, 2, 3, 4], [0, 1, 2, 3, 4], 0, 0),
])
def test_winner_rewards_all_correct_answers_and_has_no_incorrect_deductions(db_factory, bank, first_correct, second_correct, delta_first, delta_second):
    actors, bank_id = bank
    with db_factory() as db:
        first, second, row = draft(db, actors, bank_id)
        correct = payload(row).answers
        service.submit(db, first, row.id, ChallengeSubmission(answers=[correct[i] for i in first_correct]))
        service.decide(db, second, row.id, 'accept')
        completed = service.submit(db, second, row.id, ChallengeSubmission(answers=[correct[i] for i in second_correct]))
        for actor, delta in [(first, delta_first), (second, delta_second)]:
            wallet = coins.snapshot(db, actor.id)
            assert wallet['available'] == 100 + delta and wallet['reserved'] == 0
            result = service.view(db, row, actor.id)['coins']
            assert result['my_delta'] == delta
            assert result['reserved_returned'] == 50
            assert result['my_earned'] - result['my_lost'] == delta
            if (actor == first and len(first_correct) > len(second_correct)) or (actor == second and len(second_correct) > len(first_correct)):
                assert result['my_lost'] == 0 and wallet['earned'] == delta
        count = db.scalar(select(func.count()).select_from(m.CoinTransaction))
        coins.reconcile(db, row)
        assert db.scalar(select(func.count()).select_from(m.CoinTransaction)) == count
        assert completed['status'] == 'completed'


def legacy_two_correct_challenge(db, actors, bank_id):
    coins.entry(db, coins.ensure_wallet(db, actors[0]), 'section_completed', f'test-section:{uuid4()}', balance=60, earned=60, course_id=COURSE)
    first, second, row = draft(db, actors, bank_id)
    db.get(m.ChallengeCoinStake, row.id).settlement_version = 1
    assert coins.snapshot(db, first.id)['available'] == 110
    service.submit(db, first, row.id, ChallengeSubmission(answers=payload(row).answers[:2]))
    service.decide(db, second, row.id, 'accept')
    service.submit(db, second, row.id, ChallengeSubmission())
    assert coins.snapshot(db, first.id)['available'] == 150
    assert coins.snapshot(db, second.id)['available'] == 50
    return first, second, row


def test_exact_reported_challenge_is_repaired_once_without_overwriting_ledger_or_earned_coins(db_factory, bank):
    actors, bank_id = bank
    with db_factory() as db:
        first, second, row = legacy_two_correct_challenge(db, actors, bank_id)
        original = db.scalar(select(m.CoinTransaction).where(m.CoinTransaction.idempotency_key == f'settle:{row.id}:{first.id}'))
        result = coins.correct_settlement(db, row.id)
        db.commit()
        assert result['changed'] is True
        assert result['adjustments'][0]['balance_adjustment'] == 30
        assert result['adjustments'][0]['earned_adjustment'] == 0
        assert coins.snapshot(db, first.id)['available'] == 180
        assert coins.snapshot(db, first.id)['earned'] == 80  # 60 section coins + the original 20 challenge coins.
        assert coins.snapshot(db, second.id)['available'] == 50
        assert original.balance_delta == -10 and original.earned_delta == 20
        assert coins.ensure_wallet(db,first.id).claimable_xp == 80  # Refunded login-funded losses stay nonclaimable.
        stake = db.get(m.ChallengeCoinStake, row.id)
        assert (stake.challenger_delta, stake.recipient_delta, stake.settlement_version) == (20, -50, 2)
        assert service.view(db, row, first.id)['coins']['my_lost'] == 0
        assert service.view(db, row, first.id)['coins']['my_earned'] == 20
        assert coins.correct_settlement(db, row.id) == {'changed': False, 'adjustments': []}
        assert db.scalar(select(func.count()).select_from(m.CoinTransaction).where(m.CoinTransaction.kind == 'challenge_adjustment')) == 1


def test_repair_preview_rolls_back_and_inconsistent_ledger_is_rejected(db_factory, bank):
    actors, bank_id = bank
    with db_factory() as db:
        first, _, row = legacy_two_correct_challenge(db, actors, bank_id)
        key = row.id
        coins.correct_settlement(db, key)
        db.rollback()
        assert db.get(m.CoinWallet, first.id).balance == 150
        assert db.get(m.ChallengeCoinStake, key).settlement_version == 1
        assert db.scalar(select(func.count()).select_from(m.CoinTransaction).where(m.CoinTransaction.kind == 'challenge_adjustment')) == 0
        db.get(m.ChallengeCoinStake, key).challenger_delta = -20
        with pytest.raises(HTTPException) as error:
            coins.correct_settlement(db, key)
        assert error.value.status_code == 409
        assert db.get(m.CoinWallet, first.id).balance == 150


def test_locked_results_do_not_expose_earned_losses_or_released_reservations(db_factory, bank):
    actors, bank_id = bank
    with db_factory() as db:
        first, second, row = draft(db, actors, bank_id)
        sent = service.submit(db, first, row.id, ChallengeSubmission(answers=payload(row).answers[:2]))
        assert all(sent['coins'][key] is None for key in ('my_earned', 'my_lost', 'my_delta', 'reserved_returned'))
        service.decide(db, second, row.id, 'accept')
        mine = service.view(db, row, second.id)
        assert all(mine['coins'][key] is None for key in ('my_earned', 'my_lost', 'my_delta', 'reserved_returned'))
