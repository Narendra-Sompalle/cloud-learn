"""Exam catalog and learner practice-test workflows."""

from datetime import datetime, timezone
import random
import uuid

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import func, select
from sqlalchemy.orm import Session, selectinload

from app import models as m
from app.api.dependencies import learner_or_404, require_owned_learner_request, write_enabled
from app.database.session import get_db
from app.core.config import settings
from app.services.challenge_practice import public_question
from app.services.exam_sessions import lock_exam_session, save_exam_checkpoint, start_exam_session, submission_payload
from app.services.subscriptions import premium_expiry, require_premium
from app.services.practice_bank import _questions_for_set, _published_sets_for_exam, _valid_question_options, _valid_yes_no_question, _valid_structured_question
from app.schemas.practice_tests import (
    ExamResponse,
    PracticeTestAnswerResult,
    PracticeTestQuestionResponse,
    PracticeTestStartRequest,
    PracticeTestStartResponse,
    PracticeTestSubmitRequest,
    PracticeTestSubmitResponse,
    PracticeTestHistoryItem,
    PracticeTestReviewResponse,
)

router = APIRouter()


def _exam_course_is_available(db: Session, exam: m.CertificationExam) -> bool:
    """Hide credential-owned practice exams when their in-app course is unpublished."""
    if not exam.catalog_key.startswith("credential-"):
        return True
    try:
        credential_id = uuid.UUID(exam.catalog_key.removeprefix("credential-"))
    except ValueError:
        return True
    if db.get(m.Credential, credential_id) is None:
        return False
    return db.scalar(
        select(m.PathCredential.path_id)
        .join(m.CertificationPath, m.CertificationPath.id == m.PathCredential.path_id)
        .where(
            m.PathCredential.credential_id == credential_id,
            m.CertificationPath.is_published.is_(True),
        )
        .limit(1)
    ) is not None


@router.get("/api/v1/exams", tags=["practice-tests"], response_model=list[ExamResponse])
def list_exams(provider_id: str | None = None, db: Session = Depends(get_db)):
    query = select(m.CertificationExam)
    if provider_id:
        query = query.where(m.CertificationExam.provider_id == provider_id)
    rows = db.scalars(
        query.order_by(m.CertificationExam.provider_id, m.CertificationExam.name)
    ).all()
    result = []
    for exam in rows:
        # Older onboarding deletes could leave the exam catalog row behind.
        # Hide those certificate-owned exams once their credential is gone,
        # while keeping provider-curated exams in the catalog.
        if exam.catalog_key.startswith("credential-"):
            try:
                owner_id = uuid.UUID(exam.catalog_key.removeprefix("credential-"))
            except ValueError:
                owner_id = None
            if owner_id is not None and db.get(m.Credential, owner_id) is None:
                continue
        if not _exam_course_is_available(db, exam):
            continue
        question_sets = db.scalars(
            select(m.ExamQuestionSet)
            .where(
                m.ExamQuestionSet.exam_id == exam.id,
                m.ExamQuestionSet.status == "published",
            )
            .order_by(m.ExamQuestionSet.version.desc())
        ).all()
        latest = question_sets[0] if question_sets else None
        question_count = db.scalar(
            select(func.count(m.ExamQuestion.id)).where(
                m.ExamQuestion.question_set_id == latest.id,
                m.ExamQuestion.status == "published",
            )
        ) if latest else 0
        has_questions = bool(
            question_count
        )
        result.append(
            {
                "id": exam.id,
                "provider_id": exam.provider_id,
                "provider_name": exam.provider.name,
                "exam_code": exam.exam_code,
                "catalog_key": exam.catalog_key,
                "name": exam.name,
                "level": exam.level,
                "availability": exam.availability,
                "question_bank_available": has_questions,
                "question_count": question_count,
                "question_bank_source": latest.source if has_questions else None,
            }
        )
    return result


@router.get("/api/v1/exams/{exam_id}/question-bank", tags=["practice-tests"])
def get_exam_question_bank(
    exam_id: uuid.UUID,
    limit: int = Query(100, ge=1, le=200),
    offset: int = Query(0, ge=0),
    db: Session = Depends(get_db),
):
    """Return renderable published content, never the answer key."""
    exam = db.get(m.CertificationExam, exam_id)
    if exam is None:
        raise HTTPException(404, "Exam not found")
    if not _exam_course_is_available(db, exam):
        raise HTTPException(404, "The learning course for this practice test is not currently available")
    question_set = db.scalar(
        select(m.ExamQuestionSet)
        .where(m.ExamQuestionSet.exam_id == exam_id, m.ExamQuestionSet.status == "published")
        .order_by(m.ExamQuestionSet.version.desc())
    )
    if question_set is None:
        return {"exam_id": exam_id, "question_set_id": None, "version": None, "items": [], "pagination": {"limit": limit, "offset": offset, "total": 0}}
    base = select(m.ExamQuestion).where(
        m.ExamQuestion.question_set_id == question_set.id,
        m.ExamQuestion.status == "published",
    )
    total = len(db.scalars(base).all())
    questions = db.scalars(base.order_by(m.ExamQuestion.position).limit(limit).offset(offset)).all()
    items = []
    for question in questions:
        options = db.scalars(select(m.ExamQuestionOption).where(
            m.ExamQuestionOption.question_id == question.id
        ).order_by(m.ExamQuestionOption.position)).all()
        items.append({
            "id": question.id,
            "position": question.position,
            "question_type": question.question_type,
            "prompt": question.prompt,
            "instructions": question.instructions,
            "note": question.note,
            "concept": question.concept,
            "difficulty": question.difficulty,
            "content": public_question({"content": question.content_json or {}}, redact_answer_metadata=True)["content"],
            "options": [{"id": option.id, "label": option.option_text, "choice_label": chr(ord("A") + option.position), "position": option.position} for option in options],
            "source": {"document": question.source_document, "page": question.source_page, "question_number": question.source_question_number},
        })
    return {"exam_id": exam_id, "question_set_id": question_set.id, "version": question_set.version,
            "items": items, "pagination": {"limit": limit, "offset": offset, "total": total}}

def _choose_question_bank(
    db: Session,
    payload: PracticeTestStartRequest,
    learner_id: uuid.UUID,
):
    if payload.mode == "exam":
        exam = db.get(m.CertificationExam, payload.exam_id)
        if not exam:
            raise HTTPException(404, "Exam not found")
        if not _exam_course_is_available(db, exam):
            raise HTTPException(404, "The learning course for this practice test is not currently available")
        if exam.availability != "available":
            raise HTTPException(422, "This exam is not currently available")
        candidate_sets = _published_sets_for_exam(db, exam.id)
        candidates = [
            (question_set, _questions_for_set(db, question_set.id))
            for question_set in candidate_sets
        ]
    else:
        path = db.get(m.CertificationPath, payload.learning_path_id)
        if not path or not path.is_published:
            raise HTTPException(404, "Learning path not found")
        enrollment = db.get(m.LearnerPath, (learner_id, path.id))
        if enrollment is None:
            raise HTTPException(422, "Learner has not started this learning path")
        mastered_topic_ids = set(
            db.scalars(
                select(m.TopicProgress.topic_id)
                .join(
                    m.PathTopic,
                    (m.PathTopic.path_id == m.TopicProgress.path_id)
                    & (m.PathTopic.topic_id == m.TopicProgress.topic_id),
                )
                .where(
                    m.TopicProgress.learner_id == learner_id,
                    m.TopicProgress.path_id == path.id,
                    m.TopicProgress.status == "mastered",
                )
            ).all()
        )
        if not mastered_topic_ids:
            raise HTTPException(422, "Master at least one topic before starting a learning test")
        candidate_sets = db.scalars(
            select(m.ExamQuestionSet)
            .join(m.CertificationExam, m.CertificationExam.id == m.ExamQuestionSet.exam_id)
            .where(
                m.CertificationExam.provider_id == path.provider_id,
                m.CertificationExam.availability == "available",
                m.ExamQuestionSet.status == "published",
            )
            .order_by(m.ExamQuestionSet.version.desc())
        ).all()
        candidate_sets = [
            question_set for question_set in candidate_sets
            if (exam := db.get(m.CertificationExam, question_set.exam_id)) is not None
            and _exam_course_is_available(db, exam)
        ]
        candidates = [
            (
                question_set,
                _questions_for_set(db, question_set.id, mastered_topic_ids),
            )
            for question_set in candidate_sets
        ]

    if not candidates:
        raise HTTPException(422, "No published question bank is available")
    requested_end = payload.question_offset + payload.question_count
    eligible = [
        candidate for candidate in candidates
        if len(candidate[1]) >= (requested_end if payload.mode == "exam" else payload.question_count)
    ]
    if not eligible:
        available = max(len(questions) for _, questions in candidates)
        raise HTTPException(
            422,
            f"Only {available} eligible questions are available for this test",
        )
    # Prefer the most recent set that can satisfy the requested test length.
    question_set, questions = eligible[0]
    if payload.mode == "exam":
        # Exam subtests must map to stable, non-overlapping ranges in the published bank.
        selected = questions[payload.question_offset:requested_end]
    else:
        selected = random.SystemRandom().sample(questions, payload.question_count)
    return question_set, selected


@router.post(
    "/api/v1/learners/{learner_id}/practice-tests",
    tags=["practice-tests"],
    status_code=201,
    response_model=PracticeTestStartResponse,
    dependencies=[Depends(require_owned_learner_request)],
)
def start_practice_test(
    learner_id: uuid.UUID,
    payload: PracticeTestStartRequest,
    db: Session = Depends(get_db),
):
    write_enabled()
    learner_or_404(db, learner_id)
    question_set, selected = _choose_question_bank(db, payload, learner_id)
    if payload.learning_path_id:
        enrollment = db.get(m.LearnerPath, (learner_id, payload.learning_path_id))
        if enrollment:
            enrollment.last_activity_at = datetime.now(timezone.utc)
    attempt = m.PracticeTestAttempt(
        learner_id=learner_id,
        mode=payload.mode,
        learning_path_id=payload.learning_path_id,
        exam_id=payload.exam_id,
        question_set_id=question_set.id,
        total_questions=len(selected),
    )
    db.add(attempt)
    db.flush()
    if payload.supervised:
        start_exam_session(db, "practice", attempt)

    response_questions = []
    for position, (question, options) in enumerate(selected):
        public = public_question({"content": question.content_json or {},
            "question_html": (question.content_json or {}).get("question_html")}, redact_answer_metadata=True)
        correct_options = [option for option in options if option.is_correct]
        option_snapshot = [
            {"id": str(option.id), "text": option.option_text} for option in options
        ]
        html_answer_key = question.answer_key_json.get("html") if question.content_json and question.content_json.get("question_html") else None
        db.add(
            m.PracticeTestAttemptAnswer(
                attempt_id=attempt.id,
                question_set_id=question_set.id,
                question_id=question.id,
                answer_snapshot={
                    "position": position,
                    "test_question_offset": payload.question_offset,
                    "pass_threshold": settings.pass_percent,
                    "prompt": question.prompt,
                    "concept": question.concept,
                    "difficulty": question.difficulty,
                    "options": option_snapshot,
                    **({"correct_option_id": str(correct_options[0].id)} if correct_options else {}),
                    "correct_option_ids": [str(option.id) for option in correct_options],
                    **({"html_answer_key": html_answer_key} if html_answer_key is not None else {}),
                    **({"structured_answer_key": question.answer_key_json} if question.question_type in {"yes_no_statements", "dropdown", "hotspot", "drag_drop_match", "drag_drop_workflow"} else {}),
                    "question_html": (question.content_json or {}).get("question_html"),
                    "explanation": question.explanation,
                    "question_type": question.question_type,
                    "instructions": question.instructions,
                    "note": question.note,
                    "content": question.content_json or {},
                    "source_page": question.source_page,
                },
            )
        )
        response_questions.append(
            PracticeTestQuestionResponse(
                id=question.id,
                source_question_number=question.source_question_number,
                source_page=question.source_page,
                question_type=question.question_type,
                prompt=question.prompt,
                instructions=question.instructions,
                note=question.note,
                content=public["content"],
                question_html=public["question_html"],
                concept=question.concept,
                difficulty=question.difficulty,
                options=[
                    {"id": option.id, "text": option.option_text, "label": chr(ord("A") + option.position)}
                    for option in options
                ],
            )
        )

    db.commit()
    return PracticeTestStartResponse(
        id=attempt.id,
        mode=attempt.mode,
        status="in_progress",
        question_set_id=question_set.id,
        total_questions=len(selected),
        questions=response_questions,
    )


def _submission_response(attempt: m.PracticeTestAttempt, answers, *, review: bool, summary: bool = True):
    completed_at = attempt.completed_at
    if completed_at is not None and completed_at.tzinfo is None:
        completed_at = completed_at.replace(tzinfo=timezone.utc)
    return PracticeTestSubmitResponse(
        attempt_id=attempt.id,
        mode=attempt.mode,
        status="completed",
        score=attempt.score if summary else None,
        total_questions=attempt.total_questions,
        completed_at=completed_at,
        passed=attempt.score * 100 >= attempt.total_questions * _pass_threshold(answers) if summary else None,
        pass_threshold=_pass_threshold(answers),
        review_available=review,
        summary_available=summary,
        answers=[
            PracticeTestAnswerResult(
                question_id=answer.question_id,
                is_correct=bool(answer.is_correct),
                selected_option_ids=answer.answer_snapshot.get("selected_option_ids", [answer.selected_option_id] if answer.selected_option_id else []),
                response=answer.answer_snapshot.get("submitted_response"),
                correct_option_ids=answer.answer_snapshot.get("correct_option_ids", [answer.answer_snapshot["correct_option_id"]] if answer.answer_snapshot.get("correct_option_id") else []),
                correct_response=(
                    answer.answer_snapshot.get("html_answer_key")
                    if answer.answer_snapshot.get("html_answer_key") is not None
                    else answer.answer_snapshot.get("structured_answer_key", {}).get("responses")
                ),
                explanation=answer.answer_snapshot.get("explanation", ""),
            )
            for answer in sorted(
                answers,
                key=lambda answer: answer.answer_snapshot.get("position", 0),
            )
        ] if review else [],
    )


def _pass_threshold(answers):
    first = min(answers, key=lambda row: row.answer_snapshot.get("position", 0), default=None)
    return int(first.answer_snapshot.get("pass_threshold", settings.pass_percent)) if first else settings.pass_percent


@router.get(
    "/api/v1/learners/{learner_id}/practice-tests",
    tags=["practice-tests"], response_model=list[PracticeTestHistoryItem],
    dependencies=[Depends(require_owned_learner_request)],
)
def list_practice_attempts(
    learner_id: uuid.UUID, exam_id: uuid.UUID | None = None,
    limit: int = Query(100, ge=1, le=200), offset: int = Query(0, ge=0),
    db: Session = Depends(get_db),
):
    learner_or_404(db, learner_id)
    require_premium(db, learner_id)
    query = select(m.PracticeTestAttempt).where(
        m.PracticeTestAttempt.learner_id == learner_id,
        m.PracticeTestAttempt.status == "completed",
    ).options(selectinload(m.PracticeTestAttempt.answers))
    if exam_id is not None:
        query = query.where(m.PracticeTestAttempt.exam_id == exam_id)
    attempts = db.scalars(query.order_by(m.PracticeTestAttempt.completed_at.desc(), m.PracticeTestAttempt.id.desc()).limit(limit).offset(offset)).all()
    bank_positions = {}
    results = []
    for attempt in attempts:
        answers = sorted(attempt.answers, key=lambda row: row.answer_snapshot.get("position", 0))
        snapshot = answers[0].answer_snapshot if answers else {}
        question_offset = snapshot.get("test_question_offset")
        # Earlier attempts already hold exact question IDs. Infer their original
        # subtest from that bank's order without modifying any historical rows.
        if question_offset is None:
            if attempt.question_set_id not in bank_positions:
                ids = db.scalars(select(m.ExamQuestion.id).where(m.ExamQuestion.question_set_id == attempt.question_set_id).order_by(m.ExamQuestion.position)).all()
                bank_positions[attempt.question_set_id] = {key: index for index, key in enumerate(ids)}
            question_offset = bank_positions[attempt.question_set_id].get(answers[0].question_id, 0) if answers else 0
        response = _submission_response(attempt, answers, review=False)
        results.append(PracticeTestHistoryItem(
            id=attempt.id, exam_id=attempt.exam_id, mode=attempt.mode,
            question_set_id=attempt.question_set_id, question_offset=question_offset,
            score=attempt.score, total_questions=attempt.total_questions,
            score_percentage=round(attempt.score / attempt.total_questions * 100, 1),
            passed=response.passed, pass_threshold=response.pass_threshold,
            completed_at=response.completed_at,
        ))
    return results


@router.get(
    "/api/v1/learners/{learner_id}/practice-tests/{attempt_id}",
    tags=["practice-tests"], response_model=PracticeTestReviewResponse,
    dependencies=[Depends(require_owned_learner_request)],
)
def get_practice_attempt(learner_id: uuid.UUID, attempt_id: uuid.UUID, db: Session = Depends(get_db)):
    require_premium(db, learner_id)
    attempt = db.scalar(select(m.PracticeTestAttempt).where(
        m.PracticeTestAttempt.id == attempt_id,
        m.PracticeTestAttempt.learner_id == learner_id,
        m.PracticeTestAttempt.status == "completed",
    ).options(selectinload(m.PracticeTestAttempt.answers)))
    if attempt is None:
        raise HTTPException(404, "Completed practice test attempt not found")
    answers = sorted(attempt.answers, key=lambda row: row.answer_snapshot.get("position", 0))
    questions = []
    for answer in answers:
        snapshot = answer.answer_snapshot
        questions.append(PracticeTestQuestionResponse(
            id=answer.question_id, prompt=snapshot.get("prompt", "Question unavailable"),
            question_type=snapshot.get("question_type", "single_choice"),
            concept=snapshot.get("concept") or "General",
            difficulty=snapshot.get("difficulty") or "medium",
            instructions=snapshot.get("instructions"), note=snapshot.get("note"),
            content=snapshot.get("content") or {}, question_html=snapshot.get("question_html"),
            source_page=snapshot.get("source_page"), options=snapshot.get("options", []),
        ))
    return PracticeTestReviewResponse(
        id=attempt.id, mode=attempt.mode, status="completed",
        question_set_id=attempt.question_set_id, total_questions=attempt.total_questions,
        questions=questions, result=_submission_response(attempt, answers, review=True),
    )


@router.put("/api/v1/practice-tests/{attempt_id}/checkpoint", tags=["practice-tests"],
            dependencies=[Depends(require_owned_learner_request)])
def checkpoint_practice_test(attempt_id: uuid.UUID, payload: PracticeTestSubmitRequest,
                             db: Session = Depends(get_db)):
    write_enabled()
    return save_exam_checkpoint(db, "practice", attempt_id, payload, m.PracticeTestAttemptAnswer)


@router.post(
    "/api/v1/practice-tests/{attempt_id}/submit",
    tags=["practice-tests"],
    response_model=PracticeTestSubmitResponse,
    dependencies=[Depends(require_owned_learner_request)],
)
def submit_practice_test(
    attempt_id: uuid.UUID,
    payload: PracticeTestSubmitRequest,
    learner_id: uuid.UUID | None = Query(default=None),
    db: Session = Depends(get_db),
):
    write_enabled()
    exam_session = lock_exam_session(db, "practice", attempt_id)
    attempt = db.scalar(select(m.PracticeTestAttempt).where(
        m.PracticeTestAttempt.id == attempt_id).with_for_update())
    if attempt is None or (
        learner_id is not None and attempt.learner_id != learner_id
    ):
        raise HTTPException(404, "Practice test attempt not found")
    # The ownership dependency resolves the stored attempt when the caller
    # omits learner_id. Explicit IDs must also match the stored owner.
    learner_id = attempt.learner_id
    payload = submission_payload(exam_session, payload)
    premium = premium_expiry(db, learner_id) is not None
    submitted = {
        item.question_id: ({"response": item.response} if item.response is not None else
            [item.selected_option_id] if item.selected_option_id is not None
            else item.selected_option_ids
        )
        for item in payload.answers
    }
    answer_rows = db.scalars(
        select(m.PracticeTestAttemptAnswer)
        .where(m.PracticeTestAttemptAnswer.attempt_id == attempt.id)
        .order_by(m.PracticeTestAttemptAnswer.created_at)
    ).all()
    expected_ids = {answer.question_id for answer in answer_rows}
    if not set(submitted).issubset(expected_ids):
        raise HTTPException(422, "An answer refers to a question outside this test")

    if attempt.status == "completed":
        persisted = {
            answer.question_id: ({"response": answer.answer_snapshot.get("submitted_response")} if "submitted_response" in answer.answer_snapshot else [
                uuid.UUID(item)
                for item in answer.answer_snapshot.get(
                    "selected_option_ids", [str(answer.selected_option_id)] if answer.selected_option_id else []
                )
            ])
            for answer in answer_rows
            if answer.answer_snapshot.get("submitted_response") is not None or "selected_option_ids" in answer.answer_snapshot or answer.selected_option_id
        }
        if submitted != persisted and not (exam_session and exam_session.auto_submitted):
            raise HTTPException(409, "This practice test has already been submitted")
        return _submission_response(attempt, answer_rows, review=premium, summary=premium)
    if attempt.status != "in_progress":
        raise HTTPException(409, "This practice test cannot be submitted")

    score = 0
    for answer in answer_rows:
        selection = submitted.get(answer.question_id)
        if selection is None:
            answer.is_correct = False
            answer.answer_snapshot = {
                **answer.answer_snapshot,
                "submitted_response": None,
            }
            continue
        if isinstance(selection, dict) and "response" in selection:
            answer.answer_snapshot = {
                **answer.answer_snapshot,
                "submitted_response": selection["response"],
            }
        elif isinstance(selection, list):
            answer.answer_snapshot = {
                **answer.answer_snapshot,
                "selected_option_ids": [str(item) for item in selection],
            }
        if answer.answer_snapshot.get("html_answer_key") is not None:
            if not isinstance(selection, dict) or "response" not in selection:
                answer.is_correct = False
                continue
            selected_response = selection["response"]
            if selected_response is None:
                answer.is_correct = False
                continue
            expected_response = answer.answer_snapshot["html_answer_key"]
            def canonical(value):
                if isinstance(value, dict):
                    return {str(key): canonical(item) for key, item in sorted(value.items())}
                if isinstance(value, list):
                    return sorted((canonical(item) for item in value), key=lambda item: str(item))
                if isinstance(value, str):
                    return value.strip()
                return value
            answer.is_correct = canonical(selected_response) == canonical(expected_response)
            answer.answer_snapshot = {**answer.answer_snapshot, "submitted_response": selected_response}
            score += int(answer.is_correct)
            continue
        if answer.answer_snapshot.get("question_type") == "yes_no_statements":
            if not isinstance(selection, dict) or "response" not in selection or not isinstance(selection["response"], dict):
                answer.is_correct = False
                continue
            selected_response = {
                str(key): str(value).strip().lower()
                for key, value in selection["response"].items()
            }
            expected_response = answer.answer_snapshot.get("structured_answer_key", {}).get("responses", {})
            statement_ids = {
                str(statement["id"])
                for statement in answer.answer_snapshot.get("content", {}).get("statements", [])
            }
            if (not statement_ids or set(selected_response) != statement_ids
                    or any(value not in {"yes", "no"} for value in selected_response.values())):
                answer.is_correct = False
                continue
            answer.is_correct = selected_response == {
                str(key): str(value).strip().lower()
                for key, value in expected_response.items()
            }
            answer.answer_snapshot = {**answer.answer_snapshot, "submitted_response": selected_response}
            score += int(answer.is_correct)
            continue
        if answer.answer_snapshot.get("question_type") in {"dropdown", "hotspot", "drag_drop_match", "drag_drop_workflow"}:
            if not isinstance(selection, dict) or not isinstance(selection.get("response"), dict):
                answer.is_correct = False
                continue
            selected_response = {str(key): str(value).strip() for key, value in selection["response"].items()}
            expected_response = answer.answer_snapshot.get("structured_answer_key", {}).get("responses", {})
            if not expected_response or set(selected_response) != set(expected_response):
                answer.is_correct = False
                continue
            if answer.answer_snapshot.get("question_type") in {"drag_drop_match", "drag_drop_workflow"}:
                item_ids = {
                    str(item.get("id", ""))
                    for item in answer.answer_snapshot.get("content", {}).get("items", answer.answer_snapshot.get("content", {}).get("modules", []))
                    if isinstance(item, dict)
                }
                if any(value not in item_ids for value in selected_response.values()):
                    answer.is_correct = False
                    continue
            if answer.answer_snapshot.get("question_type") == "dropdown":
                response_options = {
                    str(row.get("id", "")): {str(option.get("id", "")) for option in row.get("options", []) if isinstance(option, dict)}
                    for row in answer.answer_snapshot.get("content", {}).get("responses", [])
                    if isinstance(row, dict)
                }
                if any(value not in response_options.get(key, set()) for key, value in selected_response.items()):
                    answer.is_correct = False
                    continue
            answer.is_correct = selected_response == {
                str(key): str(value).strip()
                for key, value in expected_response.items()
            }
            answer.answer_snapshot = {**answer.answer_snapshot, "submitted_response": selected_response}
            score += int(answer.is_correct)
            continue
        selected_option_ids = selection if isinstance(selection, list) else []
        allowed_option_ids = {
            uuid.UUID(option["id"])
            for option in answer.answer_snapshot.get("options", [])
        }
        if any(option_id not in allowed_option_ids for option_id in selected_option_ids):
            raise HTTPException(422, "Option does not belong to its question")
        if not selected_option_ids:
            answer.is_correct = False
            continue
        correct_option_ids = {
            uuid.UUID(option_id)
            for option_id in answer.answer_snapshot.get(
                "correct_option_ids", [answer.answer_snapshot.get("correct_option_id")]
            )
            if option_id
        }
        is_multi = answer.answer_snapshot.get("question_type") == "multiple_select"
        if not is_multi and len(selected_option_ids) != 1:
            answer.is_correct = False
            continue
        answer.selected_option_id = selected_option_ids[0]
        answer.answer_snapshot = {
            **answer.answer_snapshot,
            "selected_option_ids": [str(item) for item in selected_option_ids],
        }
        answer.is_correct = set(selected_option_ids) == correct_option_ids
        score += int(answer.is_correct)

    attempt.score = score
    attempt.status = "completed"
    attempt.completed_at = datetime.now(timezone.utc)
    if attempt.learning_path_id:
        enrollment = db.get(m.LearnerPath, (learner_id, attempt.learning_path_id))
        if enrollment:
            enrollment.last_activity_at = attempt.completed_at
    if attempt.mode == "learning":
        label = "Completed learning practice test"
    else:
        exam = db.get(m.CertificationExam, attempt.exam_id)
        label = f"Completed {exam.name}" if exam else "Completed exam practice test"
    db.add(
        m.LearningActivity(
            learner_id=learner_id,
            path_id=attempt.learning_path_id,
            event_type="practice_test_completed",
            label=label,
        )
    )
    if exam_session:
        exam_session.closed = True
        exam_session.answers = []
    db.commit()
    return _submission_response(attempt, answer_rows, review=premium,
                                summary=premium or attempt.total_questions > 1)
