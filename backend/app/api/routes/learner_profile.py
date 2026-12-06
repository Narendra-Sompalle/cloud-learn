"""Profile study planning, resume, course feedback, sharing, help and support APIs."""
import hashlib
from html import escape
import secrets
import uuid
from datetime import date, datetime, time, timezone
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import HTMLResponse, Response
from pydantic import Field, field_validator, model_validator
from sqlalchemy import select
from sqlalchemy.orm import Session

from app import models as m
from app.services.topic_access import require_topic_unlocked
from app.api.dependencies import learner_or_404, page, require_cookie_owned_learner_request, write_enabled
from app.database.session import get_db
from app.core.config import settings
from app.services.certificates import certificate_validity_status
from app.services.subscriptions import premium_expiry
from app.schemas.common import RequestModel

router = APIRouter()


owned = [Depends(require_cookie_owned_learner_request)]


class StudyGoalIn(RequestModel):
    weekly_minutes: int = Field(ge=1, le=10080)
    timezone: str = Field(min_length=1, max_length=80)
    reminders_enabled: bool = False
    reminder_time: time | None = None
    reminder_channel: str | None = Field(default=None, max_length=40)

    @field_validator("timezone")
    @classmethod
    def valid_timezone(cls, value):
        try: ZoneInfo(value)
        except (ZoneInfoNotFoundError, ValueError): raise ValueError("Unknown IANA timezone")
        return value

    @model_validator(mode="after")
    def reminder_consistency(self):
        if self.reminders_enabled and self.reminder_time is None:
            raise ValueError("reminder_time is required when reminders are enabled")
        if self.reminder_channel not in (None, "email", "push", "in_app"):
            raise ValueError("reminder_channel must be email, push, or in_app")
        return self


class StudyPlanIn(RequestModel):
    path_id: str = Field(min_length=1, max_length=100)
    target_date: date
    weekly_minutes: int = Field(ge=1, le=10080)
    available_days: list[int] = Field(min_length=1, max_length=7)
    focus_topic_ids: list[str] = Field(default_factory=list, max_length=100)

    @field_validator("available_days")
    @classmethod
    def valid_days(cls, value):
        if any(day < 0 or day > 6 for day in value) or len(set(value)) != len(value):
            raise ValueError("available_days must be unique weekday numbers from 0 to 6")
        return sorted(value)

    @field_validator("focus_topic_ids")
    @classmethod
    def unique_focus_topics(cls, value):
        if len(value) != len(set(value)):
            raise ValueError("focus_topic_ids must be unique")
        return value


class ResumeAnswerIn(RequestModel):
    question_id: uuid.UUID
    selected_option_id: uuid.UUID


class ResumeIn(RequestModel):
    path_id: str = Field(min_length=1, max_length=100)
    topic_id: str = Field(min_length=1, max_length=100)
    activity_type: str
    quiz_id: uuid.UUID | None = None
    attempt_id: uuid.UUID | None = None
    question_index: int | None = Field(default=None, ge=0)
    saved_answers: list[ResumeAnswerIn] = Field(default_factory=list, max_length=100)
    state: str = "in_progress"

    @model_validator(mode="after")
    def valid_activity(self):
        if self.activity_type not in {"lesson", "quiz", "practice_test", "final_exam"}:
            raise ValueError("Unsupported activity_type")
        if self.state not in {"in_progress", "submitted", "abandoned"}:
            raise ValueError("Invalid resume state")
        if self.activity_type == "quiz" and self.quiz_id is None:
            raise ValueError("quiz_id is required for quiz resume")
        if self.activity_type == "quiz" and self.question_index is None:
            self.question_index = 0
        if self.activity_type == "quiz" and self.question_index is None:
            self.question_index = 0
        ids = [answer.question_id for answer in self.saved_answers]
        if len(ids) != len(set(ids)):
            raise ValueError("saved_answers must not contain duplicate questions")
        return self


class FeedbackIn(RequestModel):
    target_type: str
    target_id: str = Field(min_length=1, max_length=100)
    rating: int = Field(ge=1, le=5)
    comment: str | None = Field(default=None, max_length=4000)

    @field_validator("target_type")
    @classmethod
    def valid_target(cls, value):
        if value not in {"course", "exam"}:
            raise ValueError("target_type must be course or exam")
        return value


class ProgressShareIn(RequestModel):
    certificate_id: uuid.UUID
    fields: dict[str, bool]
    expires_at: datetime | None = None

    @model_validator(mode="after")
    def valid_fields(self):
        allowed = {"certificate_number", "course_title", "provider_name", "learner_display_name", "score", "issued_at", "expires_at"}
        if not self.fields or set(self.fields) - allowed:
            raise ValueError("fields must select supported certificate card fields")
        if not any(self.fields.values()):
            raise ValueError("At least one share field must be enabled")
        if self.expires_at is not None and self.expires_at.tzinfo is None:
            raise ValueError("expires_at must include a timezone")
        return self


class TicketIn(RequestModel):
    category: str = Field(min_length=1, max_length=40)
    subject: str = Field(min_length=1, max_length=200)
    message: str = Field(min_length=1, max_length=10000)

    @field_validator("category")
    @classmethod
    def valid_category(cls, value):
        if value not in {"account", "billing", "course", "technical", "privacy", "copyright", "other"}:
            raise ValueError("Unsupported support category")
        return value


def _goal(row):
    if row is None:
        return {"weekly_minutes": 300, "timezone": "UTC", "reminders_enabled": False, "reminder_time": None, "reminder_channel": None}
    return {"weekly_minutes": row.weekly_minutes, "timezone": row.timezone,
            "reminders_enabled": row.reminders_enabled,
            "reminder_time": row.reminder_time.isoformat(timespec="minutes") if row.reminder_time else None,
            "reminder_channel": row.reminder_channel}


def _saved_answers(value):
    return [{"question_id": str(answer.question_id), "selected_option_id": str(answer.selected_option_id)} for answer in value]


@router.get("/api/v1/learners/{learner_id}/study-goal", dependencies=owned, tags=["learner profile"])
def get_study_goal(learner_id: uuid.UUID, db: Session = Depends(get_db)):
    learner_or_404(db, learner_id)
    return _goal(db.get(m.LearnerStudyGoal, learner_id))


@router.put("/api/v1/learners/{learner_id}/study-goal", dependencies=owned, tags=["learner profile"])
def put_study_goal(learner_id: uuid.UUID, payload: StudyGoalIn, db: Session = Depends(get_db)):
    write_enabled(); learner_or_404(db, learner_id)
    row = db.get(m.LearnerStudyGoal, learner_id)
    if row is None:
        row = m.LearnerStudyGoal(learner_id=learner_id); db.add(row)
    for key, value in payload.model_dump().items(): setattr(row, key, value)
    db.commit(); db.refresh(row)
    return _goal(row)


@router.get("/api/v1/learners/{learner_id}/study-plan", dependencies=owned, tags=["learner profile"])
def get_study_plan(learner_id: uuid.UUID, db: Session = Depends(get_db)):
    learner_or_404(db, learner_id)
    row = db.scalar(select(m.LearnerStudyPlan).where(m.LearnerStudyPlan.learner_id == learner_id))
    if row is None: return None
    return {"id": row.id, "path_id": row.path_id, "target_date": row.target_date,
            "weekly_minutes": row.weekly_minutes, "available_days": row.available_days,
            "items": row.items, "created_at": row.created_at, "updated_at": row.updated_at}


@router.put("/api/v1/learners/{learner_id}/study-plan", dependencies=owned, tags=["learner profile"])
def put_study_plan(learner_id: uuid.UUID, payload: StudyPlanIn, db: Session = Depends(get_db)):
    write_enabled(); learner_or_404(db, learner_id)
    path = db.get(m.CertificationPath, payload.path_id)
    if path is None or not path.is_published: raise HTTPException(422, "path_id must reference a published learning path")
    goal = db.get(m.LearnerStudyGoal, learner_id)
    try: today = datetime.now(ZoneInfo(goal.timezone if goal else "UTC")).date()
    except ZoneInfoNotFoundError: today = datetime.now(timezone.utc).date()
    if payload.target_date <= today: raise HTTPException(422, "target_date must be in the future")
    linked = db.execute(select(m.PathTopic, m.Topic).join(m.Topic, m.Topic.id == m.PathTopic.topic_id)
                        .where(m.PathTopic.path_id == path.id).order_by(m.PathTopic.position)).all()
    if not linked: raise HTTPException(422, "The path has no linked topics to schedule")
    linked_topic_ids = {topic.id for _link, topic in linked}
    if not set(payload.focus_topic_ids).issubset(linked_topic_ids): raise HTTPException(422, "focus_topic_ids must belong to path_id")
    if payload.focus_topic_ids:
        focus_order = {topic_id: index for index, topic_id in enumerate(payload.focus_topic_ids)}
        linked.sort(key=lambda pair: (0, focus_order[pair[1].id]) if pair[1].id in focus_order else (1, pair[0].position))
    progress = {x.topic_id: x.status for x in db.scalars(select(m.TopicProgress).where(
        m.TopicProgress.learner_id == learner_id, m.TopicProgress.path_id == path.id)).all()}
    dates = []
    cursor = today
    while cursor <= payload.target_date:
        if cursor.weekday() in payload.available_days: dates.append(cursor)
        from datetime import timedelta
        cursor += timedelta(days=1)
    if len(dates) < len(linked): raise HTTPException(422, "The selected available days do not provide enough study dates before target_date")
    items = [{"topic_id": topic.id, "title": topic.title, "date": dates[index].isoformat(),
              "estimated_minutes": topic.duration_minutes, "status": progress.get(topic.id, "not_started")}
             for index, (_link, topic) in enumerate(linked)]
    row = db.scalar(select(m.LearnerStudyPlan).where(m.LearnerStudyPlan.learner_id == learner_id))
    if row is None:
        row = m.LearnerStudyPlan(learner_id=learner_id, path_id=path.id, target_date=payload.target_date,
                                weekly_minutes=payload.weekly_minutes, available_days=payload.available_days, items=items)
        db.add(row)
    else:
        row.path_id=path.id; row.target_date=payload.target_date; row.weekly_minutes=payload.weekly_minutes
        row.available_days=payload.available_days; row.items=items
    db.commit(); db.refresh(row)
    return {"id": row.id, "path_id": row.path_id, "target_date": row.target_date,
            "weekly_minutes": row.weekly_minutes, "available_days": row.available_days,
            "items": row.items, "created_at": row.created_at, "updated_at": row.updated_at}


@router.get("/api/v1/learners/{learner_id}/resume", dependencies=owned, tags=["learner profile"])
def get_resume(learner_id: uuid.UUID, db: Session = Depends(get_db)):
    learner_or_404(db, learner_id)
    row = db.get(m.LearnerResume, learner_id)
    if row is None: return None
    return {"path_id": row.path_id, "topic_id": row.topic_id, "activity_type": row.activity_type,
            "quiz_id": row.quiz_id, "attempt_id": row.attempt_id, "question_index": row.question_index,
            "saved_answers": row.saved_answers if row.state != "submitted" or premium_expiry(db, learner_id) else [],
            "state": row.state, "updated_at": row.updated_at}


@router.put("/api/v1/learners/{learner_id}/resume", dependencies=owned, tags=["learner profile"])
def put_resume(learner_id: uuid.UUID, payload: ResumeIn, db: Session = Depends(get_db)):
    write_enabled(); learner_or_404(db, learner_id)
    path = db.get(m.CertificationPath, payload.path_id)
    if path is None: raise HTTPException(404, "Path not found")
    if not db.get(m.PathTopic, (payload.path_id, payload.topic_id)): raise HTTPException(422, "Topic is not part of path_id")
    if payload.activity_type in {"lesson", "quiz"}:
        require_topic_unlocked(db, learner_id, payload.path_id, payload.topic_id)
    if payload.activity_type == "quiz":
        quiz = db.get(m.Quiz, payload.quiz_id)
        if quiz is None or quiz.status != "published" or quiz.topic_id != payload.topic_id:
            raise HTTPException(422, "quiz_id must be a published quiz for topic_id")
        questions = db.scalars(select(m.Question).where(m.Question.quiz_id == quiz.id, m.Question.status == "published").order_by(m.Question.position)).all()
        if payload.question_index is not None and payload.question_index >= len(questions): raise HTTPException(422, "question_index is outside the quiz")
        valid = {q.id: {o.id for o in db.scalars(select(m.QuestionOption).where(m.QuestionOption.question_id == q.id)).all()} for q in questions}
        for answer in payload.saved_answers:
            if answer.question_id not in valid or answer.selected_option_id not in valid[answer.question_id]:
                raise HTTPException(422, "Saved option does not belong to the selected quiz question")
        if payload.attempt_id:
            prior = db.get(m.QuizAttempt, payload.attempt_id)
            if prior: raise HTTPException(409, "attempt_id already refers to a submitted quiz")
    elif payload.quiz_id or payload.attempt_id or payload.question_index is not None or payload.saved_answers:
        raise HTTPException(422, "Quiz resume fields are only valid for quiz activity")
    row = db.get(m.LearnerResume, learner_id)
    if row is None:
        row = m.LearnerResume(learner_id=learner_id, path_id=payload.path_id, topic_id=payload.topic_id,
                              activity_type=payload.activity_type, quiz_id=payload.quiz_id,
                              attempt_id=payload.attempt_id or (uuid.uuid4() if payload.activity_type == "quiz" else None),
                              question_index=payload.question_index, saved_answers=_saved_answers(payload.saved_answers), state=payload.state)
        db.add(row)
    else:
        if row.state in {"submitted", "abandoned"} and payload.state == "in_progress" and payload.attempt_id == row.attempt_id:
            raise HTTPException(409, "Start a new quiz attempt to resume this quiz")
        row.path_id=payload.path_id; row.topic_id=payload.topic_id; row.activity_type=payload.activity_type
        same_active_quiz = payload.activity_type == "quiz" and row.quiz_id == payload.quiz_id and row.state == "in_progress"
        row.quiz_id=payload.quiz_id; row.attempt_id=payload.attempt_id or (row.attempt_id if same_active_quiz else (uuid.uuid4() if payload.activity_type == "quiz" else None))
        row.question_index=payload.question_index; row.saved_answers=_saved_answers(payload.saved_answers); row.state=payload.state
    db.commit(); db.refresh(row)
    return get_resume(learner_id, db)


@router.post("/api/v1/learners/{learner_id}/feedback", dependencies=owned, tags=["learner profile"])
def submit_feedback(learner_id: uuid.UUID, payload: FeedbackIn, db: Session = Depends(get_db)):
    write_enabled(); learner_or_404(db, learner_id)
    if payload.target_type == "course":
        path = db.get(m.CertificationPath, payload.target_id)
        certificate = db.scalar(select(m.LearnerCertificate).where(m.LearnerCertificate.learner_id == learner_id,
            m.LearnerCertificate.path_id == payload.target_id, m.LearnerCertificate.status == "issued"))
        if path is None or certificate is None: raise HTTPException(403, "Course feedback requires a completed course")
    else:
        try: cert_id = uuid.UUID(payload.target_id)
        except ValueError: raise HTTPException(422, "Exam target_id must be the earned certificate ID")
        certificate = db.scalar(select(m.LearnerCertificate).where(m.LearnerCertificate.id == cert_id,
            m.LearnerCertificate.learner_id == learner_id, m.LearnerCertificate.status == "issued"))
        if certificate is None: raise HTTPException(403, "Exam feedback requires a certificate earned by this learner")
        attempt = db.get(m.CourseFinalExamAttempt, certificate.final_exam_attempt_id)
        if attempt is None or not attempt.passed: raise HTTPException(403, "Exam feedback requires a passed exam")
    row = db.scalar(select(m.LearnerFeedback).where(m.LearnerFeedback.learner_id == learner_id,
        m.LearnerFeedback.target_type == payload.target_type, m.LearnerFeedback.target_id == payload.target_id))
    if row is None:
        row = m.LearnerFeedback(learner_id=learner_id, **payload.model_dump()); db.add(row)
    else:
        row.rating=payload.rating; row.comment=payload.comment
    db.commit(); db.refresh(row)
    return {"id": row.id, "target_type": row.target_type, "target_id": row.target_id,
            "rating": row.rating, "comment": row.comment, "created_at": row.created_at, "updated_at": row.updated_at}


@router.post("/api/v1/learners/{learner_id}/progress-shares", status_code=201, dependencies=owned, tags=["learner profile"])
def create_progress_share(learner_id: uuid.UUID, payload: ProgressShareIn, request: Request, db: Session = Depends(get_db)):
    write_enabled(); learner_or_404(db, learner_id)
    certificate = db.scalar(select(m.LearnerCertificate).where(m.LearnerCertificate.id == payload.certificate_id,
        m.LearnerCertificate.learner_id == learner_id, m.LearnerCertificate.status == "issued"))
    if certificate is None: raise HTTPException(404, "Issued certificate not found")
    if payload.expires_at and payload.expires_at <= datetime.now(timezone.utc): raise HTTPException(422, "expires_at must be in the future")
    values = {"certificate_number": certificate.certificate_number, "course_title": certificate.course_title_snapshot,
              "provider_name": certificate.provider_name_snapshot, "learner_display_name": certificate.learner_name_snapshot,
              "score": float(certificate.score_percentage), "issued_at": certificate.issued_at.isoformat(), "expires_at": certificate.expires_at.isoformat()}
    snapshot = {key: values[key] for key, enabled in payload.fields.items() if enabled}
    token = secrets.token_urlsafe(32)
    row = m.ProgressShare(learner_id=learner_id, certificate_id=certificate.id,
        token_hash=hashlib.sha256(token.encode()).hexdigest(), fields=payload.fields, snapshot=snapshot,
        expires_at=payload.expires_at, revoked=False)
    db.add(row); db.commit(); db.refresh(row)
    base = settings.public_certificate_base_url.rstrip("/") or str(request.base_url).rstrip("/")
    url = base + f"/api/v1/public/progress-shares/{token}"
    return {"id": row.id, "url": url, "page_url": f"{url}/card", "expires_at": row.expires_at}


@router.delete("/api/v1/learners/{learner_id}/progress-shares/{share_id}", status_code=204, dependencies=owned, tags=["learner profile"])
def revoke_progress_share(learner_id: uuid.UUID, share_id: uuid.UUID, db: Session = Depends(get_db)):
    row = db.scalar(select(m.ProgressShare).where(m.ProgressShare.id == share_id, m.ProgressShare.learner_id == learner_id))
    if row is None: raise HTTPException(404, "Progress share not found")
    row.revoked = True; db.commit()


@router.get("/api/v1/public/progress-shares/{opaque_token}", tags=["learner profile"])
def read_progress_share(opaque_token: str, db: Session = Depends(get_db)):
    if len(opaque_token) > 200: raise HTTPException(404, "Progress share not found")
    digest = hashlib.sha256(opaque_token.encode()).hexdigest()
    row = db.scalar(select(m.ProgressShare).where(m.ProgressShare.token_hash == digest))
    expires_at = row.expires_at if row else None
    if expires_at and expires_at.tzinfo is None:
        expires_at = expires_at.replace(tzinfo=timezone.utc)
    if row is None or row.revoked or (expires_at and expires_at <= datetime.now(timezone.utc)):
        raise HTTPException(404, "Progress share not found")
    certificate = db.get(m.LearnerCertificate, row.certificate_id)
    if certificate is None or certificate.status != "issued":
        raise HTTPException(404, "Progress share not found")
    return row.snapshot


def _share_artwork_values(opaque_token, db):
    values = dict(read_progress_share(opaque_token, db))
    row = db.scalar(select(m.ProgressShare).where(
        m.ProgressShare.token_hash == hashlib.sha256(opaque_token.encode()).hexdigest()))
    certificate = db.get(m.LearnerCertificate, row.certificate_id)
    values["completion_source"] = certificate.completion_source
    values["status"] = certificate_validity_status(certificate)
    if "score" in values:
        values["score_detail"] = f"{certificate.score}/{certificate.total_questions}"
    return values


@router.get("/api/v1/public/progress-shares/{opaque_token}/image.png", tags=["learner profile"])
def certificate_share_image(opaque_token: str, db: Session = Depends(get_db)):
    from app.services.certificate_artwork import artwork_png
    return Response(artwork_png(_share_artwork_values(opaque_token, db)), media_type="image/png",
                    headers={"Cache-Control": "no-store", "X-Robots-Tag": "noindex"})


@router.get("/api/v1/public/progress-shares/{opaque_token}/card",
            response_class=HTMLResponse, tags=["learner profile"])
def certificate_share_card(opaque_token: str, db: Session = Depends(get_db), request: Request = None):
    """The same certificate artwork, with an anonymous token-scoped crawler image."""
    snapshot = read_progress_share(opaque_token, db)
    title = escape(str(snapshot.get("course_title", "Course completion")))
    name = escape(str(snapshot.get("learner_display_name", "A Cloudpath learner")))
    base = settings.public_certificate_base_url.rstrip("/") or (str(request.base_url).rstrip("/") if request else "")
    url = escape(base + f"/api/v1/public/progress-shares/{opaque_token}/card", quote=True)
    image = escape(base + f"/api/v1/public/progress-shares/{opaque_token}/image.png", quote=True)
    details = ' · '.join(escape(str(value)) for value in snapshot.values())
    html = f"""<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{title} · Cloudpath certificate</title>
<meta property="og:title" content="{title} · Cloudpath certificate">
<meta property="og:description" content="{name} completed a course on Cloudpath.">
<meta property="og:type" content="website"><meta property="og:url" content="{url}">
<meta property="og:image" content="{image}"><meta property="og:image:type" content="image/png">
<meta property="og:image:width" content="1200"><meta property="og:image:height" content="860">
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:image" content="{image}">
<style>body{{margin:0;padding:clamp(12px,4vw,40px);background:#f3f6fa;color:#233c52;font:15px/1.6 sans-serif}}main{{max-width:1200px;margin:auto}}img{{display:block;width:100%;height:auto}}p{{text-align:center;overflow-wrap:anywhere}}</style></head>
<body><main><img width="1200" height="860" src="{image}" alt="{title} certificate for {name}"><p>{details}</p></main></body></html>"""
    return HTMLResponse(html, headers={"Cache-Control": "no-store", "X-Robots-Tag": "noindex"})


@router.get("/api/v1/help/articles", tags=["help"])
def help_articles(query: str = Query("", max_length=200), limit: int = Query(20, ge=1, le=50), offset: int = Query(0, ge=0), db: Session = Depends(get_db)):
    statement = select(m.BlogPost).where(m.BlogPost.status == "published")
    if query:
        pattern = f"%{query}%"
        statement = statement.where(m.BlogPost.title.ilike(pattern) | m.BlogPost.summary.ilike(pattern) | m.BlogPost.body.ilike(pattern))
    rows = db.scalars(page(statement.order_by(m.BlogPost.published_at.desc()), limit, offset)).all()
    return [{"id": row.id, "title": row.title, "slug": row.slug, "summary": row.summary,
             "body": row.body, "published_at": row.published_at} for row in rows]


def _ticket_response(db, ticket):
    replies = db.scalars(select(m.SupportTicketReply).where(m.SupportTicketReply.ticket_id == ticket.id,
        m.SupportTicketReply.is_internal.is_(False)).order_by(m.SupportTicketReply.created_at)).all()
    return {"id": ticket.id, "category": ticket.category, "subject": ticket.subject,
            "message": ticket.message, "status": ticket.status, "created_at": ticket.created_at,
            "updated_at": ticket.updated_at, "replies": [{"id": reply.id, "body": reply.body,
            "created_at": reply.created_at} for reply in replies]}


@router.get("/api/v1/learners/{learner_id}/support-tickets", dependencies=owned, tags=["support"])
def list_support_tickets(learner_id: uuid.UUID, limit: int = Query(50, ge=1, le=100), offset: int = Query(0, ge=0), db: Session = Depends(get_db)):
    learner_or_404(db, learner_id)
    tickets = db.scalars(page(select(m.SupportTicket).where(m.SupportTicket.learner_id == learner_id).order_by(m.SupportTicket.created_at.desc()), limit, offset)).all()
    return [_ticket_response(db, ticket) for ticket in tickets]


@router.post("/api/v1/learners/{learner_id}/support-tickets", status_code=201, dependencies=owned, tags=["support"])
def create_support_ticket(learner_id: uuid.UUID, payload: TicketIn, db: Session = Depends(get_db)):
    write_enabled(); learner_or_404(db, learner_id)
    ticket = m.SupportTicket(learner_id=learner_id, **payload.model_dump())
    db.add(ticket); db.commit(); db.refresh(ticket)
    return _ticket_response(db, ticket)


@router.get("/api/v1/learners/{learner_id}/support-tickets/{ticket_id}", dependencies=owned, tags=["support"])
def get_support_ticket(learner_id: uuid.UUID, ticket_id: uuid.UUID, db: Session = Depends(get_db)):
    ticket = db.scalar(select(m.SupportTicket).where(m.SupportTicket.id == ticket_id, m.SupportTicket.learner_id == learner_id))
    if ticket is None: raise HTTPException(404, "Support ticket not found")
    return _ticket_response(db, ticket)
