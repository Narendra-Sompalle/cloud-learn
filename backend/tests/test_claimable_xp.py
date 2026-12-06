"""Only genuine rewards unlock claims; playing with a login grant cannot wash it."""
from datetime import datetime,timedelta,timezone
from uuid import uuid4
import pytest
from fastapi import HTTPException
from app import models as m
from app.services import coins,quiz_challenges as challenges
from app.services.currency_exchange import exchange
from test_quiz_challenges import bank,payload
from test_coins import draft


def cannot_claim(db,actor):
    with pytest.raises(HTTPException) as error:
        exchange(db,actor,'xp','bronze',10,uuid4())
    assert error.value.status_code==409


@pytest.mark.parametrize('ending',['decline','expiry','tie'])
def test_unused_or_unchanged_login_stakes_do_not_become_claimable(db_factory,bank,ending):
    actors,bank_id=bank
    with db_factory() as db:
        first,second,row=draft(db,actors,bank_id)
        assert coins.claimable_available(coins.ensure_wallet(db,first.id))==0
        cannot_claim(db,first)
        challenges.submit(db,first,row.id,payload(row))
        if ending=='decline':challenges.decide(db,second,row.id,'decline')
        elif ending=='expiry':
            row.expires_at=datetime.now(timezone.utc)-timedelta(seconds=1)
            db.commit();coins.snapshot(db,first.id)
        else:
            challenges.decide(db,second,row.id,'accept')
            challenges.submit(db,second,row.id,payload(row))
        db.commit()
        value=coins.snapshot(db,first.id)
        assert value['available']==100 and value['reserved']==0
        assert value['xp']['claimable']==0 and value['xp']['bonus']==100
        cannot_claim(db,first)


def test_winnings_from_a_login_funded_duel_can_be_claimed(db_factory,bank):
    actors,bank_id=bank
    with db_factory() as db:
        first,second,row=draft(db,actors,bank_id)
        challenges.submit(db,first,row.id,payload(row))
        challenges.decide(db,second,row.id,'accept')
        challenges.submit(db,second,row.id,payload(row,False))
        before=coins.snapshot(db,first.id)
        assert before['available']==150 and before['xp']['claimable']==50 and before['xp']['bonus']==100
        result=exchange(db,first,'xp','bronze',50,uuid4())['wallet']
        db.commit()
        assert result['available']==100 and result['coins']['bronze']==5
        assert result['xp']['claimable']==0 and result['xp']['bonus']==100
        cannot_claim(db,first)
        loser=coins.snapshot(db,second.id)
        assert loser['available']==50 and loser['xp']['claimable']==0
