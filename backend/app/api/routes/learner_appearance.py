"""Save and restore the authenticated learner's chosen profile artwork."""
import uuid

from fastapi import APIRouter, Depends, Response
from sqlalchemy import select
from sqlalchemy.orm import Session

from app import models as m
from app.api.dependencies import require_owned_learner_request, write_enabled
from app.database.session import get_db
from app.schemas.appearance import ExplorerAppearance


def no_store(response: Response):
    response.headers['Cache-Control'] = 'no-store'


router = APIRouter(
    prefix='/api/v1/learners/{learner_id}/appearance', tags=['learner profile'],
    dependencies=[Depends(require_owned_learner_request), Depends(no_store)],
)


@router.get('', response_model=ExplorerAppearance | None)
def get_appearance(learner_id: uuid.UUID, db: Session = Depends(get_db)):
    row = db.get(m.LearnerAppearance, learner_id)
    return row.appearance if row else None


@router.put('', response_model=ExplorerAppearance)
def put_appearance(learner_id: uuid.UUID, payload: ExplorerAppearance, db: Session = Depends(get_db)):
    write_enabled()
    # Serialize saves from multiple tabs before creating the one-per-account row.
    db.scalar(select(m.Learner).where(m.Learner.id == learner_id).with_for_update())
    row = db.get(m.LearnerAppearance, learner_id)
    if row is None:
        row = m.LearnerAppearance(learner_id=learner_id)
        db.add(row)
    row.appearance = payload.model_dump()
    db.commit()
    return row.appearance
