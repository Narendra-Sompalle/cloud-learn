import uuid
from fastapi import APIRouter, Body, Depends, HTTPException
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session
from app import models as m
from app.database.session import get_db
from app.api.dependencies import write_enabled
from app.services.auth import get_current_user, require_admin
from app.services.ai_usage import owned_learner
from app.schemas.responses import (
    AIInsufficientSourceResponse,
    AIQuizGenerationResponse,
    AIGenerationRunResponse,
)
from app.schemas.chat import TopicTutorRequest
from app.services.quiz_generation import generate_quiz_for_topic
from app.services.topic_chat import stream_topic_tutor

router = APIRouter()

@router.post(
    "/api/v1/ai/quizzes",
    tags=["ai"],
    status_code=201,
    response_model=AIQuizGenerationResponse,
    responses={422: {"model": AIInsufficientSourceResponse}},
)
async def generate_quiz(topic_id: str, db: Session = Depends(get_db), user: m.CloudpathUser = Depends(require_admin)):
    write_enabled()
    learner = owned_learner(db, user)
    return await generate_quiz_for_topic(db, topic_id, learner)


@router.post(
    "/api/v1/ai/tutor",
    tags=["ai"],
    response_class=StreamingResponse,
    summary="Stream a lesson-grounded tutor response",
    responses={
        200: {"description": "Server-sent events: meta, delta, done, and error."},
        404: {"description": "Course topic not found."},
        422: {"description": "Lesson material is insufficient."},
        503: {"description": "AI generation is disabled or unconfigured."},
    },
)
async def tutor_about_topic(
    payload: TopicTutorRequest,
    db: Session = Depends(get_db),
    user: m.CloudpathUser = Depends(get_current_user),
):
    """Stream answers and explanations for the current course topic."""
    write_enabled()
    learner = owned_learner(db, user)
    events = await stream_topic_tutor(db, payload, learner)
    return StreamingResponse(
        events,
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


@router.get("/api/v1/ai/runs/{run_id}", tags=["ai"], response_model=AIGenerationRunResponse)
def generation_run(run_id: uuid.UUID, db: Session = Depends(get_db), user: m.CloudpathUser = Depends(get_current_user)):
    run = db.get(m.AIGenerationRun, run_id)
    if not run or (run.run_type == "topic_tutor" and
                   (run.input_snapshot or {}).get("learner_id") != str(owned_learner(db, user).id)):
        raise HTTPException(404, "Generation run not found")
    output = run.output_snapshot
    if output is None:
        safe_output = None
    elif run.run_type == "topic_explanation":
        safe_output = {
            "explanation": output.get("explanation"),
            "analogy": output.get("analogy"),
            "example": output.get("example"),
            "key_takeaways": output.get("key_takeaways", []),
        }
    elif run.run_type == "topic_tutor":
        safe_output = {"answer": output.get("answer"), "conversation_id": output.get("conversation_id")}
    else:
        safe_output = {
            "title": output.get("title"),
            "questions": [
                {
                    "kind": q.get("kind"),
                    "prompt": q.get("prompt"),
                    "concept": q.get("concept"),
                    "difficulty": q.get("difficulty"),
                    "options": q.get("options"),
                }
                for q in output.get("questions", [])
            ],
        }
    return {
        "id": str(run.id),
        "topic_id": run.topic_id,
        "status": run.status,
        "error_message": run.error_message,
        "output": safe_output,
        "created_at": run.created_at,
        "finished_at": run.finished_at,
    }
