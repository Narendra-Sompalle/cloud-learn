"""Course final exams and persistent certificate endpoints."""

from datetime import datetime, timezone
import random
import re
import uuid

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import Response
from sqlalchemy import select
from sqlalchemy.orm import Session

from app import models as m
from app.api.dependencies import (
    learner_or_404, require_cookie_owned_learner_request, write_enabled,
)
from app.core.config import settings
from app.database.session import get_db
from app.infrastructure.storage import get_storage
from app.services.exam_sessions import lock_exam_session, save_exam_checkpoint, start_exam_session, submission_payload
from app.services.subscriptions import premium_expiry
from app.services.certificates import (
    add_calendar_year,
    certificate_pdf as _certificate_pdf,
    certificate_validity_status,
    select_next_active_path,
)
from app.schemas.final_exams import (
    CertificateDetail, CertificateSummary, FinalExamAnswerResult,
    FinalExamQuestion, FinalExamStartRequest, FinalExamStartResponse,
    FinalExamSubmitRequest, FinalExamSubmitResponse, CertificateVerification,
)

router = APIRouter()


@router.post("/api/v1/learners/{learner_id}/paths/{path_id}/completion",
             tags=["certificates"], response_model=CertificateSummary,
             dependencies=[Depends(require_cookie_owned_learner_request)])
def claim_course_completion(learner_id: uuid.UUID, path_id: str, db: Session = Depends(get_db)):
    from app.services.course_completion import complete_course
    write_enabled()
    learner_or_404(db, learner_id)
    certificate = complete_course(db, learner_id, path_id)
    if certificate is None:
        raise HTTPException(422, "Pass all required topic quizzes to receive your course certificate")
    db.commit()
    return _certificate_summary(certificate)


def _aware_utc(value: datetime) -> datetime:
    return value.replace(tzinfo=timezone.utc) if value.tzinfo is None else value


def _required_topic_ids(db: Session, path_id: str) -> set[str]:
    return set(db.scalars(select(m.PathTopic.topic_id).where(
        m.PathTopic.path_id == path_id, m.PathTopic.is_required.is_(True)
    )).all())


def _eligible_questions(db: Session, question_set_id, required_ids):
    questions = db.scalars(select(m.ExamQuestion).where(
        m.ExamQuestion.question_set_id == question_set_id,
        m.ExamQuestion.topic_id.in_(required_ids),
    ).order_by(m.ExamQuestion.position)).all() if required_ids else []
    eligible = []
    for question in questions:
        options = db.scalars(select(m.ExamQuestionOption).where(
            m.ExamQuestionOption.question_id == question.id
        ).order_by(m.ExamQuestionOption.position)).all()
        if len(options) >= 2 and sum(bool(x.is_correct) for x in options) == 1:
            eligible.append((question, options))
    return eligible


def _certificate_summary(cert):
    return CertificateSummary(
        id=cert.id, path_id=cert.path_id,
        certificate_number=cert.certificate_number,
        course_title=cert.course_title_snapshot,
        provider_name=cert.provider_name_snapshot,
        learner_display_name=cert.learner_name_snapshot, score=cert.score,
        total_questions=cert.total_questions,
        score_percentage=float(cert.score_percentage), issued_at=_aware_utc(cert.issued_at),
        expires_at=_aware_utc(cert.expires_at),
        download_url=f"/api/v1/learners/{cert.learner_id}/certificates/{cert.id}/download",
        status=cert.status,
        validity_status=certificate_validity_status(cert),
        completion_source=cert.completion_source,
    )


def _certificate_detail(cert):
    return CertificateDetail(
        **_certificate_summary(cert).model_dump(),
        course_version=cert.course_version,
        final_exam_attempt_id=cert.final_exam_attempt_id,
        pass_threshold=cert.pass_threshold,
    )


def _response(attempt, answer_rows, cert, active_path_id=None, *, review: bool, summary: bool):
    when = attempt.completed_at
    if when and when.tzinfo is None:
        when = when.replace(tzinfo=timezone.utc)
    return FinalExamSubmitResponse(
        attempt_id=attempt.id, status=attempt.status, score=attempt.score if summary else None,
        total_questions=attempt.total_questions, completed_at=when,
        pass_threshold=attempt.pass_threshold, passed=bool(attempt.passed) if summary else None,
        certificate=_certificate_summary(cert) if cert and summary else None,
        active_path_id=active_path_id,
        review_available=review, summary_available=summary,
        answers=[FinalExamAnswerResult(
            question_id=a.question_id, selected_option_id=a.selected_option_id,
            is_correct=bool(a.is_correct),
            correct_option_id=uuid.UUID(a.answer_snapshot["correct_option_id"]),
            explanation=a.answer_snapshot["explanation"],
        ) for a in sorted(answer_rows, key=lambda x: x.answer_snapshot.get("position", 0))] if review else [],
    )


@router.post("/api/v1/learners/{learner_id}/paths/{path_id}/final-exam",
            tags=["final-exams"], status_code=201, response_model=FinalExamStartResponse,
            dependencies=[Depends(require_cookie_owned_learner_request)])
def start_final_exam(learner_id: uuid.UUID, path_id: str,
                     payload: FinalExamStartRequest, db: Session = Depends(get_db)):
    write_enabled()
    learner_or_404(db, learner_id)
    path = db.get(m.CertificationPath, path_id)
    if not path or not path.is_published:
        raise HTTPException(404, "Course not found")
    enrollment = db.get(m.LearnerPath, (learner_id, path_id))
    if enrollment is None:
        raise HTTPException(422, "Learner is not enrolled in this course")
    enrollment.last_activity_at = datetime.now(timezone.utc)
    required_ids = _required_topic_ids(db, path_id)
    if not required_ids:
        raise HTTPException(422, "Course has no required topics")
    mastered = set(db.scalars(select(m.TopicProgress.topic_id).where(
        m.TopicProgress.learner_id == learner_id,
        m.TopicProgress.path_id == path_id,
        m.TopicProgress.status == "mastered",
        m.TopicProgress.topic_id.in_(required_ids),
    )).all())
    if mastered != required_ids:
        raise HTTPException(422, "Master all required course topics before taking the final exam")

    banks = db.scalars(select(m.PathFinalExamBank).where(
        m.PathFinalExamBank.path_id == path_id,
        m.PathFinalExamBank.status == "published",
    ).order_by(m.PathFinalExamBank.version.desc())).all()
    choices = []
    for bank in banks:
        question_set = db.get(m.ExamQuestionSet, bank.question_set_id)
        if question_set is None or question_set.status != "published":
            continue
        choices.append((bank, _eligible_questions(db, bank.question_set_id, required_ids)))
    chosen = next(((bank, qs) for bank, qs in choices if len(qs) >= payload.question_count), None)
    if not chosen:
        raise HTTPException(422, "No published course final-exam bank has enough eligible questions")
    bank, candidates = chosen
    selected = random.SystemRandom().sample(candidates, payload.question_count)
    attempt = m.CourseFinalExamAttempt(
        learner_id=learner_id, path_id=path_id, bank_id=bank.id,
        question_set_id=bank.question_set_id, total_questions=len(selected),
        pass_threshold=settings.final_exam_pass_percent,
    )
    db.add(attempt)
    db.flush()
    if payload.supervised:
        start_exam_session(db, "final", attempt)
    questions = []
    for position, (question, options) in enumerate(selected):
        correct = next(option for option in options if option.is_correct)
        option_data = [{"id": str(option.id), "text": option.option_text} for option in options]
        db.add(m.CourseFinalExamAnswer(
            attempt_id=attempt.id, question_set_id=bank.question_set_id,
            question_id=question.id,
            answer_snapshot={"position": position, "prompt": question.prompt,
                "concept": question.concept, "difficulty": question.difficulty,
                "options": option_data, "correct_option_id": str(correct.id),
                "explanation": question.explanation},
        ))
        questions.append(FinalExamQuestion(
            id=question.id, prompt=question.prompt, concept=question.concept,
            difficulty=question.difficulty,
            options=[{"id": option.id, "text": option.option_text} for option in options],
        ))
    db.commit()
    return FinalExamStartResponse(attempt_id=attempt.id, path_id=path_id,
        status="in_progress", total_questions=len(questions), questions=questions)


@router.put("/api/v1/final-exams/{attempt_id}/checkpoint", tags=["final-exams"],
            dependencies=[Depends(require_cookie_owned_learner_request)])
def checkpoint_final_exam(attempt_id: uuid.UUID, payload: FinalExamSubmitRequest,
                          db: Session = Depends(get_db)):
    write_enabled()
    return save_exam_checkpoint(db, "final", attempt_id, payload, m.CourseFinalExamAnswer)


@router.post("/api/v1/final-exams/{attempt_id}/submit", tags=["final-exams"],
            response_model=FinalExamSubmitResponse,
            dependencies=[Depends(require_cookie_owned_learner_request)])
def submit_final_exam(attempt_id: uuid.UUID, payload: FinalExamSubmitRequest,
                      db: Session = Depends(get_db)):
    write_enabled()
    exam_session = lock_exam_session(db, "final", attempt_id)
    attempt = db.scalar(select(m.CourseFinalExamAttempt).where(
        m.CourseFinalExamAttempt.id == attempt_id
    ).with_for_update())
    if not attempt:
        raise HTTPException(404, "Final-exam attempt not found")
    payload = submission_payload(exam_session, payload)
    premium = premium_expiry(db, attempt.learner_id) is not None
    rows = db.scalars(select(m.CourseFinalExamAnswer).where(
        m.CourseFinalExamAnswer.attempt_id == attempt.id
    ).order_by(m.CourseFinalExamAnswer.created_at)).all()
    submitted = {item.question_id: item.selected_option_id for item in payload.answers}
    expected_ids = {row.question_id for row in rows}
    if not set(submitted).issubset(expected_ids):
        raise HTTPException(422, "An answer refers to a question outside this exam")
    if attempt.status == "completed":
        if not (exam_session and exam_session.auto_submitted) and any(
            submitted.get(row.question_id) != row.selected_option_id for row in rows
        ):
            raise HTTPException(409, "This final exam has already been submitted")
        cert = db.scalar(select(m.LearnerCertificate).where(
            m.LearnerCertificate.learner_id == attempt.learner_id,
            m.LearnerCertificate.path_id == attempt.path_id,
            m.LearnerCertificate.bank_id == attempt.bank_id,
        )) if attempt.passed else None
        active_path_id = db.scalar(select(m.LearnerPath.path_id).where(
            m.LearnerPath.learner_id == attempt.learner_id,
            m.LearnerPath.is_active.is_(True),
        ))
        return _response(attempt, rows, cert, active_path_id, review=premium, summary=premium)
    if attempt.status != "in_progress":
        raise HTTPException(409, "This final exam cannot be submitted")

    score = 0
    for row in rows:
        selected = submitted.get(row.question_id)
        if selected is None:
            row.selected_option_id = None
            row.is_correct = None
            continue
        allowed = {uuid.UUID(item["id"]) for item in row.answer_snapshot["options"]}
        if selected not in allowed:
            raise HTTPException(422, "Selected option does not belong to its question")
        row.selected_option_id = selected
        row.is_correct = str(selected) == row.answer_snapshot["correct_option_id"]
        score += int(row.is_correct)
    passed = score * 100 >= attempt.total_questions * attempt.pass_threshold
    if passed:
        required_ids = _required_topic_ids(db, attempt.path_id)
        mastered_ids = set(db.scalars(select(m.TopicProgress.topic_id).where(
            m.TopicProgress.learner_id == attempt.learner_id,
            m.TopicProgress.path_id == attempt.path_id,
            m.TopicProgress.status == "mastered",
            m.TopicProgress.topic_id.in_(required_ids),
        )).all()) if required_ids else set()
        if not required_ids or mastered_ids != required_ids:
            raise HTTPException(422, "Master all required course topics before certificate issuance")
    attempt.score = score
    attempt.passed = score * 100 >= attempt.total_questions * attempt.pass_threshold
    attempt.status = "completed"
    attempt.completed_at = datetime.now(timezone.utc)
    enrollment = db.get(m.LearnerPath, (attempt.learner_id, attempt.path_id))
    if enrollment is not None:
        enrollment.last_activity_at = attempt.completed_at
    cert = None
    key = None
    if attempt.passed:
        if enrollment is not None:
            enrollment.completed_at = attempt.completed_at
            enrollment.status = "completed"
            enrollment.last_activity_at = attempt.completed_at
        bank = db.scalar(select(m.PathFinalExamBank).where(
            m.PathFinalExamBank.id == attempt.bank_id
        ).with_for_update())
        cert = db.scalar(select(m.LearnerCertificate).where(
            m.LearnerCertificate.learner_id == attempt.learner_id,
            m.LearnerCertificate.path_id == attempt.path_id,
            m.LearnerCertificate.bank_id == attempt.bank_id,
        ))
        if cert is None:
            learner = db.get(m.Learner, attempt.learner_id)
            path = db.get(m.CertificationPath, attempt.path_id)
            provider = db.get(m.Provider, path.provider_id)
            issued_at = datetime.now(timezone.utc)
            cert = m.LearnerCertificate(
                learner_id=attempt.learner_id, path_id=attempt.path_id,
                bank_id=bank.id, final_exam_attempt_id=attempt.id,
                course_version=bank.version,
                learner_name_snapshot=learner.display_name or "Learner",
                course_title_snapshot=path.name, provider_name_snapshot=provider.name,
                score=score, total_questions=attempt.total_questions,
                score_percentage=round(score * 100 / attempt.total_questions, 2),
                pass_threshold=attempt.pass_threshold,
                certificate_number=f"CP-{uuid.uuid4().hex[:16].upper()}",
                storage_key=f"certificates/{attempt.learner_id}/{uuid.uuid4()}.pdf",
                issued_at=issued_at,
                expires_at=add_calendar_year(issued_at),
            )
            db.add(cert)
            db.flush()
            key = cert.storage_key
            cert.public_url = get_storage().put(key, _certificate_pdf(cert), "application/pdf")
        db.add(m.LearningActivity(
            learner_id=attempt.learner_id, path_id=attempt.path_id,
            event_type="course_final_exam_completed",
            label=f"Completed final exam for {cert.course_title_snapshot if cert else db.get(m.CertificationPath, attempt.path_id).name}",
        ))
        active_path_id = select_next_active_path(db, attempt.learner_id)
    else:
        active_path_id = db.scalar(select(m.LearnerPath.path_id).where(
            m.LearnerPath.learner_id == attempt.learner_id,
            m.LearnerPath.is_active.is_(True),
        ))
    if exam_session:
        exam_session.closed = True
        exam_session.answers = []
    try:
        db.commit()
    except Exception:
        db.rollback()
        if key:
            get_storage().delete(key)
        raise
    return _response(attempt, rows, cert, active_path_id, review=premium,
                     summary=premium or attempt.total_questions > 1)


@router.get("/api/v1/learners/{learner_id}/certificates", tags=["certificates"],
            response_model=list[CertificateSummary],
            dependencies=[Depends(require_cookie_owned_learner_request)])
def list_certificates(learner_id: uuid.UUID, db: Session = Depends(get_db)):
    learner_or_404(db, learner_id)
    certs = db.scalars(select(m.LearnerCertificate).where(
        m.LearnerCertificate.learner_id == learner_id,
    ).order_by(m.LearnerCertificate.issued_at.desc())).all()
    return [_certificate_summary(cert) for cert in certs]


@router.get("/api/v1/learners/{learner_id}/certificates/{certificate_id}",
            tags=["certificates"], response_model=CertificateDetail,
            dependencies=[Depends(require_cookie_owned_learner_request)])
def get_certificate(learner_id: uuid.UUID, certificate_id: uuid.UUID,
                    db: Session = Depends(get_db)):
    learner_or_404(db, learner_id)
    cert = db.scalar(select(m.LearnerCertificate).where(
        m.LearnerCertificate.id == certificate_id,
        m.LearnerCertificate.learner_id == learner_id,
    ))
    if not cert:
        raise HTTPException(404, "Certificate not found")
    return _certificate_detail(cert)


@router.get("/api/v1/learners/{learner_id}/certificates/{certificate_id}/download",
            tags=["certificates"],
            dependencies=[Depends(require_cookie_owned_learner_request)])
def download_certificate(learner_id: uuid.UUID, certificate_id: uuid.UUID,
                         db: Session = Depends(get_db)):
    cert = db.scalar(select(m.LearnerCertificate).where(
        m.LearnerCertificate.id == certificate_id,
        m.LearnerCertificate.learner_id == learner_id,
    ))
    if not cert:
        raise HTTPException(404, "Certificate not found")
    if cert.status == "revoked":
        raise HTTPException(410, "Certificate has been revoked")
    safe_number = re.sub(r"[^A-Za-z0-9_-]", "", cert.certificate_number)
    return Response(_certificate_pdf(cert), media_type="application/pdf", headers={
        "Content-Disposition": f'attachment; filename="{safe_number}.pdf"',
        "Cache-Control": "no-store", "X-Certificate-Status": cert.status,
        "X-Certificate-Validity-Status": certificate_validity_status(cert),
        "X-Certificate-Expires-At": cert.expires_at.isoformat(),
    })


@router.get("/api/v1/learners/{learner_id}/certificates/{certificate_id}/image.png",
            tags=["certificates"], dependencies=[Depends(require_cookie_owned_learner_request)])
def certificate_image(learner_id: uuid.UUID, certificate_id: uuid.UUID,
                      include_name: bool = Query(True), db: Session = Depends(get_db)):
    from app.services.certificate_artwork import artwork_png, certificate_values
    cert = db.scalar(select(m.LearnerCertificate).where(
        m.LearnerCertificate.id == certificate_id, m.LearnerCertificate.learner_id == learner_id))
    if cert is None:
        raise HTTPException(404, "Certificate not found")
    if cert.status == "revoked":
        raise HTTPException(410, "Certificate has been revoked")
    return Response(artwork_png(certificate_values(cert, include_name)), media_type="image/png",
                    headers={"Cache-Control": "no-store"})


@router.get("/api/v1/certificates/{certificate_number}/verify",
            tags=["certificates"], response_model=CertificateVerification)
def verify_certificate(certificate_number: str, db: Session = Depends(get_db)):
    cert = db.scalar(select(m.LearnerCertificate).where(
        m.LearnerCertificate.certificate_number == certificate_number,
    ))
    if cert is None:
        raise HTTPException(404, "Certificate not found")
    status = certificate_validity_status(cert)
    return CertificateVerification(
        certificate_number=cert.certificate_number,
        course_title=cert.course_title_snapshot,
        provider_name=cert.provider_name_snapshot,
        learner_display_name=cert.learner_name_snapshot,
        issued_at=_aware_utc(cert.issued_at),
        expires_at=_aware_utc(cert.expires_at),
        validity_status=status,
    )
