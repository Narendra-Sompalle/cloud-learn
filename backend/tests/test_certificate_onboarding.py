import asyncio
import json
import uuid
from base64 import b64decode
from io import BytesIO
from pathlib import Path

import pytest
from fastapi import HTTPException, UploadFile
from sqlalchemy import event, func, select
from sqlalchemy.exc import IntegrityError
from starlette.requests import Request
from starlette.datastructures import Headers

from app import models as m
from app.main import app
from app.services.certificate_onboarding import onboard_certificate, parse_metadata
from app.services.auth import get_current_auth_session, require_admin
from app.api.dependencies import topic_detail
from app.api.routes.assets import course_image, upload_asset
from app.api.routes.catalog import learning_catalog, public_learning_catalog
from app.api.routes.content import update_topic_content_status
from app.core.config import settings
from app.services.lesson_html import sanitize_lesson_html


PDF_BYTES = (Path(__file__).parent / "fixtures" / "cloud-concepts.pdf").read_bytes()
PNG_BYTES = b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR4nGNgAAAAAgABSK+kcQAAAABJRU5ErkJggg==")


def _seed(db):
    provider = m.Provider(id="azure", slug="azure", name="Microsoft Azure")
    db.add(provider)
    db.flush()
    category = m.CredentialCategory(provider_id="azure", area="Cloud", level="Fundamentals", position=0)
    db.add(category)
    db.flush()
    prerequisite = m.Credential(
        category_id=category.id, code="AZ-900", name="Azure Fundamentals",
        url="https://example.test/az-900", status="current", position=0,
    )
    topic = m.Topic(
        id="cloud-concepts", slug="cloud-concepts", title="Cloud Concepts",
        duration_minutes=60, summary="Cloud concepts overview.",
        example="A company hosts an application in a cloud region.",
        simple_explanation="Cloud computing uses remote services.",
        simple_example="Store a file in cloud storage.",
    )
    db.add_all([prerequisite, topic])
    path = m.CertificationPath(
        id="azure-fundamentals", provider_id="azure", slug="azure-fundamentals",
        name="Azure Fundamentals", level="Fundamentals", description="Learn Azure basics.",
        estimated_hours=8, position=0, is_published=True,
    )
    db.add(path)
    db.flush()
    db.add(m.PathCredential(path_id=path.id, credential_id=prerequisite.id, position=0, is_primary=True))
    quiz = m.Quiz(topic_id=topic.id, title="Cloud Concepts Quiz", status="draft", version=1)
    db.add(quiz)
    db.commit()
    return {"provider": provider, "prerequisite": prerequisite, "path": path, "topic": topic, "quiz": quiz}


def _metadata(seed, **updates):
    body = {
        "certificate": {
            "provider_id": "azure", "name": "Azure Administrator Associate",
            "code": "AZ-104", "area": "Cloud", "level": "Associate",
            "url": "https://example.test/az-104", "status": "current",
        },
        "prerequisite_credential_id": str(seed["prerequisite"].id),
        "course_path_id": seed["path"].id,
        "pdf_sources": [{
            "topic_title": "Identity Governance", "title": "AZ-104 Identity Governance",
            "slug": "az-104-identity-governance", "file_part": "pdf_0",
            "summary": "Identity and access management for Azure.", "duration_minutes": 90,
        }],
        "quiz_questions": [{
            "topic_title": "Cloud Concepts", "quiz_id": str(seed["quiz"].id),
            "prompt": "What does least privilege mean?", "concept": "Access control",
            "explanation": "Grant only the permissions needed.",
            "options": [
                {"text": "Grant only needed access", "is_correct": True},
                {"text": "Grant every user owner access", "is_correct": False},
            ],
        }],
        "practice_bank": {
            "exam_id": None, "version": 1,
            "questions": [{
                "question_type": "single_choice", "prompt": "How should access be scoped?",
                "concept": "Least privilege", "difficulty": "medium",
                "options": [
                    {"id": "choice-1", "label": "At the narrowest needed scope", "choice_label": "A", "position": 0},
                    {"id": "choice-2", "label": "At tenant scope", "choice_label": "B", "position": 1},
                ],
                "answer_key": "choice-1", "topic_title": "Identity Governance", "source_page": 2,
            }],
        },
    }
    body.update(updates)
    return body


def _post(db, payload, *, key="onboard-test-key", pdf=PDF_BYTES, html=b"<h1>Lesson</h1><p>Content</p>"):
    metadata = parse_metadata(json.dumps(payload))
    files = {source["file_part"]: pdf for source in payload.get("pdf_sources", [])}
    files.update({source["file_part"]: html for source in payload.get("learning_topics", [])})
    return onboard_certificate(db, metadata, files, method="POST", idempotency_key=key)


def _html_payload(seed):
    payload = _metadata(seed)
    payload["pdf_sources"] = []
    payload["practice_bank"] = None
    payload["quiz_questions"] = []
    payload["learning_topics"] = [{
        "topic_title": "HTML Foundations",
        "title": "HTML Foundations",
        "slug": "html-foundations",
        "file_part": "html_0",
        "summary": "HTML learning content.",
        "duration_minutes": 15,
    }]
    return payload


def test_onboarded_cover_is_served_from_the_database(db_factory, monkeypatch, tmp_path):
    monkeypatch.setattr(settings, "storage_local_dir", str(tmp_path))
    with db_factory() as db:
        payload = _html_payload(_seed(db))
        payload.update(cover_image_file_part="cover_image", cover_image_mime_type="image/png")
        result = onboard_certificate(
            db, parse_metadata(json.dumps(payload)),
            {"html_0": b"<h1>HTML Foundations</h1>", "cover_image": PNG_BYTES},
            method="POST", idempotency_key="onboard-persistent-cover",
        )
        asset_id = db.scalar(select(m.CertificationAsset.id).where(
            m.CertificationAsset.certification_path_id == result.path_id,
        ))

    with db_factory() as db:
        image_url = f"/api/v1/course-assets/{asset_id}"
        path = next(item for item in learning_catalog(None, db)["paths"] if item["id"] == result.path_id)
        assert path["assets"][0]["public_url"] == image_url
        public_path = next(item for item in public_learning_catalog(db)["items"] if item["id"] == result.path_id)
        assert public_path["image_url"] == image_url
        response = course_image(asset_id, db)
        assert response.body == PNG_BYTES
        assert response.media_type == "image/png"
        assert not list(tmp_path.iterdir())


def test_upload_course_cover_replaces_missing_legacy_image(db_factory, monkeypatch, tmp_path):
    monkeypatch.setattr(settings, "storage_local_dir", str(tmp_path))
    monkeypatch.setattr(settings, "storage_public_base_url", "/media")
    with db_factory() as db:
        seed = _seed(db)
        path_id = seed["path"].id
        legacy = m.CertificationAsset(certification_path_id=path_id, asset_type="cover", storage_provider="local",
                                     storage_key="missing.png", mime_type="image/png", alt_text="Old logo", is_primary=True)
        db.add(legacy)
        db.commit()
        legacy_id = legacy.id
        assert learning_catalog(None, db)["paths"][0]["assets"][0]["public_url"] == "/media/missing.png"

        file = UploadFile(BytesIO(PNG_BYTES), filename="course.png", headers=Headers({"Content-Type": "image/png"}))
        uploaded = asyncio.run(upload_asset(path_id, "cover", "New logo", file, db, None))

    with db_factory() as db:
        assert db.get(m.CertificationAsset, legacy_id) is None
        assert db.get(m.Topic, "cloud-concepts") is not None
        assert learning_catalog(None, db)["paths"][0]["assets"][0]["public_url"] == uploaded["public_url"]
        assert course_image(uuid.UUID(uploaded["id"]), db).body == PNG_BYTES


def test_successful_onboarding_persists_each_content_type_and_keeps_pdf_as_text(db_factory):
    with db_factory() as db:
        seed = _seed(db)
        result = _post(db, _metadata(seed))
        certificate_id = result.certificate_id
        assert db.get(m.Credential, certificate_id).name == "Azure Administrator Associate"
        assert db.get(m.CredentialPrerequisite, (certificate_id, seed["prerequisite"].id)) is not None
        assert db.scalar(select(m.CredentialRecommendation.id).where(
            m.CredentialRecommendation.source_credential_id == seed["prerequisite"].id,
            m.CredentialRecommendation.recommended_credential_id == certificate_id,
        )) is None

        topic = db.get(m.Topic, "identity-governance")
        assert topic is not None and topic.duration_minutes == 90
        assert db.get(m.PathTopic, (seed["path"].id, topic.id)) is not None
        assert db.get(m.PathCredential, (seed["path"].id, certificate_id)) is not None

        blog = db.get(m.BlogPost, result.pdf_sources[0].id)
        assert blog.status == "draft" and len(blog.body) > 80
        assert db.scalar(select(m.BlogPostVersion.id).where(m.BlogPostVersion.blog_post_id == blog.id))
        assert PDF_BYTES not in blog.body.encode()
        assert result.pdf_sources[0].preview

        quiz_question = db.get(m.Question, result.quiz_question_ids[0])
        assert quiz_question.topic_id == seed["topic"].id
        assert len(quiz_question.options) == 2
        assert sum(option.is_correct for option in quiz_question.options) == 1

        bank_result = result.practice_bank
        question_set = db.get(m.ExamQuestionSet, bank_result.question_set_id)
        assert question_set.version == 1 and question_set.status == "draft"
        practice_question = db.scalar(select(m.ExamQuestion).where(m.ExamQuestion.question_set_id == question_set.id))
        assert practice_question.status == "draft"
        assert sum(option.is_correct for option in practice_question.options) == 1


def test_new_topic_creates_draft_quiz_and_links_questions_without_quiz_id(db_factory):
    with db_factory() as db:
        seed = _seed(db)
        payload = _metadata(seed)
        payload["quiz_questions"] = [{
            "topic_title": "Identity Governance",
            "prompt": "What does least privilege mean?",
            "concept": "Access control",
            "explanation": "Grant only the permissions needed.",
            "options": [
                {"text": "Grant only needed access", "is_correct": True},
                {"text": "Grant every user owner access", "is_correct": False},
            ],
        }]

        result = _post(db, payload, key="new-topic-auto-quiz")

        assert len(result.quizzes) == 1
        quiz_result = result.quizzes[0]
        assert quiz_result.created is True
        quiz = db.get(m.Quiz, quiz_result.id)
        assert quiz.topic_id == "identity-governance"
        assert quiz.status == "draft"
        question = db.get(m.Question, result.quiz_question_ids[0])
        assert question.quiz_id == quiz.id
        assert question.topic_id == quiz.topic_id
        assert question.status == "draft"


def test_html_lesson_is_sanitized_stored_as_draft_and_published_to_public_topic(db_factory, monkeypatch):
    with db_factory() as db:
        seed = _seed(db)
        payload = _html_payload(seed)
        raw = b'<h1 class="callout">Cloud</h1><p onclick="alert(1)">Learn <strong>concepts</strong>.</p><script>alert(1)</script><a href="javascript:alert(1)">unsafe</a><pre><code>print("ok")</code></pre>'
        result = _post(db, payload, key="html-onboard", html=raw)

        lesson = result.learning_topics[0]
        topic = db.get(m.Topic, lesson.id)
        assert lesson.status == topic.content_status == "draft"
        assert "<h1 class=" in topic.content_html
        assert "<strong>concepts</strong>" in topic.content_html
        assert "<pre><code>" in topic.content_html
        assert "<script" not in topic.content_html and "alert(1)" not in topic.content_html
        assert "onclick" not in topic.content_html and "javascript:" not in topic.content_html
        assert topic_detail(db, topic)["content_html"] is None

        monkeypatch.setattr(settings, "public_writes_enabled", True)
        status = update_topic_content_status(topic.id, "published", db)
        assert status["status"] == "published"
        assert topic_detail(db, topic)["content_html"] == topic.content_html


def test_html_lesson_edit_updates_content_and_omitted_learning_topics_leave_it_unchanged(db_factory):
    with db_factory() as db:
        seed = _seed(db)
        payload = _html_payload(seed)
        created = _post(db, payload, key="html-create", html=b"<p>First lesson</p>")
        topic_id = created.learning_topics[0].id
        assert db.get(m.Topic, topic_id).content_html == "<p>First lesson</p>"

        edit_payload = _html_payload(seed)
        edit_payload["certificate"]["name"] = "Updated HTML Certificate"
        result = onboard_certificate(
            db, parse_metadata(json.dumps(edit_payload)),
            {"html_0": b"<h2>Updated lesson</h2>"}, method="PUT",
            credential_id=created.certificate_id, idempotency_key="html-edit",
        )
        assert result.learning_topics[0].content_html == "<h2>Updated lesson</h2>"
        assert db.get(m.Topic, topic_id).content_status == "draft"

        omitted = edit_payload.copy()
        omitted["certificate"] = {**omitted["certificate"], "name": "Edit without lesson files"}
        omitted.pop("learning_topics")
        onboard_certificate(
            db, parse_metadata(json.dumps(omitted)), {}, method="PUT",
            credential_id=created.certificate_id, idempotency_key="html-edit-omitted",
        )
        assert db.get(m.Topic, topic_id).content_html == "<h2>Updated lesson</h2>"


@pytest.mark.parametrize("bad_html,expected", [
    (b"\xff\xfe", "UTF-8"),
    (b"<script>alert('unsafe')</script>", "supported content"),
])
def test_invalid_html_upload_returns_field_error_without_saving(db_factory, bad_html, expected):
    with db_factory() as db:
        seed = _seed(db)
        with pytest.raises(HTTPException) as exc:
            _post(db, _html_payload(seed), key="invalid-html", html=bad_html)
        assert exc.value.status_code == 422
        assert "metadata.learning_topics.0.file_part" in exc.value.detail["details"]
        assert expected in exc.value.detail["details"]["metadata.learning_topics.0.file_part"]
        assert db.scalar(select(func.count()).select_from(m.Credential)) == 1
        assert db.get(m.Topic, "html-foundations") is None


def test_html_upload_size_is_validated_with_learning_topic_field_path(db_factory, monkeypatch):
    with db_factory() as db:
        seed = _seed(db)
        monkeypatch.setattr(settings, "max_request_bytes", 12)
        with pytest.raises(HTTPException) as exc:
            _post(db, _html_payload(seed), key="oversized-html", html=b"<p>content is too long</p>")
        assert exc.value.status_code == 422
        assert "metadata.learning_topics.0.file_part" in exc.value.detail["details"]
        assert "size" in exc.value.detail["details"]["metadata.learning_topics.0.file_part"]


def test_html_sanitizer_accepts_full_document_and_strips_head_metadata():
    clean = sanitize_lesson_html(
        b"<!doctype html><html><head><meta charset='utf-8'><title>Lesson</title></head><body><h1>Lesson</h1><p>Body</p></body></html>",
        max_bytes=1000,
    )
    assert "<h1>Lesson</h1>" in clean
    assert "<p>Body</p>" in clean
    assert "<meta" not in clean and "Lesson</title>" not in clean


def test_edit_updates_same_certificate_and_reuses_related_rows(db_factory):
    with db_factory() as db:
        seed = _seed(db)
        created = _post(db, _metadata(seed), key="first-create")
        payload = _metadata(seed)
        payload["certificate"]["name"] = "Azure Administrator Associate (Updated)"
        metadata = parse_metadata(json.dumps(payload))
        result = onboard_certificate(
            db, metadata, {"pdf_0": PDF_BYTES}, method="PUT",
            credential_id=created.certificate_id, idempotency_key="edit-once",
        )
        assert result.certificate_id == created.certificate_id
        assert db.get(m.Credential, created.certificate_id).name.endswith("(Updated)")
        assert db.scalar(select(func.count()).select_from(m.Credential)) == 2
        assert db.scalar(select(func.count()).select_from(m.Question)) == 1
        assert db.scalar(select(func.count()).select_from(m.ExamQuestionSet)) == 1


def test_empty_course_path_creates_a_new_learner_facing_path(db_factory):
    with db_factory() as db:
        seed = _seed(db)
        payload = _metadata(seed)
        payload["course_path_id"] = "   "
        payload["prerequisite_credential_id"] = None

        result = _post(db, payload, key="standalone-certificate")

        assert result.certificate_id is not None
        assert result.path_id is not None
        path = db.get(m.CertificationPath, result.path_id)
        assert path is not None and path.is_published
        assert path.name == payload["certificate"]["name"]
        assert db.scalar(select(func.count()).select_from(m.PathCredential).where(
            m.PathCredential.path_id == result.path_id,
            m.PathCredential.credential_id == result.certificate_id,
        )) == 1
        assert db.scalar(select(func.count()).select_from(m.PathTopic).where(
            m.PathTopic.path_id == result.path_id,
            m.PathTopic.topic_id == "identity-governance",
        )) == 1
        catalog = learning_catalog(db)
        listed_path = next(path for path in catalog["paths"] if path["id"] == result.path_id)
        assert listed_path["provider_name"] == "Microsoft Azure"
        assert listed_path["topics"][0]["id"] == "identity-governance"
        assert listed_path["credentials"][0]["exam_code"] == "AZ-104"
        assert db.scalar(select(func.count()).select_from(m.CredentialPrerequisite).where(
            m.CredentialPrerequisite.credential_id == result.certificate_id
        )) == 0


@pytest.mark.parametrize("change,expected", [
    (lambda p: p["pdf_sources"][0].update({"duration_minutes": 0}), "metadata.pdf_sources.0.duration_minutes"),
    (lambda p: p["pdf_sources"][0].update({"title": ""}), "metadata.pdf_sources.0.title"),
])
def test_invalid_topic_fields_return_field_errors_and_write_nothing(db_factory, change, expected):
    with db_factory() as db:
        seed = _seed(db)
        payload = _metadata(seed)
        change(payload)
        with pytest.raises(HTTPException) as exc:
            _post(db, payload)
        assert exc.value.status_code == 422
        assert expected in exc.value.detail["details"]
        assert db.scalar(select(func.count()).select_from(m.Credential)) == 1
        assert db.get(m.Topic, "identity-governance") is None


def test_invalid_quiz_answer_set_is_rejected_before_any_write(db_factory):
    with db_factory() as db:
        seed = _seed(db)
        payload = _metadata(seed)
        payload["quiz_questions"][0]["options"] = [
            {"text": "Choice A", "is_correct": False},
            {"text": "Choice B", "is_correct": False},
        ]
        with pytest.raises(HTTPException) as exc:
            _post(db, payload)
        assert exc.value.status_code == 422
        assert any("Exactly one" in detail for detail in exc.value.detail["details"].values())
        assert db.scalar(select(func.count()).select_from(m.Credential)) == 1


def test_authentication_and_admin_dependencies_return_401_and_403(db_factory):
    with db_factory() as db:
        request = Request({"type": "http", "method": "POST", "path": "/", "headers": [], "query_string": b"", "path_params": {}})
        with pytest.raises(HTTPException) as unauthenticated:
            get_current_auth_session(request, None, db)
        assert unauthenticated.value.status_code == 401
        learner = m.CloudpathUser(email="learner@example.test", password_hash="unused", is_admin=False)
        with pytest.raises(HTTPException) as forbidden:
            require_admin(learner)
        assert forbidden.value.status_code == 403


def test_idempotency_replays_success_and_rejects_changed_body_for_same_key(db_factory):
    with db_factory() as db:
        seed = _seed(db)
        payload = _metadata(seed)
        first = _post(db, payload, key="same-key")
        retry = _post(db, payload, key="same-key")
        assert first.model_dump(mode="json") == retry.model_dump(mode="json")
        changed = _metadata(seed)
        changed["certificate"]["name"] = "Changed payload"
        with pytest.raises(HTTPException) as exc:
            _post(db, changed, key="same-key")
        assert exc.value.status_code == 409
        assert db.scalar(select(func.count()).select_from(m.Credential)) == 2
        assert db.scalar(select(func.count()).select_from(m.CertificateOnboardingRequest)) == 1


def test_late_failure_rolls_back_certificate_and_all_related_content(db_factory):
    with db_factory() as db:
        seed = _seed(db)
        connection = db.connection()

        def fail_receipt(_conn, _cursor, statement, parameters, _context, _many):
            if "INSERT INTO certificate_onboarding_requests" in statement:
                raise IntegrityError("injected receipt failure", parameters, RuntimeError("test failure"))

        event.listen(connection, "before_cursor_execute", fail_receipt)
        try:
            with pytest.raises(HTTPException) as exc:
                _post(db, _metadata(seed), key="rollback-key")
        finally:
            event.remove(connection, "before_cursor_execute", fail_receipt)
        assert exc.value.status_code == 409
        db.expire_all()
        assert db.scalar(select(func.count()).select_from(m.Credential)) == 1
        assert db.get(m.Topic, "identity-governance") is None
        assert db.scalar(select(func.count()).select_from(m.BlogPost)) == 0
        assert db.scalar(select(func.count()).select_from(m.Question)) == 0
        assert db.scalar(select(func.count()).select_from(m.ExamQuestionSet)) == 0


def test_openapi_describes_both_multipart_onboarding_routes():
    schema = app.openapi()
    for path, verb in (
        ("/api/v1/content/certificates/onboard", "post"),
        ("/api/v1/content/certificates/{credential_id}/onboard", "put"),
    ):
        operation = schema["paths"][path][verb]
        media = operation["requestBody"]["content"]["multipart/form-data"]
        assert media["schema"]["required"] == ["metadata"]
        assert media["schema"]["additionalProperties"]["format"] == "binary"
        assert {"401", "403", "422"}.issubset(operation["responses"])
    metadata_schema = schema["paths"]["/api/v1/content/certificates/onboard"]["post"]["requestBody"]["content"]["multipart/form-data"]["schema"]["properties"]["metadata"]["contentSchema"]
    quiz_schema = metadata_schema["$defs"]["OnboardQuizQuestion"]
    assert "quiz_id" not in quiz_schema["required"]
    assert "quizzes" in schema["components"]["schemas"]["CertificateOnboardResponse"]["properties"]
    assert "learning_topics" in metadata_schema["properties"]
    assert "/api/v1/content/topics/{topic_id}/status" in schema["paths"]
