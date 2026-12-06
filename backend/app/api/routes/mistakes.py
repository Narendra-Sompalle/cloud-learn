"""Learner-owned mistake review queue; source attempts stay independent."""
import uuid
from typing import Any
from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session
from app import models as m
from app.api.dependencies import learner_or_404, require_cookie_owned_learner_request, write_enabled
from app.database.session import get_db
from app.services.subscriptions import require_premium

router = APIRouter()


def record_mistake(db: Session, *, learner_id, source: str, attempt_id, context_id,
                   question_id, path_id, topic_id, snapshot: dict):
    """Upsert one source/question pair and retain each incorrect attempt in history."""
    row = db.scalar(select(m.LearnerMistake).where(
        m.LearnerMistake.learner_id == learner_id,
        m.LearnerMistake.source == source,
        m.LearnerMistake.source_question_id == question_id,
    ).with_for_update())
    event = {"attempt_id": str(attempt_id), "context_id": str(context_id),
        "selected_option_ids": snapshot.get("selected_option_ids", []),
        "response": snapshot.get("submitted_response"),
        "answered_at": datetime.now(timezone.utc).isoformat()}
    if row:
        row.snapshot = snapshot
        row.source_attempt_id = attempt_id
        row.source_context_id = context_id
        row.path_id = path_id
        row.topic_id = topic_id
        row.attempt_history = [*(row.attempt_history or []), event]
        if row.status == "mastered":
            row.status = "needs_review"
    else:
        row = m.LearnerMistake(
            learner_id=learner_id, source=source, source_attempt_id=attempt_id,
            source_context_id=context_id, source_question_id=question_id,
            path_id=path_id, topic_id=topic_id, snapshot=snapshot,
            attempt_history=[event], status="needs_review",
        )
        db.add(row)
    return row


def _view(row):
    path = row.path
    topic = row.topic
    return {
        "id": str(row.id), "source": row.source,
        "source_attempt_id": str(row.source_attempt_id),
        "source_context_id": str(row.source_context_id),
        "source_question_id": str(row.source_question_id),
        "path_id": row.path_id, "path_name": path.name if path else None,
        "topic_id": row.topic_id, "topic_name": topic.title if topic else None,
        "snapshot": row.snapshot, "attempt_count": len(row.attempt_history or []),
        "incorrect_attempt_count": sum(1 for event in (row.attempt_history or []) if event.get("correct") is not True),
        "status": row.status, "updated_at": row.updated_at,
    }


@router.get("/api/v1/learners/{learner_id}/mistakes", tags=["learner-mistakes"],
            dependencies=[Depends(require_cookie_owned_learner_request)])
def list_mistakes(learner_id: uuid.UUID, path_id: str | None = None,
                  topic_id: str | None = None, source: str | None = None,
                  db: Session = Depends(get_db)):
    learner_or_404(db, learner_id)
    require_premium(db, learner_id)
    if source is not None and source not in {"topic_quiz", "practice_exam"}:
        raise HTTPException(422, "Unknown mistake source")
    query = select(m.LearnerMistake).where(m.LearnerMistake.learner_id == learner_id)
    if path_id: query = query.where(m.LearnerMistake.path_id == path_id)
    if topic_id: query = query.where(m.LearnerMistake.topic_id == topic_id)
    if source: query = query.where(m.LearnerMistake.source == source)
    return [_view(row) for row in db.scalars(query.order_by(m.LearnerMistake.updated_at.desc())).all()]


class RetryAnswer(BaseModel):
    selected_option_ids: list[uuid.UUID] = Field(default_factory=list, max_length=10)
    response: Any = None


@router.post("/api/v1/learners/{learner_id}/mistakes/{mistake_id}/retry", tags=["learner-mistakes"],
             dependencies=[Depends(require_cookie_owned_learner_request)])
def retry_mistake(learner_id: uuid.UUID, mistake_id: uuid.UUID, payload: RetryAnswer,
                  db: Session = Depends(get_db)):
    write_enabled()
    learner_or_404(db, learner_id)
    require_premium(db, learner_id)
    row = db.scalar(select(m.LearnerMistake).where(
        m.LearnerMistake.id == mistake_id, m.LearnerMistake.learner_id == learner_id
    ).with_for_update())
    if row is None: raise HTTPException(404, "Review item not found")
    snapshot = row.snapshot or {}
    options = {str(option.get("id")): option for option in snapshot.get("options", [])}
    selected = {str(option_id) for option_id in payload.selected_option_ids}
    response_options = ([payload.response] if isinstance(payload.response, str) else payload.response if isinstance(payload.response, list) and all(isinstance(item, str) for item in payload.response) else [])
    if not selected and response_options and all(item in options for item in response_options):
        selected = set(response_options)
    structured_key = snapshot.get("html_answer_key") or snapshot.get("structured_answer_key", {}).get("responses")
    if selected:
        if len(selected) != len(payload.selected_option_ids or response_options) or not selected.issubset(options):
            raise HTTPException(422, "Choose valid answers for this question")
        correct = {str(value) for value in snapshot.get("correct_option_ids", [])}
        if not correct:
            raise HTTPException(409, "This question cannot be retried because its answer key is unavailable")
        is_correct = selected == correct
    elif payload.response is not None and structured_key is not None:
        def canonical(value):
            if isinstance(value, dict): return {str(key): canonical(item) for key, item in sorted(value.items())}
            if isinstance(value, list): return sorted((canonical(item) for item in value), key=lambda item: str(item))
            if isinstance(value, str): return value.strip().lower() if snapshot.get("question_type") == "yes_no_statements" else value.strip()
            return value
        is_correct = canonical(payload.response) == canonical(structured_key)
    else:
        raise HTTPException(422, "Provide an answer for this question")
    row.attempt_history = [*(row.attempt_history or []), {
        "attempt_id": str(row.source_attempt_id), "selected_option_ids": sorted(selected),
        "response": payload.response,
        "answered_at": datetime.now(timezone.utc).isoformat(), "retry": True,
        "correct": is_correct,
    }]
    row.snapshot = {**snapshot, "learner_answer_option_ids": sorted(selected),
        **({"submitted_response": payload.response} if payload.response is not None else {})}
    row.status = "mastered" if is_correct else "needs_review"
    db.commit()
    return {"correct": is_correct, "status": row.status,
            "message": "Correct. Marked as mastered." if is_correct else "Not quite. This item remains in your review list."}


class ReviewStatus(BaseModel):
    status: str = Field(pattern="^(reviewed|needs_review)$")


@router.patch("/api/v1/learners/{learner_id}/mistakes/{mistake_id}", tags=["learner-mistakes"],
              dependencies=[Depends(require_cookie_owned_learner_request)])
def update_mistake(learner_id: uuid.UUID, mistake_id: uuid.UUID,
                   payload: ReviewStatus, db: Session = Depends(get_db)):
    write_enabled()
    learner_or_404(db, learner_id)
    require_premium(db, learner_id)
    row = db.scalar(select(m.LearnerMistake).where(
        m.LearnerMistake.id == mistake_id, m.LearnerMistake.learner_id == learner_id
    ))
    if row is None: raise HTTPException(404, "Review item not found")
    row.status = payload.status
    db.commit()
    return {"id": str(row.id), "status": row.status}
