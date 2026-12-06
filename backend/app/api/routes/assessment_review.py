"""Premium assessment history, saved answers, and question explanations."""
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session

from app import models as m
from app.api.dependencies import write_enabled
from app.database.session import get_db
from app.services import assessment_review
from app.services.ai_usage import owned_learner
from app.services.assessment_review import AssessmentKind
from app.services.auth import get_current_user
from app.services.challenge_ai import generate_explanation
from app.services.subscriptions import require_premium

router = APIRouter(tags=["assessment-review"])


@router.get("/api/v1/assessment-history/{kind}")
def assessment_history(kind: AssessmentKind, response: Response,
                       limit: int = Query(50, ge=1, le=100), offset: int = Query(0, ge=0),
                       db: Session = Depends(get_db), user: m.CloudpathUser = Depends(get_current_user)):
    learner = owned_learner(db, user)
    require_premium(db, learner.id)
    response.headers["Cache-Control"] = "private, no-store"
    return assessment_review.history(db, learner.id, kind, limit, offset)


@router.get("/api/v1/assessment-history/{kind}/{attempt_id}")
def assessment_detail(kind: AssessmentKind, attempt_id: UUID, response: Response,
                      db: Session = Depends(get_db), user: m.CloudpathUser = Depends(get_current_user)):
    learner = owned_learner(db, user)
    require_premium(db, learner.id)
    response.headers["Cache-Control"] = "private, no-store"
    return assessment_review.review(db, learner.id, kind, attempt_id)


@router.post("/api/v1/assessment-history/{kind}/{attempt_id}/questions/{question_id}/explain")
async def assessment_explanation(kind: AssessmentKind, attempt_id: UUID, question_id: UUID,
                                 db: Session = Depends(get_db), user: m.CloudpathUser = Depends(get_current_user)):
    write_enabled()
    learner = owned_learner(db, user)
    require_premium(db, learner.id)
    attempt = assessment_review.review(db, learner.id, kind, attempt_id)
    question = next((row for row in attempt["questions"] if row["question_id"] == str(question_id)), None)
    if question is None:
        raise HTTPException(404, "Question not found in this attempt")
    if question["correct_response"] is None:
        raise HTTPException(409, "The original answer key is unavailable for this question")
    events = await generate_explanation(db, learner, question, kind=kind, attempt_id=attempt_id, question_id=question_id)
    return StreamingResponse(events, media_type="text/event-stream",
                             headers={"Cache-Control": "private, no-store", "X-Accel-Buffering": "no"})
