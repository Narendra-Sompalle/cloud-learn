"""Save browser exam answers and submit expired sessions with the standard graders."""
import asyncio
import logging
from datetime import datetime, timedelta, timezone

from fastapi import HTTPException
from sqlalchemy import select

from app.models.exam_sessions import ExamSession
from app.services.subscriptions import as_utc

DISCONNECT_GRACE = timedelta(seconds=45)
logger = logging.getLogger(__name__)


def start_exam_session(db, kind, attempt):
    now = datetime.now(timezone.utc)
    deadline = now + timedelta(minutes=attempt.total_questions)
    db.add(ExamSession(
        kind=kind, attempt_id=attempt.id, learner_id=attempt.learner_id,
        expires_at=min(deadline, now + DISCONNECT_GRACE), deadline_at=deadline,
    ))


def lock_exam_session(db, kind, attempt_id):
    return db.get(ExamSession, (attempt_id, kind), with_for_update=True)


def save_exam_checkpoint(db, kind, attempt_id, payload, answer_model):
    session = lock_exam_session(db, kind, attempt_id)
    if session is None:
        raise HTTPException(404, "Exam session not found")
    now = datetime.now(timezone.utc)
    if session.closed or as_utc(session.expires_at) <= now:
        return {"accepting_answers": False}

    if payload.answers:
        snapshots = dict(db.execute(select(answer_model.question_id, answer_model.answer_snapshot)
            .where(answer_model.attempt_id == attempt_id)).all())
        for answer in payload.answers:
            snapshot = snapshots.get(answer.question_id)
            if snapshot is None:
                raise HTTPException(422, "An answer refers to a question outside this exam")
            selected = [answer.selected_option_id] if answer.selected_option_id else getattr(answer, "selected_option_ids", [])
            allowed = {item["id"] for item in snapshot.get("options", [])}
            if any(str(option) not in allowed for option in selected):
                raise HTTPException(422, "Selected option does not belong to its question")

    session.answers = payload.model_dump(mode="json")["answers"]
    session.expires_at = min(as_utc(session.deadline_at), now + DISCONNECT_GRACE)
    db.commit()
    return {"accepting_answers": True}


def submission_payload(session, payload):
    if session and not session.closed and as_utc(session.expires_at) <= datetime.now(timezone.utc):
        session.auto_submitted = True
        return type(payload).model_validate({"answers": session.answers})
    return payload


def sweep_expired_exams(factory):
    from app.api.routes.final_exams import submit_final_exam
    from app.api.routes.practice_tests import submit_practice_test
    from app.schemas.final_exams import FinalExamSubmitRequest
    from app.schemas.practice_tests import PracticeTestSubmitRequest

    now = datetime.now(timezone.utc)
    with factory() as db:
        candidates = list(db.execute(select(ExamSession.attempt_id, ExamSession.kind)
            .where(ExamSession.closed.is_(False), ExamSession.expires_at <= now)
            .order_by(ExamSession.expires_at).limit(100)).all())

    for attempt_id, kind in candidates:
        with factory() as db:
            session = db.get(ExamSession, (attempt_id, kind), with_for_update={"skip_locked": True})
            if not session or session.closed or as_utc(session.expires_at) > now:
                continue
            try:
                if kind == "final":
                    submit_final_exam(attempt_id, FinalExamSubmitRequest(answers=[]), db)
                else:
                    submit_practice_test(attempt_id, PracticeTestSubmitRequest(answers=[]),
                                         learner_id=session.learner_id, db=db)
            except HTTPException as exc:
                db.rollback()
                if exc.status_code == 404:
                    stale = lock_exam_session(db, kind, attempt_id)
                    if stale:
                        db.delete(stale)
                        db.commit()
                else:
                    logger.exception("Could not submit expired exam %s", attempt_id)
            except Exception:
                db.rollback()
                logger.exception("Could not submit expired exam %s", attempt_id)


async def run_exam_expiry_worker(factory):
    while True:
        try:
            await asyncio.to_thread(sweep_expired_exams, factory)
        except Exception:
            logger.exception("Exam expiry sweep failed")
        await asyncio.sleep(5)
