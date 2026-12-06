"""Earlier pending invitations must not strand a challenger without questions."""
import json
from datetime import timedelta
from uuid import UUID

import pytest
from fastapi import HTTPException

from app import models as m
from app.services import quiz_challenges as service
from test_quiz_challenges import bank, payload, request_for


def pending_invitation(db, actors, bank_id):
    sender, recipient = [db.get(m.Learner, key) for key in actors[:2]]
    draft = service.create(db, sender, request_for(db, sender, recipient, bank_id))
    row = db.get(m.QuizChallenge, UUID(draft['id']))
    row.status = 'pending'
    row.challenger_first = False
    row.sent_at = row.created_at
    db.commit()
    return sender, recipient, row


def test_pending_sender_can_answer_original_five_without_waiting_for_acceptance(db_factory, bank):
    actors, bank_id = bank
    with db_factory() as db:
        sender, recipient, row = pending_invitation(db, actors, bank_id)
        expires_at = service.utc(row.expires_at)
        detail = service.view(db, row, sender.id)
        assert len(detail['questions']) == 5
        question_ids = [q['id'] for q in detail['questions']]
        assert question_ids == [q['id'] for q in row.snapshot['questions']]
        assert 'correct_response' not in json.dumps(detail)
        assert 'explanation' not in json.dumps(detail)
        assert 'questions' not in service.view(db, row, recipient.id)
        assert 'questions' not in service.view(db, row, sender.id, details=False)

        submitted = service.submit(db, sender, row.id, payload(row))
        assert submitted['status'] == 'pending' and submitted['my_submitted']
        assert submitted['results'] is None and 'review' not in submitted
        assert 'questions' not in submitted
        assert service.utc(row.expires_at) == expires_at
        assert row.accepted_at is None
        with pytest.raises(HTTPException) as duplicate:
            service.submit(db, sender, row.id, payload(row))
        assert duplicate.value.status_code == 409

        accepted = service.decide(db, recipient, row.id, 'accept')
        assert [q['id'] for q in accepted['questions']] == question_ids
        result = service.submit(db, recipient, row.id, payload(row, correct=False))
        assert result['status'] == 'completed'
        assert result['results']['my_score'] == 0
        assert result['results']['opponent_score'] == 5
        assert len(result['review']) == 5


def test_pending_recipient_still_must_accept_before_answering(db_factory, bank):
    actors, bank_id = bank
    with db_factory() as db:
        _, recipient, row = pending_invitation(db, actors, bank_id)
        with pytest.raises(HTTPException) as denied:
            service.submit(db, recipient, row.id, payload(row))
        assert denied.value.status_code == 409
        assert row.recipient_submitted_at is None


@pytest.mark.parametrize('status', ['declined', 'expired'])
def test_closed_pending_invitation_does_not_expose_or_accept_answers(db_factory, bank, status):
    actors, bank_id = bank
    with db_factory() as db:
        sender, _, row = pending_invitation(db, actors, bank_id)
        if status == 'expired':
            row.expires_at = service.now_utc() - timedelta(seconds=1)
        else:
            row.status = status
        db.commit()
        row = service.owned_challenge(db, row.id, sender.id)
        assert 'questions' not in service.view(db, row, sender.id)
        with pytest.raises(HTTPException) as denied:
            service.submit(db, sender, row.id, payload(row))
        assert denied.value.status_code == 409
