"""Learner-owned history and versioned review of completed assessments."""
import hashlib
import json
from typing import Literal
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app import models as m
from app.core.config import settings
from app.services.subscriptions import as_utc

AssessmentKind = Literal["quiz", "practice", "final"]
_MODELS = {"quiz": m.QuizAttempt, "practice": m.PracticeTestAttempt, "final": m.CourseFinalExamAttempt}


def _completed(kind: AssessmentKind, learner_id: UUID):
    model = _MODELS[kind]
    query = select(model).where(model.learner_id == learner_id).options(selectinload(model.answers))
    return query if kind == "quiz" else query.where(model.status == "completed")


def _quiz_questions(attempt):
    if attempt.review_snapshot:
        return [{
            **question,
            "selected_response": question["selected_option_id"],
            "correct_response": question["correct_option_id"],
            "is_correct": question["correct"],
        } for question in attempt.review_snapshot.get("questions", [])]

    # Older topic quizzes stored the chosen option and its grade, without an
    # answer-key snapshot. A later edit must not be presented as their old key.
    questions = []
    for answer in sorted(attempt.answers, key=lambda row: row.question.position):
        question = answer.question
        selected = str(answer.selected_option_id) if answer.selected_option_id else None
        questions.append({
            "question_id": str(question.id), "prompt": question.prompt, "concept": question.concept,
            "options": [{"id": str(option.id), "text": option.option_text} for option in question.options],
            "selected_response": selected, "correct_response": None,
            "is_correct": answer.is_correct, "explanation": None, "legacy_question": True,
        })
    return questions


def _exam_questions(attempt):
    questions = []
    for answer in sorted(attempt.answers, key=lambda row: row.answer_snapshot.get("position", 0)):
        snapshot = answer.answer_snapshot
        original_key = snapshot.get("correct_option_id")
        correct = snapshot.get("html_answer_key")
        if correct is None:
            correct = snapshot.get("structured_answer_key", {}).get("responses")
        if correct is None:
            ids = snapshot.get("correct_option_ids") or ([original_key] if original_key else [])
            correct = ids[0] if len(ids) == 1 else ids or None
        selected = snapshot.get("submitted_response")
        if selected is None:
            ids = snapshot.get("selected_option_ids") or ([str(answer.selected_option_id)] if answer.selected_option_id else [])
            selected = ids[0] if len(ids) == 1 else ids or None
        questions.append({
            "question_id": str(answer.question_id), "prompt": snapshot.get("prompt", "Question unavailable"),
            "concept": snapshot.get("concept"), "options": snapshot.get("options", []),
            "question_type": snapshot.get("question_type", "single_choice"),
            "question_html": snapshot.get("question_html"), "content": snapshot.get("content", {}),
            "instructions": snapshot.get("instructions"), "note": snapshot.get("note"),
            "selected_response": selected, "correct_response": correct,
            "is_correct": bool(answer.is_correct), "explanation": snapshot.get("explanation"),
        })
    return questions


def _comparison_key(scope, version, questions):
    if version is None or not questions:
        return None
    stable_keys = ("question_id", "prompt", "options", "correct_response", "question_type",
                   "question_html", "content", "instructions", "note")
    graded_content = [{key: question.get(key) for key in stable_keys}
                      for question in sorted(questions, key=lambda question: question["question_id"])]
    data = json.dumps([scope, str(version), graded_content], sort_keys=True, separators=(",", ":"))
    return hashlib.sha256(data.encode()).hexdigest()


def _view(db, kind, attempt, *, include_questions=False):
    if kind == "quiz":
        snapshot = attempt.review_snapshot or {}
        title = snapshot.get("title") or attempt.quiz.title
        version = snapshot.get("version")
        threshold = snapshot.get("pass_threshold")
        when, passed = attempt.attempted_at, attempt.passed
        questions = _quiz_questions(attempt) if (snapshot or include_questions) else []
        scope = ("quiz", str(attempt.quiz_id))
    else:
        questions = _exam_questions(attempt)
        when = attempt.completed_at
        bank = db.get(m.ExamQuestionSet, attempt.question_set_id)
        if kind == "final":
            path = db.get(m.CertificationPath, attempt.path_id)
            title = f"{path.name if path else 'Course'} · Final exam"
            final_bank = db.get(m.PathFinalExamBank, attempt.bank_id)
            version = final_bank.version if final_bank else None
            scope = ("final", str(attempt.bank_id), str(attempt.question_set_id))
            threshold, passed = attempt.pass_threshold, attempt.passed
        else:
            exam = db.get(m.CertificationExam, attempt.exam_id) if attempt.exam_id else None
            path = db.get(m.CertificationPath, attempt.learning_path_id) if attempt.learning_path_id else None
            title = exam.name if exam else f"{path.name if path else 'Course'} · Practice test"
            first = min(attempt.answers, key=lambda row: row.answer_snapshot.get("position", 0), default=None)
            threshold = int(first.answer_snapshot.get("pass_threshold", settings.pass_percent)) if first else settings.pass_percent
            version = bank.version if bank else None
            scope = ("practice", str(attempt.question_set_id), attempt.mode, attempt.learning_path_id)
            passed = attempt.score * 100 >= attempt.total_questions * threshold
    return {
        "id": str(attempt.id), "kind": kind, "title": title, "version": version,
        "completed_at": as_utc(when), "score": attempt.score, "total": attempt.total_questions,
        "passed": passed, "pass_threshold": threshold,
        "comparison_key": _comparison_key(scope, version, questions),
        **({"questions": questions} if include_questions else {}),
    }


def history(db: Session, learner_id: UUID, kind: AssessmentKind, limit: int, offset: int):
    model = _MODELS[kind]
    date = model.attempted_at if kind == "quiz" else model.completed_at
    attempts = db.scalars(_completed(kind, learner_id).order_by(date.desc(), model.id.desc())
                          .offset(offset).limit(limit + 1)).all()
    return {"items": [_view(db, kind, attempt) for attempt in attempts[:limit]],
            "next_offset": offset + limit if len(attempts) > limit else None}


def review(db: Session, learner_id: UUID, kind: AssessmentKind, attempt_id: UUID):
    attempt = db.scalar(_completed(kind, learner_id).where(_MODELS[kind].id == attempt_id))
    if attempt is None:
        raise HTTPException(404, "Completed assessment not found")
    return _view(db, kind, attempt, include_questions=True)
