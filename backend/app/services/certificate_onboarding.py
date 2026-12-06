"""Atomic persistence workflow for the admin certificate onboarding form."""
import hashlib
import json
import re
import uuid
import base64
from datetime import datetime, timezone

from fastapi import HTTPException
from pydantic import ValidationError
from sqlalchemy import delete, func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app import models as m
from app.core.config import settings
from app.infrastructure.storage import get_storage
from app.schemas.onboarding import (
    CertificateOnboardMetadata,
    CertificateOnboardResponse,
    OnboardPdfResult,
    OnboardPracticeResult,
    OnboardQuizResult,
    OnboardLearningTopicResult,
    OnboardTopicResult,
)
from app.services.certificate_onboarding_pdf import extract_pdf_text
from app.services.lesson_html import sanitize_lesson_html
from app.services.roadmap_links import link_roadmap_step
from app.services.practice_question_html import html_has_response_controls, normalize_html_answer_key


def _error(status: int, code: str, message: str, details: dict[str, str]):
    raise HTTPException(status_code=status, detail={
        "code": code, "message": message, "details": details,
    })


def parse_metadata(raw: str) -> CertificateOnboardMetadata:
    try:
        return CertificateOnboardMetadata.model_validate_json(raw)
    except ValidationError as exc:
        details = {}
        for issue in exc.errors():
            key = "metadata." + ".".join(str(part) for part in issue["loc"])
            details[key] = issue["msg"]
        _error(422, "validation_error", "Onboarding metadata is invalid", details)


def _norm(value: str) -> str:
    return " ".join(value.split()).casefold()


def _slug(value: str) -> str:
    value = re.sub(r"[^a-z0-9]+", "-", value.casefold()).strip("-")
    return value[:90].strip("-") or "topic"


def _persist_topic_videos(db: Session, topic: m.Topic, markup: str) -> str:
    """Move validated ZIP video data URLs into topic_media rows and store stable URLs in HTML."""
    db.execute(delete(m.TopicMedia).where(m.TopicMedia.topic_id == topic.id))
    position = 0
    pattern = re.compile(
        r"(?P<prefix>\bsrc\s*=\s*)(?P<quote>['\"])data:video/(?P<format>mp4|webm|ogg);base64,(?P<data>[A-Za-z0-9+/]+={0,2})(?P=quote)",
        re.IGNORECASE,
    )

    def replace(match):
        nonlocal position
        media_id = uuid.uuid4()
        mime_type = f"video/{match.group('format').lower()}"
        video_data = base64.b64decode(match.group("data"), validate=True)
        db.add(m.TopicMedia(
            id=media_id, topic_id=topic.id, mime_type=mime_type,
            content=video_data, position=position,
        ))
        position += 1
        return f"{match.group('prefix')}{match.group('quote')}/api/v1/topic-media/{media_id}{match.group('quote')}"

    return pattern.sub(replace, markup)


def _topic_defaults(source):
    title = source.topic_title.strip()
    summary = source.summary or f"Learning material about {title}."
    example = source.example or f"Review the supplied material and apply the concepts about {title}."
    return {
        "id": _slug(title),
        "slug": _slug(title),
        "title": title,
        "duration_minutes": source.duration_minutes,
        "summary": summary,
        "example": example,
        "simple_explanation": source.simple_explanation or summary,
        "simple_example": source.simple_example or example,
    }


def _options_for_question(db: Session, question: m.Question):
    return db.scalars(select(m.QuestionOption).where(
        m.QuestionOption.question_id == question.id
    ).order_by(m.QuestionOption.position)).all()


def _same_quiz_question(db: Session, question: m.Question, payload) -> bool:
    options = _options_for_question(db, question)
    return (
        question.concept == payload.concept
        and (question.explanation or "") == payload.explanation
        and len(options) == len(payload.options)
        and all(
            option.option_text == source.text.strip()
            and option.is_correct == source.is_correct
            for option, source in zip(options, payload.options)
        )
    )


def _bank_is_same(db: Session, question_set: m.ExamQuestionSet, bank) -> bool:
    questions = db.scalars(select(m.ExamQuestion).where(
        m.ExamQuestion.question_set_id == question_set.id
    ).order_by(m.ExamQuestion.position)).all()
    if len(questions) != len(bank.questions):
        return False
    for stored, requested in zip(questions, bank.questions):
        options = db.scalars(select(m.ExamQuestionOption).where(
            m.ExamQuestionOption.question_id == stored.id
        ).order_by(m.ExamQuestionOption.position)).all()
        requested_answer_ids = (
            [requested.answer_key] if isinstance(requested.answer_key, str)
            else requested.answer_key
        )
        if requested.question_html:
            if (
                stored.question_type != requested.question_type
                or stored.concept != requested.concept.strip()
                or stored.difficulty != requested.difficulty
                or stored.content_json.get("question_html") != requested.question_html
                or stored.answer_key_json.get("html") != requested.answer_key
                or (stored.explanation or "") != (requested.explanation or "")
            ):
                return False
            continue
        if requested.question_type == "dropdown":
            expected_key = requested.answer_key
            if (
                stored.question_type != "dropdown"
                or stored.prompt != requested.prompt.strip()
                or stored.concept != requested.concept.strip()
                or stored.difficulty != requested.difficulty
                or stored.content_json != requested.content
                or stored.answer_key_json != expected_key
                or (stored.explanation or "") != (requested.explanation or "")
                or (stored.instructions or None) != (requested.instructions or None)
                or (stored.note or None) != (requested.note or None)
            ):
                return False
            continue
        if requested.question_type in {"hotspot", "drag_drop_match", "drag_drop_workflow"}:
            expected_responses = requested.answer_key.get("responses", requested.answer_key.get("matches", {}))
            if (
                stored.question_type != requested.question_type
                or stored.prompt != requested.prompt.strip()
                or stored.concept != requested.concept.strip()
                or stored.difficulty != requested.difficulty
                or stored.content_json != requested.content
                or stored.answer_key_json != {"responses": expected_responses}
                or (stored.explanation or "") != (requested.explanation or "")
                or (stored.instructions or None) != (requested.instructions or None)
                or (stored.note or None) != (requested.note or None)
            ):
                return False
            continue
        stored_answer_ids = {o.id for o in options if o.is_correct}
        if (
            stored.prompt != requested.prompt.strip()
            or stored.concept != requested.concept.strip()
            or stored.difficulty != requested.difficulty
            or stored.question_type != requested.question_type
            or stored.source_page != requested.source_page
            or stored.source_question_number != requested.source_question_number
            or (stored.instructions or None) != (requested.instructions or None)
            or (stored.note or None) != (requested.note or None)
            or (stored.explanation or None) != (requested.explanation or None)
            or stored.content_json != requested.content
            or len(options) != len(requested.options)
            or len(stored_answer_ids) != len(requested_answer_ids)
            or not requested_answer_ids
        ):
            return False
        for stored_option, requested_option in zip(options, requested.options):
            if (
                stored_option.option_text != requested_option.label.strip()
                or stored_option.is_correct != (requested_option.id in requested_answer_ids)
            ):
                return False
        if requested.topic_title:
            stored_topic = db.get(m.Topic, stored.topic_id) if stored.topic_id else None
            if stored_topic is None or _norm(stored_topic.title) != _norm(requested.topic_title):
                return False
        elif stored.topic_id is not None:
            return False
    return True


def _canonical_hash(metadata: CertificateOnboardMetadata, files: dict[str, bytes], method: str, credential_id):
    snapshot = {
        "method": method,
        "credential_id": str(credential_id) if credential_id else None,
        "metadata": metadata.model_dump(mode="json"),
        "files": {name: hashlib.sha256(data).hexdigest() for name, data in sorted(files.items())},
    }
    return hashlib.sha256(json.dumps(snapshot, sort_keys=True, separators=(",", ":")).encode()).hexdigest()


def onboard_certificate(
    db: Session,
    metadata: CertificateOnboardMetadata,
    files: dict[str, bytes],
    *,
    method: str,
    credential_id: uuid.UUID | None = None,
    idempotency_key: str | None = None,
) -> CertificateOnboardResponse:
    """Validate first, persist every related record in one transaction, then commit."""
    digest = _canonical_hash(metadata, files, method, credential_id)
    key = idempotency_key.strip() if idempotency_key and idempotency_key.strip() else f"auto:{digest}"
    if len(key) > 160:
        _error(422, "validation_error", "Idempotency key is too long", {"Idempotency-Key": "Must be at most 160 characters"})

    receipt = db.get(m.CertificateOnboardingRequest, key)
    if receipt:
        if receipt.request_hash != digest:
            _error(409, "idempotency_conflict", "Idempotency key was already used for a different request", {"Idempotency-Key": "Use a new key for a changed request"})
        return CertificateOnboardResponse.model_validate(receipt.response_json)

    cert = metadata.certificate
    provider = db.get(m.Provider, cert.provider_id)
    if provider is None:
        _error(422, "validation_error", "Certificate provider does not exist", {"metadata.certificate.provider_id": "Choose an existing provider"})
    selected_journey_step = None
    if metadata.journey_step_id:
        selected_journey_step = db.scalar(
            select(m.CertificationJourneyStep)
            .join(m.CertificationJourney)
            .where(m.CertificationJourneyStep.id == metadata.journey_step_id)
        )
        normalize = lambda value: "".join(char for char in (value or "").casefold() if char.isalnum())
        if selected_journey_step is None or selected_journey_step.journey.provider_id != cert.provider_id:
            _error(422, "validation_error", "Selected roadmap certification is not available for this provider", {"metadata.journey_step_id": "Choose a certification from this provider's roadmap"})
        same_step_code = bool(cert.code) and normalize(selected_journey_step.exam) == normalize(cert.code)
        same_step_name = normalize(selected_journey_step.name) == normalize(cert.name)
        if not (same_step_code or same_step_name):
            _error(422, "validation_error", "Certificate details do not match the selected roadmap certification", {"metadata.journey_step_id": "Choose the matching roadmap certification"})
    category = db.scalar(select(m.CredentialCategory).where(
        m.CredentialCategory.provider_id == cert.provider_id,
        m.CredentialCategory.area == cert.area,
        m.CredentialCategory.level == cert.level,
    ))
    current_credential = db.get(m.Credential, credential_id) if credential_id else None
    if credential_id and current_credential is None:
        raise HTTPException(404, "Certificate not found")
    if current_credential is not None and current_credential.category.provider_id != cert.provider_id:
        _error(422, "validation_error", "Certificate provider cannot be changed", {"metadata.certificate.provider_id": "Provider does not match the certificate being edited"})
    replace_related_content = bool(current_credential and metadata.replace_related_content)
    if method == "POST" and category:
        duplicate_query = select(m.Credential.id).where(
            m.Credential.category_id == category.id,
            m.Credential.code == cert.code if cert.code else m.Credential.name == cert.name,
        )
        if db.scalar(duplicate_query.limit(1)):
            _error(409, "duplicate_certificate", "This certificate already exists", {"metadata.certificate.code": "Edit the existing certificate instead of creating a duplicate"})

    prerequisite = None
    if metadata.prerequisite_credential_id:
        prerequisite = db.get(m.Credential, metadata.prerequisite_credential_id)
        if prerequisite is None:
            _error(422, "validation_error", "Prerequisite certificate does not exist", {"metadata.prerequisite_credential_id": "Choose an existing certificate"})
        if current_credential and prerequisite.id == current_credential.id:
            _error(422, "validation_error", "A certificate cannot require itself", {"metadata.prerequisite_credential_id": "Choose a different certificate"})

    course_path = db.get(m.CertificationPath, metadata.course_path_id) if metadata.course_path_id else None
    if course_path is None and current_credential is not None:
        existing_path_link = db.scalar(
            select(m.PathCredential)
            .where(m.PathCredential.credential_id == current_credential.id)
            .order_by(m.PathCredential.position)
            .limit(1)
        )
        if existing_path_link is not None:
            course_path = db.get(m.CertificationPath, existing_path_link.path_id)
    if metadata.course_path_id and course_path is None:
        _error(422, "validation_error", "Course path does not exist", {"metadata.course_path_id": "Choose an existing course path"})
    if course_path and course_path.provider_id != cert.provider_id:
        _error(422, "validation_error", "Course path provider does not match certificate provider", {"metadata.course_path_id": "Choose a course from the same provider"})
    if replace_related_content and course_path:
        path_credential_ids = set(db.scalars(select(m.PathCredential.credential_id).where(
            m.PathCredential.path_id == course_path.id
        )).all())
        if path_credential_ids - {current_credential.id}:
            _error(409, "shared_path_replace_conflict", "This certificate shares its learning path with other certificates", {
                "metadata.course_path_id": "ZIP replacement is available only when this certificate owns the learning path",
            })

    file_names = {
        source.file_part for source in [*metadata.pdf_sources, *metadata.learning_topics]
    }
    if metadata.cover_image_file_part:
        file_names.add(metadata.cover_image_file_part)
    if set(files) != file_names:
        extra = sorted(set(files) - file_names)
        details = {}
        for index, source in enumerate(metadata.learning_topics):
            if source.file_part not in files:
                details[f"metadata.learning_topics.{index}.file_part"] = "Required .html file part is missing"
        for index, source in enumerate(metadata.pdf_sources):
            if source.file_part not in files:
                details[f"metadata.pdf_sources.{index}.file_part"] = "Required PDF file part is missing"
        for name in extra:
            details[f"files.{name}"] = "File part is not referenced by metadata"
        _error(422, "validation_error", "Uploaded file parts do not match metadata", details)

    extracted: dict[str, str] = {}
    for source in metadata.pdf_sources:
        try:
            extracted[source.file_part] = extract_pdf_text(files[source.file_part])
        except ValueError as exc:
            _error(422, "validation_error", "Could not extract PDF text", {f"metadata.pdf_sources.{source.file_part}": str(exc)})

    lesson_markup: dict[str, str] = {}
    for index, source in enumerate(metadata.learning_topics):
        try:
            lesson_markup[source.file_part] = sanitize_lesson_html(
                files[source.file_part], max_bytes=settings.max_certificate_onboarding_bytes
            )
        except ValueError as exc:
            _error(
                422, "validation_error", "Could not process HTML lesson",
                {f"metadata.learning_topics.{index}.file_part": str(exc)},
            )

    # Resolve existing topics and validate all quiz/practice references before any writes.
    title_specs: dict[str, object] = {}
    for source in metadata.learning_topics:
        title_specs.setdefault(_norm(source.topic_title), source)
    for source in metadata.pdf_sources:
        title_specs.setdefault(_norm(source.topic_title), source)
    requested_titles = set(title_specs)
    # Exam-bank questions belong to the exam as a whole; only lesson quiz
    # questions resolve to learning topics.
    all_referenced_titles = {
        _norm(question.topic_title) for question in metadata.quiz_questions
    }
    if metadata.practice_bank:
        all_referenced_titles.update(
            _norm(question.topic_title) for question in metadata.practice_bank.questions
            if question.topic_title and question.topic_title.strip()
        )
    lookup_titles = requested_titles | all_referenced_titles
    topics_found = db.scalars(select(m.Topic).where(
        func.lower(m.Topic.title).in_(lookup_titles)
    )).all() if lookup_titles else []
    topic_map = {}
    for topic in topics_found:
        key_title = _norm(topic.title)
        if key_title in topic_map and topic_map[key_title].id != topic.id:
            _error(409, "ambiguous_topic", "Topic title is ambiguous", {"metadata.pdf_sources": f"Multiple topics are named {topic.title!r}"})
        topic_map[key_title] = topic
    for index, source in enumerate(metadata.learning_topics):
        if not source.topic_id:
            continue
        topic = db.get(m.Topic, source.topic_id)
        if topic is None:
            _error(422, "validation_error", "Learning topic does not exist", {
                f"metadata.learning_topics.{index}.topic_id": "Choose an existing topic or omit its ID to create one",
            })
        topic_map[_norm(source.topic_title)] = topic

    missing_titles = all_referenced_titles - set(topic_map) - requested_titles
    if missing_titles:
        _error(422, "validation_error", "A referenced topic could not be resolved", {"metadata.quiz_questions.topic_title": ", ".join(sorted(missing_titles))})

    quiz_by_id = {}
    for index, question in enumerate(metadata.quiz_questions):
        if question.quiz_id is None:
            continue
        quiz = db.get(m.Quiz, question.quiz_id)
        field = f"metadata.quiz_questions.{index}.quiz_id"
        if quiz is None:
            _error(422, "validation_error", "Quiz does not exist", {field: "Choose an existing quiz"})
        topic_key = _norm(question.topic_title)
        topic = topic_map.get(topic_key)
        expected_topic_id = topic.id if topic else (
            _topic_defaults(title_specs[topic_key])["id"] if topic_key in title_specs else None
        )
        if expected_topic_id is None or quiz.topic_id != expected_topic_id:
            _error(422, "validation_error", "Quiz does not belong to the specified topic", {field: "Select a quiz for the resolved topic"})
        quiz_by_id[question.quiz_id] = quiz

    bank_exam = None
    if metadata.practice_bank and metadata.practice_bank.exam_id:
        bank_exam = db.get(m.CertificationExam, metadata.practice_bank.exam_id)
        if bank_exam is None:
            _error(422, "validation_error", "Practice exam does not exist", {"metadata.practice_bank.exam_id": "Choose an existing exam"})
        if bank_exam.provider_id != cert.provider_id:
            _error(422, "validation_error", "Practice exam provider does not match certificate", {"metadata.practice_bank.exam_id": "Choose an exam from the same provider"})
        if cert.code and bank_exam.exam_code and bank_exam.exam_code.casefold() != cert.code.casefold():
            _error(422, "validation_error", "Practice exam code does not match certificate", {"metadata.practice_bank.exam_id": "Choose the certificate's exam"})
    elif metadata.practice_bank and cert.code:
        bank_exam = db.scalar(select(m.CertificationExam).where(
            m.CertificationExam.provider_id == cert.provider_id,
            m.CertificationExam.exam_code == cert.code,
        ))
    elif replace_related_content:
        bank_exam = db.scalar(select(m.CertificationExam).where(
            m.CertificationExam.provider_id == cert.provider_id,
            m.CertificationExam.exam_code == cert.code,
        )) if cert.code else None
        if bank_exam is None:
            bank_exam = db.scalar(select(m.CertificationExam).where(
                m.CertificationExam.catalog_key == f"credential-{current_credential.id}"
            ))

    if replace_related_content and metadata.practice_bank and bank_exam:
        latest_version = db.scalar(select(func.max(m.ExamQuestionSet.version)).where(
            m.ExamQuestionSet.exam_id == bank_exam.id
        )) or 0
        metadata.practice_bank.version = max(metadata.practice_bank.version, latest_version + 1)

    for index, question in enumerate(metadata.quiz_questions):
        existing = db.scalar(select(m.Question).where(
            m.Question.quiz_id == question.quiz_id,
            func.lower(m.Question.prompt) == question.prompt.strip().casefold(),
        ))
        if existing and not _same_quiz_question(db, existing, question):
            attempt_exists = db.scalar(select(m.QuizAttemptAnswer.id).where(
                m.QuizAttemptAnswer.question_id == existing.id
            ).limit(1))
            if attempt_exists:
                _error(409, "quiz_question_has_history", "Cannot edit a question with learner attempts", {f"metadata.quiz_questions.{index}.prompt": "Use a new prompt or edit the question through the question editor"})

    if metadata.practice_bank and bank_exam:
        existing_set = db.scalar(select(m.ExamQuestionSet).where(
            m.ExamQuestionSet.exam_id == bank_exam.id,
            m.ExamQuestionSet.version == metadata.practice_bank.version,
        ))
        if existing_set and not _bank_is_same(db, existing_set, metadata.practice_bank):
            existing_attempt = db.scalar(select(m.PracticeTestAttempt.id).where(
                m.PracticeTestAttempt.question_set_id == existing_set.id
            ).limit(1))
            if existing_attempt or existing_set.status != "draft":
                _error(409, "question_set_immutable", "This question set already has review status or learner attempts", {"metadata.practice_bank.version": "Use a new version number"})

    # Validate topic IDs/slugs and source slugs before beginning persistence.
    for title_key, source in title_specs.items():
        if title_key in topic_map:
            topic_id = topic_map[title_key].id
        else:
            defaults = _topic_defaults(source)
            existing_id = db.get(m.Topic, defaults["id"])
            if existing_id and _norm(existing_id.title) != title_key:
                _error(409, "topic_slug_conflict", "Generated topic identifier is already in use", {"metadata.learning_topics": "Change the topic title"})
            topic_id = defaults["id"]
        for index, lesson in enumerate(metadata.learning_topics):
            if _norm(lesson.topic_title) != title_key:
                continue
            slug_owner = db.scalar(select(m.Topic).where(m.Topic.slug == lesson.slug))
            if slug_owner and slug_owner.id != topic_id:
                _error(409, "topic_slug_conflict", "Topic slug is already in use", {f"metadata.learning_topics.{index}.slug": "Choose a unique topic slug"})
        has_html_topic = any(
            _norm(item.topic_title) == title_key for item in metadata.learning_topics
        )
        slug_owner = db.scalar(select(m.Topic).where(m.Topic.slug == _topic_defaults(source)["slug"])) if title_key not in topic_map and not has_html_topic else None
        if slug_owner and slug_owner.id != topic_id:
            _error(409, "topic_slug_conflict", "Generated topic slug is already in use", {"metadata.learning_topics": "Change the topic title"})
        for index, source_pdf in enumerate(metadata.pdf_sources):
            if _norm(source_pdf.topic_title) != title_key:
                continue
            existing_blog = db.scalar(select(m.BlogPost).where(m.BlogPost.slug == source_pdf.slug))
            if existing_blog and (existing_blog.topic_id != (topic_map.get(title_key).id if title_key in topic_map else defaults["id"]) or existing_blog.title != source_pdf.title):
                _error(409, "pdf_slug_conflict", "PDF source slug is already used", {f"metadata.pdf_sources.{index}.slug": "Choose a unique slug"})
            if existing_blog and existing_blog.status != "draft":
                _error(409, "published_source_conflict", "Published PDF sources cannot be overwritten", {f"metadata.pdf_sources.{index}.slug": "Choose a new source slug"})

    if replace_related_content and course_path:
        for title_key, source in title_specs.items():
            topic = topic_map.get(title_key) or db.get(m.Topic, _topic_defaults(source)["id"])
            if topic is None:
                continue
            shared_membership = db.scalar(select(m.PathTopic.path_id).where(
                m.PathTopic.topic_id == topic.id,
                m.PathTopic.path_id != course_path.id,
            ).limit(1))
            if shared_membership:
                _error(409, "shared_topic_replace_conflict", "A ZIP cannot replace a topic shared by another learning path", {
                    "metadata.learning_topics": f"The topic {topic.title!r} is also used by another path; use manual editing",
                })

    if metadata.learning_topics:
        titles = [_norm(source.topic_title) for source in metadata.learning_topics]
        if len(titles) != len(set(titles)):
            _error(422, "validation_error", "Only one HTML file may be uploaded per topic", {
                "metadata.learning_topics": "Combine the lesson into one HTML file per topic"
            })

    uploaded_asset_keys: list[str] = []
    replaced_cover_assets: list[m.CertificationAsset] = []
    try:
        if category is None:
            category = m.CredentialCategory(provider_id=cert.provider_id, area=cert.area, level=cert.level, position=0)
            db.add(category)
            db.flush()
        if current_credential is None:
            current_credential = m.Credential(category_id=category.id, position=0)
            db.add(current_credential)
        current_credential.category_id = category.id
        current_credential.code = cert.code
        current_credential.name = cert.name
        current_credential.url = str(cert.url) if cert.url else None
        current_credential.note = cert.note
        current_credential.kind = "certification"
        current_credential.status = cert.status
        current_credential.status_note = None
        db.flush()
        roadmap_steps = db.scalars(
            select(m.CertificationJourneyStep)
            .join(m.CertificationJourney)
            .where(m.CertificationJourney.provider_id == cert.provider_id)
        ).all()
        normalize_identity = lambda value: "".join(char for char in (value or "").casefold() if char.isalnum())
        for roadmap_step in roadmap_steps:
            same_code = bool(cert.code) and normalize_identity(roadmap_step.exam) == normalize_identity(cert.code)
            same_name = normalize_identity(roadmap_step.name) == normalize_identity(cert.name)
            if same_code or same_name or (selected_journey_step and roadmap_step.id == selected_journey_step.id):
                link_roadmap_step(db, roadmap_step.id, current_credential.id)

        db.execute(m.CredentialPrerequisite.__table__.delete().where(
            m.CredentialPrerequisite.credential_id == current_credential.id
        ))
        if prerequisite:
            db.add(m.CredentialPrerequisite(
                credential_id=current_credential.id,
                prerequisite_credential_id=prerequisite.id,
            ))

        topic_results = []
        resolved_topics: dict[str, m.Topic] = dict(topic_map)
        for title_key, source in title_specs.items():
            if title_key in resolved_topics:
                topic = resolved_topics[title_key]
                created = False
            else:
                values = _topic_defaults(source)
                if any(_norm(item.topic_title) == title_key for item in metadata.learning_topics):
                    values["slug"] = next(
                        item.slug for item in metadata.learning_topics
                        if _norm(item.topic_title) == title_key
                    )
                topic = m.Topic(**values)
                db.add(topic)
                db.flush()
                resolved_topics[title_key] = topic
                created = True
            topic_results.append(OnboardTopicResult(id=topic.id, title=topic.title, created=created))

        learning_topic_results = []
        for source in metadata.learning_topics:
            topic = resolved_topics[_norm(source.topic_title)]
            topic.title = source.topic_title.strip()
            topic.slug = source.slug
            topic.content_html = _persist_topic_videos(db, topic, lesson_markup[source.file_part])
            topic.content_status = "published"
            learning_topic_results.append(OnboardLearningTopicResult(
                id=topic.id,
                title=topic.title,
                slug=topic.slug,
                content_html=topic.content_html,
                status="published",
            ))

        pdf_results = []
        for source in metadata.pdf_sources:
            topic = resolved_topics[_norm(source.topic_title)]
            body = extracted[source.file_part]
            blog = db.scalar(select(m.BlogPost).where(m.BlogPost.slug == source.slug))
            if blog is None:
                blog = m.BlogPost(
                    topic_id=topic.id, title=source.title, slug=source.slug,
                    summary=source.summary or f"PDF learning source for {topic.title}.",
                    body=body, content_format="text", version=1, status="draft",
                    author_type="human", published_at=None,
                )
                db.add(blog)
                db.flush()
                db.add(m.BlogPostVersion(blog_post_id=blog.id, version=1, body=body))
                db.flush()
            else:
                if blog.status != "draft":
                    _error(409, "published_source_conflict", "Published PDF sources cannot be overwritten", {f"metadata.pdf_sources.{source.file_part}": "Choose a new source slug"})
                if blog.body != body:
                    blog.version += 1
                    blog.body = body
                    blog.summary = source.summary or blog.summary
                    db.add(m.BlogPostVersion(blog_post_id=blog.id, version=blog.version, body=body))
                    db.flush()
            pdf_results.append(OnboardPdfResult(
                id=blog.id, topic_id=topic.id, title=blog.title, slug=blog.slug,
                status="draft", preview=body[:320].strip(),
            ))

        quiz_question_ids = []
        quiz_results_by_id: dict[uuid.UUID, OnboardQuizResult] = {}
        auto_quiz_by_topic: dict[str, m.Quiz] = {}
        resolved_quizzes = dict(quiz_by_id)
        touched_quizzes = set()
        if replace_related_content and course_path:
            incoming_quiz_topics = {
                resolved_topics[_norm(question.topic_title)].id
                for question in metadata.quiz_questions
            }
            for topic in resolved_topics.values():
                if topic.id not in incoming_quiz_topics:
                    old_quizzes = db.scalars(select(m.Quiz).where(
                        m.Quiz.topic_id == topic.id,
                        m.Quiz.status != "archived",
                    )).all()
                    for old_quiz in old_quizzes:
                        old_quiz.status = "archived"
        for index, requested in enumerate(metadata.quiz_questions):
            topic = resolved_topics[_norm(requested.topic_title)]
            if requested.quiz_id is not None:
                quiz = quiz_by_id[requested.quiz_id]
                quiz_results_by_id.setdefault(quiz.id, OnboardQuizResult(
                    id=quiz.id, topic_id=topic.id, title=quiz.title,
                    created=False, status="published",
                ))
            else:
                topic_key = _norm(requested.topic_title)
                quiz = auto_quiz_by_topic.get(topic_key)
                if quiz is None:
                    # Reuse a sole quiz when one exists. If a topic has several,
                    # require the admin to choose one explicitly to avoid
                    # silently putting new questions in the wrong quiz.
                    topic_quizzes = db.scalars(select(m.Quiz).where(
                        m.Quiz.topic_id == topic.id,
                        m.Quiz.status != "archived",
                    ).order_by(m.Quiz.created_at, m.Quiz.id)).all()
                    if replace_related_content:
                        for old_quiz in topic_quizzes:
                            old_quiz.status = "archived"
                        topic_quizzes = []
                    if len(topic_quizzes) > 1:
                        _error(422, "validation_error", "Choose a quiz for this topic", {
                            f"metadata.quiz_questions.{index}.quiz_id": "This topic has multiple quizzes; select the intended quiz"
                        })
                    created_quiz = not topic_quizzes
                    quiz = topic_quizzes[0] if topic_quizzes else m.Quiz(
                        topic_id=topic.id, title=f"{topic.title} Quiz", status="draft", version=1,
                    )
                    if created_quiz:
                        db.add(quiz)
                        db.flush()
                    auto_quiz_by_topic[topic_key] = quiz
                    resolved_quizzes[quiz.id] = quiz
                    quiz_results_by_id.setdefault(quiz.id, OnboardQuizResult(
                        id=quiz.id, topic_id=topic.id, title=quiz.title,
                        created=created_quiz, status="published",
                    ))
            existing = db.scalar(select(m.Question).where(
                m.Question.quiz_id == quiz.id,
                func.lower(m.Question.prompt) == requested.prompt.strip().casefold(),
            ))
            if requested.question_id is not None:
                identified_question = db.get(m.Question, requested.question_id)
                if identified_question is None or identified_question.quiz_id != quiz.id:
                    _error(422, "validation_error", "Quiz question does not exist", {
                        f"metadata.quiz_questions.{index}.question_id": "Choose a question from the selected quiz",
                    })
                existing = identified_question
            touched_quizzes.add(quiz.id)
            if existing and _same_quiz_question(db, existing, requested):
                quiz_question_ids.append(existing.id)
                continue
            if existing:
                attempt_exists = db.scalar(select(m.QuizAttemptAnswer.id).where(
                    m.QuizAttemptAnswer.question_id == existing.id
                ).limit(1))
                if attempt_exists:
                    _error(409, "quiz_question_has_history", "Cannot edit a question with learner attempts", {f"metadata.quiz_questions.{index}.prompt": "Use a new prompt or edit the question through the question editor"})
                existing.concept = requested.concept
                existing.explanation = requested.explanation
                existing.prompt = requested.prompt.strip()
                for option in list(existing.options):
                    db.delete(option)
                question = existing
            else:
                max_position = db.scalar(select(func.max(m.Question.position)).where(m.Question.quiz_id == quiz.id))
                question = m.Question(
                    quiz_id=quiz.id, topic_id=topic.id, kind="multiple_choice",
                    prompt=requested.prompt.strip(), concept=requested.concept.strip(),
                    explanation=requested.explanation.strip(), difficulty=None,
                    status="published" if quiz.status == "published" else "draft",
                    position=(max_position if max_position is not None else -1) + 1,
                )
                db.add(question)
            db.flush()
            for position, option in enumerate(requested.options):
                db.add(m.QuestionOption(
                    question_id=question.id, option_text=option.text.strip(),
                    position=position, is_correct=option.is_correct,
                ))
            quiz_question_ids.append(question.id)
            touched_quizzes.add(quiz.id)
        for quiz_id in touched_quizzes:
            quiz = resolved_quizzes[quiz_id]
            quiz.version += 1
            quiz.status = "published"
            for question in db.scalars(select(m.Question).where(
                m.Question.id.in_(quiz_question_ids)
            )).all():
                if question.quiz_id == quiz_id:
                    question.status = "published"

        practice_result = None
        bank = metadata.practice_bank
        if bank:
            exam = bank_exam
            if exam is None:
                exam = db.scalar(select(m.CertificationExam).where(
                    m.CertificationExam.provider_id == cert.provider_id,
                    m.CertificationExam.exam_code == cert.code,
                )) if cert.code else None
            if exam is None:
                exam = m.CertificationExam(
                    provider_id=cert.provider_id, exam_code=cert.code,
                    catalog_key=f"credential-{current_credential.id}",
                    name=cert.name, level=cert.level,
                    availability=("retired" if cert.status == "retired" else "retiring" if cert.status == "retiring" else "available"),
                )
                db.add(exam)
                db.flush()
            else:
                exam.name = cert.name
                exam.level = cert.level
                if cert.code:
                    exam.exam_code = cert.code
                exam.availability = (
                    "retired" if cert.status == "retired"
                    else "retiring" if cert.status == "retiring"
                    else "available"
                )

            question_set = db.scalar(select(m.ExamQuestionSet).where(
                m.ExamQuestionSet.exam_id == exam.id,
                m.ExamQuestionSet.version == bank.version,
            ))
            if question_set and _bank_is_same(db, question_set, bank):
                question_set.status = "published"
                question_set.published_at = question_set.published_at or datetime.now(timezone.utc)
                for exam_question in db.scalars(select(m.ExamQuestion).where(
                    m.ExamQuestion.question_set_id == question_set.id
                )).all():
                    exam_question.status = "published"
                    exam_question.topic_id = None
                practice_result = OnboardPracticeResult(
                    exam_id=exam.id, question_set_id=question_set.id,
                    version=question_set.version, status="published", created=False,
                )
            else:
                if question_set:
                    attempt = db.scalar(select(m.PracticeTestAttempt.id).where(
                        m.PracticeTestAttempt.question_set_id == question_set.id
                    ).limit(1))
                    if attempt or question_set.status != "draft":
                        _error(409, "question_set_immutable", "This question set already has review status or learner attempts", {"metadata.practice_bank.version": "Use a new version number"})
                    db.delete(question_set)
                    db.flush()
                question_set = m.ExamQuestionSet(
                    exam_id=exam.id, version=bank.version, status="published",
                    source="curated", published_at=datetime.now(timezone.utc),
                )
                db.add(question_set)
                db.flush()
                for position, requested in enumerate(bank.questions):
                    if requested.question_html:
                        try:
                            question_html = sanitize_lesson_html(
                                requested.question_html.encode("utf-8"),
                                max_bytes=settings.max_certificate_onboarding_bytes,
                                question=True,
                            )
                        except ValueError as exc:
                            _error(422, "invalid_question_html", str(exc), {f"metadata.practice_bank.questions.{position}.question_html": str(exc)})
                        html_answer_key = normalize_html_answer_key(requested.answer_key, question_html)
                        if not html_has_response_controls(question_html):
                            _error(
                                422,
                                "missing_html_answer_controls",
                                "HTML question must include interactive answer controls",
                                {f"metadata.practice_bank.questions.{position}.question_html": "Add named radio, checkbox, or select inputs, or interactive hotspot/drop targets"},
                            )
                        if not html_answer_key:
                            _error(
                                422,
                                "invalid_html_answer_key",
                                "HTML question answer key must match its named form controls",
                                {f"metadata.practice_bank.questions.{position}.answer_key": "Provide expected values keyed by data-response-id or control name"},
                            )
                        question = m.ExamQuestion(
                            question_set_id=question_set.id,
                            topic_id=resolved_topics.get(_norm(requested.topic_title)).id if requested.topic_title and _norm(requested.topic_title) in resolved_topics else None,
                            domain=requested.domain,
                            position=position,
                            prompt=(requested.prompt.strip() or "Interactive question"),
                            explanation=requested.explanation,
                            concept=requested.concept.strip(),
                            difficulty=requested.difficulty,
                            question_type=requested.question_type,
                            instructions=requested.instructions,
                            note=requested.note,
                            content_json={"question_html": question_html},
                            answer_key_json={"html": html_answer_key},
                            source_document=cert.name,
                            source_page=requested.source_page,
                            source_question_number=requested.source_question_number or position + 1,
                            status="published",
                        )
                        db.add(question)
                        continue
                    if requested.question_type == "yes_no_statements":
                        question = m.ExamQuestion(
                            question_set_id=question_set.id,
                            topic_id=resolved_topics.get(_norm(requested.topic_title)).id if requested.topic_title and _norm(requested.topic_title) in resolved_topics else None,
                            domain=requested.domain,
                            position=position,
                            prompt=requested.prompt.strip(),
                            explanation=requested.explanation,
                            concept=requested.concept.strip(),
                            difficulty=requested.difficulty,
                            question_type=requested.question_type,
                            instructions=requested.instructions,
                            note=requested.note,
                            content_json=requested.content,
                            answer_key_json={
                                "responses": {
                                    str(key): str(value).strip().lower()
                                    for key, value in requested.answer_key["responses"].items()
                                },
                            },
                            source_document=cert.name,
                            source_page=requested.source_page,
                            source_question_number=requested.source_question_number or position + 1,
                            status="published",
                        )
                        db.add(question)
                        continue
                    if requested.question_type == "dropdown":
                        question = m.ExamQuestion(
                            question_set_id=question_set.id, topic_id=resolved_topics.get(_norm(requested.topic_title)).id if requested.topic_title and _norm(requested.topic_title) in resolved_topics else None, domain=requested.domain, position=position,
                            prompt=requested.prompt.strip(), explanation=requested.explanation,
                            concept=requested.concept.strip(), difficulty=requested.difficulty,
                            question_type=requested.question_type, instructions=requested.instructions,
                            note=requested.note, content_json=requested.content,
                            answer_key_json=requested.answer_key,
                            source_document=cert.name, source_page=requested.source_page,
                            source_question_number=requested.source_question_number or position + 1,
                            status="published",
                        )
                        db.add(question)
                        continue
                    if requested.question_type in {"hotspot", "drag_drop_match", "drag_drop_workflow"}:
                        interactive_responses = requested.answer_key.get(
                            "responses", requested.answer_key.get("matches", {})
                        )
                        question = m.ExamQuestion(
                            question_set_id=question_set.id,
                            topic_id=resolved_topics.get(_norm(requested.topic_title)).id if requested.topic_title and _norm(requested.topic_title) in resolved_topics else None,
                            domain=requested.domain,
                            position=position,
                            prompt=requested.prompt.strip(),
                            explanation=requested.explanation,
                            concept=requested.concept.strip(),
                            difficulty=requested.difficulty,
                            question_type=requested.question_type,
                            instructions=requested.instructions,
                            note=requested.note,
                            content_json=requested.content,
                            answer_key_json={"responses": interactive_responses},
                            source_document=cert.name,
                            source_page=requested.source_page,
                            source_question_number=requested.source_question_number or position + 1,
                            status="published",
                        )
                        db.add(question)
                        continue
                    correct_ids = (
                        [requested.answer_key] if isinstance(requested.answer_key, str)
                        else requested.answer_key
                    )
                    question = m.ExamQuestion(
                        question_set_id=question_set.id,
                        topic_id=resolved_topics.get(_norm(requested.topic_title)).id if requested.topic_title and _norm(requested.topic_title) in resolved_topics else None,
                        domain=requested.domain,
                        position=position, prompt=requested.prompt.strip(),
                        explanation=requested.explanation, concept=requested.concept.strip(),
                        difficulty=requested.difficulty, question_type=requested.question_type,
                        instructions=requested.instructions, note=requested.note,
                        content_json=requested.content,
                        answer_key_json={"option_ids": correct_ids},
                        source_document=cert.name,
                        source_page=requested.source_page,
                        source_question_number=requested.source_question_number or position + 1,
                        status="published",
                    )
                    db.add(question)
                    db.flush()
                    for option in sorted(requested.options, key=lambda row: row.position):
                        db.add(m.ExamQuestionOption(
                            question_id=question.id, option_text=option.label.strip(),
                            position=option.position, is_correct=(option.id in correct_ids),
                        ))
                practice_result = OnboardPracticeResult(
                    exam_id=exam.id, question_set_id=question_set.id,
                    version=question_set.version, status="published",
                )

        if replace_related_content and bank_exam is not None:
            current_set_id = practice_result.question_set_id if practice_result else None
            prior_sets = db.scalars(select(m.ExamQuestionSet).where(
                m.ExamQuestionSet.exam_id == bank_exam.id,
                m.ExamQuestionSet.status == "published",
            )).all()
            for prior_set in prior_sets:
                if prior_set.id != current_set_id:
                    prior_set.status = "archived"

        created_course_path = course_path is None
        auto_path_topic_ids = [resolved_topics[key].id for key in title_specs]
        if created_course_path and method == "PUT" and not replace_related_content:
            previous_requests = db.scalars(
                select(m.CertificateOnboardingRequest)
                .where(m.CertificateOnboardingRequest.credential_id == current_credential.id)
                .order_by(m.CertificateOnboardingRequest.created_at.desc())
            ).all()
            for previous_request in previous_requests:
                previous_topics = (
                    previous_request.response_json.get("topic_ids", [])
                    if isinstance(previous_request.response_json, dict)
                    else []
                )
                for item in previous_topics:
                    topic_id = item.get("id") if isinstance(item, dict) else None
                    if topic_id and db.get(m.Topic, topic_id) and topic_id not in auto_path_topic_ids:
                        auto_path_topic_ids.append(topic_id)
        if created_course_path:
            path_id = f"onboarded-{current_credential.id.hex}"
            max_position = db.scalar(select(func.max(m.CertificationPath.position)).where(
                m.CertificationPath.provider_id == cert.provider_id
            ))
            estimated_minutes = sum(
                topic.duration_minutes
                for topic in db.scalars(select(m.Topic).where(m.Topic.id.in_(auto_path_topic_ids))).all()
            ) if auto_path_topic_ids else 0
            course_path = m.CertificationPath(
                id=path_id,
                slug=path_id,
                provider_id=cert.provider_id,
                name=cert.name,
                level=cert.level,
                description=f"Prepare for {cert.name} by studying the included topics.",
                estimated_hours=max(1, (estimated_minutes + 59) // 60),
                position=(max_position if max_position is not None else -1) + 1,
                is_published=True,
            )
            db.add(course_path)
            db.flush()

        if course_path:
            linked = db.scalars(select(m.PathCredential).where(
                m.PathCredential.path_id == course_path.id
            ).order_by(m.PathCredential.position)).all()
            if not any(link.credential_id == current_credential.id for link in linked):
                next_position = max((link.position for link in linked), default=-1) + 1
                db.add(m.PathCredential(
                    path_id=course_path.id, credential_id=current_credential.id,
                    position=next_position, is_primary=not linked,
                ))
            linked_topics = db.scalars(select(m.PathTopic).where(
                m.PathTopic.path_id == course_path.id
            ).order_by(m.PathTopic.position)).all()
            existing_topic_ids = {link.topic_id for link in linked_topics}
            next_topic_position = max((link.position for link in linked_topics), default=-1) + 1
            topic_ids = auto_path_topic_ids
            course_path.is_published = True
            if replace_related_content:
                for link in linked_topics:
                    if link.topic_id not in topic_ids:
                        topic = db.get(m.Topic, link.topic_id)
                        db.delete(link)
                        existing_topic_ids.discard(link.topic_id)
                        if topic is not None:
                            other_membership = db.scalar(select(m.PathTopic.path_id).where(
                                m.PathTopic.topic_id == topic.id,
                                m.PathTopic.path_id != course_path.id,
                            ).limit(1))
                            if other_membership is None:
                                topic.content_status = "archived"
                                for old_quiz in db.scalars(select(m.Quiz).where(
                                    m.Quiz.topic_id == topic.id,
                                    m.Quiz.status != "archived",
                                )).all():
                                    old_quiz.status = "archived"
            for topic_id in topic_ids:
                if topic_id not in existing_topic_ids:
                    db.add(m.PathTopic(
                        path_id=course_path.id, topic_id=topic_id,
                        position=next_topic_position, is_required=True,
                    ))
                    next_topic_position += 1
            if replace_related_content:
                topic_minutes = db.scalar(select(func.coalesce(func.sum(m.Topic.duration_minutes), 0)).where(
                    m.Topic.id.in_(topic_ids)
                )) if topic_ids else 0
                course_path.name = cert.name
                course_path.level = cert.level
                course_path.description = f"Prepare for {cert.name} by studying the included topics."
                course_path.estimated_hours = max(1, (int(topic_minutes or 0) + 59) // 60)

            cover_bytes = files.get(metadata.cover_image_file_part) if metadata.cover_image_file_part else None
            if cover_bytes:
                replaced_cover_assets = db.scalars(select(m.CertificationAsset).where(
                    m.CertificationAsset.certification_path_id == course_path.id,
                    m.CertificationAsset.asset_type == "cover",
                )).all()
                image_extension = {"image/png": ".png", "image/jpeg": ".jpg", "image/webp": ".webp"}[metadata.cover_image_mime_type]
                storage_key = f"certifications/{course_path.id}/cover/{uuid.uuid4().hex}{image_extension}"
                public_url = get_storage().put(storage_key, cover_bytes, metadata.cover_image_mime_type)
                uploaded_asset_keys.append(storage_key)
                db.query(m.CertificationAsset).filter(
                    m.CertificationAsset.certification_path_id == course_path.id
                ).update({"is_primary": False})
                db.add(m.CertificationAsset(
                    certification_path_id=course_path.id,
                    asset_type="cover",
                    storage_provider=settings.storage_provider,
                    storage_key=storage_key,
                    public_url=public_url,
                    mime_type=metadata.cover_image_mime_type,
                    alt_text=(metadata.cover_image_alt or f"{cert.name} learning path cover").strip(),
                    is_primary=True,
                ))
                for old_asset in replaced_cover_assets:
                    db.delete(old_asset)

        response = CertificateOnboardResponse(
            certificate_id=current_credential.id,
            path_id=course_path.id if course_path else None,
            prerequisite_credential_id=prerequisite.id if prerequisite else None,
            topic_ids=topic_results,
            pdf_sources=pdf_results,
            learning_topics=learning_topic_results,
            quizzes=list(quiz_results_by_id.values()),
            quiz_question_ids=quiz_question_ids,
            practice_bank=practice_result,
        )
        db.add(m.CertificateOnboardingRequest(
            idempotency_key=key, request_hash=digest,
            credential_id=current_credential.id,
            response_json=response.model_dump(mode="json"),
        ))
        db.commit()
        for old_asset in replaced_cover_assets:
            try:
                get_storage().delete(old_asset.storage_key)
            except Exception:
                # A stale object can be cleaned up later; keep the committed replacement available.
                pass
        return response
    except HTTPException:
        db.rollback()
        for storage_key in uploaded_asset_keys:
            try:
                get_storage().delete(storage_key)
            except Exception:
                pass
        raise
    except IntegrityError as exc:
        db.rollback()
        for storage_key in uploaded_asset_keys:
            try:
                get_storage().delete(storage_key)
            except Exception:
                pass
        original = getattr(exc, "orig", None)
        diagnostic = getattr(original, "diag", None)
        constraint_name = getattr(diagnostic, "constraint_name", None)
        details = {"database_constraint": str(constraint_name)} if constraint_name else {
            "request": "Check certificate code, source slugs, topic IDs, and question version"
        }
        _error(409, "onboarding_conflict", "Onboarding conflicts with existing data; no changes were saved", details)
    except Exception:
        db.rollback()
        for storage_key in uploaded_asset_keys:
            try:
                get_storage().delete(storage_key)
            except Exception:
                pass
        raise


def delete_certificate_onboarding(db: Session, credential_id: uuid.UUID) -> None:
    """Delete uploaded course content and practice data while retaining credential and XP."""
    credential = db.get(m.Credential, credential_id)
    if credential is None:
        raise HTTPException(404, "Certificate not found")

    receipts = db.scalars(
        select(m.CertificateOnboardingRequest)
        .where(m.CertificateOnboardingRequest.credential_id == credential_id)
    ).all()
    path_links = db.scalars(
        select(m.PathCredential).where(m.PathCredential.credential_id == credential_id)
    ).all()
    if not receipts:
        # Support cleanup of a package removed by the older implementation,
        # which deleted its receipt but left its unpublished course behind.
        has_legacy_onboarded_exam = db.scalar(select(m.CertificationExam.id).where(
            m.CertificationExam.catalog_key == f"credential-{credential_id}"
        ).limit(1)) is not None
        has_unpublished_linked_path = not path_links or all(
            (path := db.get(m.CertificationPath, link.path_id)) is None or not path.is_published
            for link in path_links
        )
        if not (has_legacy_onboarded_exam and has_unpublished_linked_path):
            raise HTTPException(404, "No onboarded course package was found")
        legacy_exams = db.scalars(select(m.CertificationExam).where(
            m.CertificationExam.catalog_key == f"credential-{credential_id}"
        )).all()
        question_set_ids = set(db.scalars(select(m.ExamQuestionSet.id).where(
            m.ExamQuestionSet.exam_id.in_([exam.id for exam in legacy_exams])
        )).all())
    else:
        question_set_ids: set[uuid.UUID] = set()

    # Keep the credential record and official provider URL in the catalog.
    for receipt in receipts:
        saved = receipt.response_json if isinstance(receipt.response_json, dict) else {}
        bank = saved.get("practice_bank")
        if isinstance(bank, dict) and bank.get("question_set_id"):
            try:
                question_set_ids.add(uuid.UUID(str(bank["question_set_id"])))
            except (TypeError, ValueError):
                continue

    # Find the paths attached to this credential. Shared paths remain available
    # to their other credentials; exclusive paths and all their learner course
    # data are deleted.
    candidate_path_ids = {link.path_id for link in path_links}
    for receipt in receipts:
        saved = receipt.response_json if isinstance(receipt.response_json, dict) else {}
        raw_path_id = saved.get("path_id")
        if isinstance(raw_path_id, str) and raw_path_id.strip():
            candidate_path_ids.add(raw_path_id.strip())
    for path_id in candidate_path_ids:
        shared_link = db.scalar(
            select(m.PathCredential.credential_id)
            .where(
                m.PathCredential.path_id == path_id,
                m.PathCredential.credential_id != credential_id,
            )
            .limit(1)
        )
        if shared_link is not None:
            db.execute(delete(m.PathCredential).where(
                m.PathCredential.path_id == path_id,
                m.PathCredential.credential_id == credential_id,
            ))
            continue

        path = db.get(m.CertificationPath, path_id)
        if path is None:
            db.execute(delete(m.PathCredential).where(
                m.PathCredential.path_id == path_id,
                m.PathCredential.credential_id == credential_id,
            ))
            continue
        topic_ids = set(db.scalars(
            select(m.PathTopic.topic_id).where(m.PathTopic.path_id == path_id)
        ).all())
        deleted_topic_ids: set[str] = set()
        if topic_ids:
            other_memberships = set(db.scalars(
                select(m.PathTopic.topic_id)
                .where(m.PathTopic.topic_id.in_(topic_ids), m.PathTopic.path_id != path_id)
            ).all())
            deleted_topic_ids = topic_ids - other_memberships
        if deleted_topic_ids:
            # Keep a topic row if a quiz from another topic still depends on it.
            protected_topic_ids = set(db.scalars(
                select(m.Question.topic_id)
                .join(m.Quiz, m.Quiz.id == m.Question.quiz_id)
                .where(
                    m.Question.topic_id.in_(deleted_topic_ids),
                    m.Quiz.topic_id.not_in(deleted_topic_ids),
                )
            ).all())
            deleted_topic_ids.difference_update(protected_topic_ids)

        # Remove learner-facing records before their course/path foreign keys.
        course_certificates = db.scalars(select(m.LearnerCertificate).where(
            m.LearnerCertificate.path_id == path_id
        )).all()
        for certificate in course_certificates:
            db.delete(certificate)
        final_attempts = db.scalars(select(m.CourseFinalExamAttempt).where(
            m.CourseFinalExamAttempt.path_id == path_id
        )).all()
        for attempt in final_attempts:
            db.delete(attempt)
        final_banks = db.scalars(select(m.PathFinalExamBank).where(
            m.PathFinalExamBank.path_id == path_id
        )).all()
        for bank in final_banks:
            db.delete(bank)

        for attempt in db.scalars(select(m.PracticeTestAttempt).where(
            m.PracticeTestAttempt.learning_path_id == path_id
        )).all():
            db.delete(attempt)
        for attempt in db.scalars(select(m.PracticeTestAttempt).where(
            m.PracticeTestAttempt.question_set_id.in_(question_set_ids)
        )).all() if question_set_ids else []:
            db.delete(attempt)

        quiz_ids = set(db.scalars(select(m.Quiz.id).where(
            m.Quiz.topic_id.in_(deleted_topic_ids)
        )).all()) if deleted_topic_ids else set()
        if quiz_ids:
            for attempt in db.scalars(select(m.QuizAttempt).where(
                m.QuizAttempt.quiz_id.in_(quiz_ids)
            )).all():
                db.delete(attempt)
        if deleted_topic_ids:
            for attempt in db.scalars(select(m.QuizAttempt).where(
                m.QuizAttempt.topic_id.in_(deleted_topic_ids)
            )).all():
                db.delete(attempt)

        context_ids = set(question_set_ids) | quiz_ids
        mistakes_query = select(m.LearnerMistake).where(m.LearnerMistake.path_id == path_id)
        if deleted_topic_ids:
            mistakes_query = select(m.LearnerMistake).where(
                (m.LearnerMistake.path_id == path_id) |
                (m.LearnerMistake.topic_id.in_(deleted_topic_ids))
            )
        for mistake in db.scalars(mistakes_query).all():
            db.delete(mistake)
        if context_ids:
            for mistake in db.scalars(select(m.LearnerMistake).where(
                m.LearnerMistake.source_context_id.in_(context_ids)
            )).all():
                db.delete(mistake)

        for study_plan in db.scalars(select(m.LearnerStudyPlan).where(
            m.LearnerStudyPlan.path_id == path_id
        )).all():
            db.delete(study_plan)
        for resume in db.scalars(select(m.LearnerResume).where(
            (m.LearnerResume.path_id == path_id) |
            (m.LearnerResume.topic_id.in_(deleted_topic_ids) if deleted_topic_ids else False)
        )).all():
            db.delete(resume)
        for activity in db.scalars(select(m.LearningActivity).where(
            m.LearningActivity.path_id == path_id
        )).all():
            db.delete(activity)
        for enrollment in db.scalars(select(m.LearnerPath).where(
            m.LearnerPath.path_id == path_id
        )).all():
            db.delete(enrollment)

        # Remove path-topic association rows before deleting exclusive topics.
        # Topic.path_memberships has no delete cascade, and topic_id is part of
        # the association's primary key, so ORM nulling would fail on flush.
        db.execute(delete(m.PathTopic).where(m.PathTopic.path_id == path_id))
        db.flush()

        if deleted_topic_ids:
            topic_quizzes = db.scalars(select(m.Quiz).where(
                m.Quiz.topic_id.in_(deleted_topic_ids)
            )).all()
            for quiz in topic_quizzes:
                db.delete(quiz)
            db.flush()
            # Remove generation snapshots owned by deleted topics before their
            # source blog versions and topic rows are cascaded away.
            db.execute(
                m.AIGenerationRun.__table__.update()
                .where(m.AIGenerationRun.topic_id.in_(deleted_topic_ids))
                .values(blog_post_version_id=None)
            )
            for run in db.scalars(select(m.AIGenerationRun).where(
                m.AIGenerationRun.topic_id.in_(deleted_topic_ids)
            )).all():
                db.delete(run)
            db.flush()
            # Question banks outside this onboarding may refer to course topics;
            # keep those banks and clear only their now-deleted topic reference.
            db.execute(
                m.ExamQuestion.__table__.update()
                .where(m.ExamQuestion.topic_id.in_(deleted_topic_ids))
                .values(topic_id=None)
            )
            for topic in db.scalars(select(m.Topic).where(
                m.Topic.id.in_(deleted_topic_ids)
            )).all():
                db.delete(topic)

        db.flush()
        db.delete(path)

    # In case a receipt references practice content but its path link was
    # already removed, still delete the exact uploaded set and its learner data.
    for question_set_id in question_set_ids:
        question_set = db.get(m.ExamQuestionSet, question_set_id)
        if question_set is None:
            continue
        for attempt in db.scalars(select(m.PracticeTestAttempt).where(
            m.PracticeTestAttempt.question_set_id == question_set_id
        )).all():
            db.delete(attempt)
        for mistake in db.scalars(select(m.LearnerMistake).where(
            m.LearnerMistake.source_context_id == question_set_id
        )).all():
            db.delete(mistake)
        db.flush()
        referenced_elsewhere = db.scalar(select(m.PathFinalExamBank.id).where(
            m.PathFinalExamBank.question_set_id == question_set_id
        ).limit(1))
        if referenced_elsewhere is None:
            db.delete(question_set)

    for receipt in receipts:
        db.delete(receipt)
    db.commit()
