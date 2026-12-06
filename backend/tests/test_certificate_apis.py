import pytest
from fastapi import HTTPException, Response
from pydantic import ValidationError
from starlette.requests import Request

from app import models as m
from app.api.dependencies import require_owned_learner_request
from app.api.routes.learners import (
    add_provider_certification,
    delete_provider_certification,
    list_provider_certifications,
    require_session_cookie,
    update_provider_certification,
)
from app.schemas.roadmaps import ProviderCertificationIn
from app.services.auth import get_current_auth_session
from test_auth_api import register_verified


def request_for(path: str, learner_id: str, cookie: str | None = None) -> Request:
    headers = [(b"host", b"localhost")]
    if cookie:
        headers.append((b"cookie", f"cloudpath_session={cookie}".encode()))
    return Request({
        "type": "http",
        "method": "GET",
        "scheme": "http",
        "path": path,
        "query_string": b"",
        "headers": headers,
        "path_params": {"learner_id": learner_id},
    })


def create_account(db, email: str, display_name: str):
    response = Response()
    result = register_verified(db, email, "correct horse battery", display_name, response)
    token = response.headers["set-cookie"].split(";", 1)[0].split("=", 1)[1]
    return result, token


def test_vendor_certification_crud_persists_and_checks_auth_ownership(db_factory):
    with db_factory() as db:
        account, token = create_account(db, "cert-owner@example.com", "Casey Learner")
        learner_id = account.user.learner_id
        auth_session = get_current_auth_session(
            request_for(f"/api/v1/learners/{learner_id}/certifications", str(learner_id), token),
            None,
            db,
        )
        assert auth_session.user_id == account.user.id
        require_session_cookie(
            request_for(f"/api/v1/learners/{learner_id}/certifications", str(learner_id), token),
            auth_session,
        )
        with pytest.raises(HTTPException) as missing_cookie:
            require_session_cookie(
                request_for(f"/api/v1/learners/{learner_id}/certifications", str(learner_id)),
                auth_session,
            )
        assert missing_cookie.value.status_code == 401

        own_request = request_for(
            f"/api/v1/learners/{learner_id}/certifications", str(learner_id), token
        )
        assert require_owned_learner_request(own_request, db, account.user) is None

        payload = ProviderCertificationIn(
            provider="AWS",
            credential_name="AWS Certified Solutions Architect – Associate",
            exam_code="saa-c03",
            earned_at="2025-06-15",
        )
        created = add_provider_certification(learner_id, payload, db)
        certification_id = created["id"]
        assert created["exam_code"] == "SAA-C03"
        assert created["verification_status"] == "unverified"
        assert created["source"] == "self_reported"

        db.commit()
    # A separate session proves the vendor certification is durable.
    with db_factory() as db:
        saved = db.get(m.LearnerCredential, certification_id)
        assert saved is not None
        assert saved.learner_id == learner_id
        assert saved.provider == "AWS"
        assert saved.exam_code == "SAA-C03"
        assert saved.source == "self_reported"

        updated = update_provider_certification(
            learner_id,
            certification_id,
            ProviderCertificationIn(
                provider="AWS",
                credential_name="Solutions Architect Associate",
                exam_code="SAA-C03",
                earned_at="2025-06-16",
                expires_at="2028-06-16",
            ),
            db,
        )
        assert updated["credential_name"] == "Solutions Architect Associate"
        assert updated["earned_at"].isoformat() == "2025-06-16"
        assert updated["expires_at"].isoformat() == "2028-06-16"
        assert updated["verification_status"] == "unverified"
        assert updated["source"] == "self_reported"

        duplicate = ProviderCertificationIn(
            provider="AWS",
            credential_name="Solutions Architect Associate",
            exam_code="SAA-C03",
            earned_at="2025-06-16",
            expires_at="2028-06-16",
        )
        with pytest.raises(HTTPException) as conflict:
            add_provider_certification(learner_id, duplicate, db)
        assert conflict.value.status_code == 409

        listed = list_provider_certifications(learner_id, db)
        assert len(listed) == 1
        assert listed[0]["id"] == certification_id

        delete_provider_certification(learner_id, certification_id, db)
        db.commit()
    with db_factory() as db:
        assert db.get(m.LearnerCredential, certification_id) is None
        assert list_provider_certifications(learner_id, db) == []


def test_vendor_certification_requires_identity_and_valid_expiry():
    with pytest.raises(ValidationError):
        ProviderCertificationIn(earned_at="2025-06-15")
    with pytest.raises(ValidationError):
        ProviderCertificationIn(
            provider="AWS", credential_name="Credential", exam_code="EXAM-1",
            earned_at="2025-06-15", expires_at="2025-06-14",
        )


def test_vendor_certification_catalog_link_and_cross_learner_access(db_factory):
    with db_factory() as db:
        owner, owner_token = create_account(db, "cert-owner-2@example.com", "Owner")
        other, _ = create_account(db, "cert-other@example.com", "Other")
        provider = m.Provider(id="aws", slug="aws", name="Amazon Web Services")
        category = m.CredentialCategory(
            provider_id="aws", area="Solutions Architecture", level="Associate", position=0
        )
        db.add_all([provider, category])
        db.flush()
        credential = m.Credential(
            category_id=category.id,
            code="SAA-C03",
            name="AWS Certified Solutions Architect – Associate",
            position=0,
            status="current",
        )
        db.add(credential)
        db.commit()

        record = add_provider_certification(
            owner.user.learner_id,
            ProviderCertificationIn(credential_id=credential.id, earned_at="2025-06-17"),
            db,
        )
        assert record["credential_id"] == credential.id
        assert record["provider_id"] == "aws"
        assert record["provider"] == "Amazon Web Services"

        other_request = request_for(
            f"/api/v1/learners/{owner.user.learner_id}/certifications",
            str(owner.user.learner_id),
        )
        with pytest.raises(HTTPException) as forbidden:
            require_owned_learner_request(other_request, db, other.user)
        assert forbidden.value.status_code == 404

        course_certificate_request = request_for(
            f"/api/v1/learners/{owner.user.learner_id}/certificates",
            str(owner.user.learner_id),
        )
        assert require_owned_learner_request(course_certificate_request, db, owner.user) is None
        with pytest.raises(HTTPException) as course_certificate_forbidden:
            require_owned_learner_request(course_certificate_request, db, other.user)
        assert course_certificate_forbidden.value.status_code == 404

        assert get_current_auth_session(
            request_for(f"/api/v1/learners/{owner.user.learner_id}/certifications",
                        str(owner.user.learner_id), owner_token),
            None,
            db,
        ).user_id == owner.user.id

