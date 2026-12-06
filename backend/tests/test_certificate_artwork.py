from io import BytesIO

import pytest
from fastapi import HTTPException
from PIL import Image
from pypdf import PdfReader

from app import models as m
from app.api.routes.final_exams import certificate_image, download_certificate
from app.api.routes.learner_profile import (
    ProgressShareIn, create_progress_share, certificate_share_card, certificate_share_image,
    revoke_progress_share, _share_artwork_values,
)
from app.services.certificate_artwork import certificate_svg
from test_course_completion_sharing import issue_certificate, share_request


def test_preview_image_and_pdf_use_the_same_selected_certificate_template(db_factory, tmp_path, monkeypatch):
    fixture, certificate = issue_certificate(db_factory, tmp_path, monkeypatch)
    with db_factory() as db:
        image = certificate_image(fixture[0], certificate.id, True, db)
        png = Image.open(BytesIO(image.body))
        assert png.size == (1200, 860)
        pdf_response = download_certificate(fixture[0], certificate.id, db)
        pdf = PdfReader(BytesIO(pdf_response.body))
        page = pdf.pages[0]
        assert float(page.mediabox.width) / float(page.mediabox.height) == pytest.approx(1200 / 860)
        for text in ['Certificate of Achievement', 'Taylor Learner', 'Cloud Foundations', certificate.certificate_number]:
            assert text in page.extract_text()
        assert pdf.metadata.subject == certificate.certificate_number
        assert pdf_response.headers['content-disposition'].endswith('.pdf"')
        assert pdf_response.headers['cache-control'] == 'no-store'
        # Older certificates keep their identity but download the current branded layout.
        saved = db.get(m.LearnerCertificate, certificate.id)
        (tmp_path / saved.storage_key).write_bytes(b'%PDF-old-plain-layout')
        assert 'Certificate of Achievement' in PdfReader(BytesIO(download_certificate(fixture[0], certificate.id, db).body)).pages[0].extract_text()


def test_public_social_image_matches_private_preview_and_open_graph_uses_public_origin(db_factory, tmp_path, monkeypatch):
    from app.core.config import settings
    fixture, certificate = issue_certificate(db_factory, tmp_path, monkeypatch)
    monkeypatch.setattr(settings, 'public_certificate_base_url', 'https://certs.cloudpath.dev')
    fields = {name: True for name in ('certificate_number', 'course_title', 'provider_name', 'learner_display_name', 'score', 'issued_at', 'expires_at')}
    with db_factory() as db:
        share = create_progress_share(fixture[0], ProgressShareIn(certificate_id=certificate.id, fields=fields), share_request(), db)
        assert share['url'].startswith('https://certs.cloudpath.dev/')
        token = share['url'].rsplit('/', 1)[1]
        public = certificate_share_image(token, db)
        private = certificate_image(fixture[0], certificate.id, True, db)
        assert public.body == private.body
        html = certificate_share_card(token, db).body.decode()
        assert f'property="og:image" content="https://certs.cloudpath.dev/api/v1/public/progress-shares/{token}/image.png"' in html
        assert 'summary_large_image' in html
        assert 'localhost' not in html
        revoke_progress_share(fixture[0], share['id'], db)
        with pytest.raises(HTTPException): certificate_share_image(token, db)


def test_image_ownership_name_privacy_and_revocation(db_factory, tmp_path, monkeypatch):
    fixture, certificate = issue_certificate(db_factory, tmp_path, monkeypatch)
    with db_factory() as db:
        other = m.Learner(display_name='Other'); db.add(other); db.commit()
        with pytest.raises(HTTPException) as denied:
            certificate_image(other.id, certificate.id, True, db)
        assert denied.value.status_code == 404
        share = create_progress_share(fixture[0], ProgressShareIn(certificate_id=certificate.id,
            fields={'course_title': True, 'learner_display_name': False}), share_request(), db)
        token = share['url'].rsplit('/', 1)[1]
        svg = certificate_svg(_share_artwork_values(token, db))
        assert 'Taylor Learner' not in svg and 'A Cloudpath learner' in svg
        assert certificate.certificate_number not in svg
        saved = db.get(m.LearnerCertificate, certificate.id); saved.status = 'revoked'; db.commit()
        with pytest.raises(HTTPException) as revoked: certificate_image(fixture[0], certificate.id, True, db)
        assert revoked.value.status_code == 410
        with pytest.raises(HTTPException): certificate_share_image(token, db)
