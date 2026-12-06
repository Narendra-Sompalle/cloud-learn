"""PDF extraction for onboarding; the uploaded bytes are never persisted."""
from io import BytesIO

from pypdf import PdfReader


def extract_pdf_text(data: bytes) -> str:
    if not data.startswith(b"%PDF-"):
        raise ValueError("File does not have a valid PDF signature")
    try:
        reader = PdfReader(BytesIO(data), strict=True)
        text = "\n\n".join((page.extract_text() or "") for page in reader.pages).strip()
    except Exception as exc:
        raise ValueError("PDF could not be read or is encrypted") from exc
    if not text:
        raise ValueError("PDF contains no selectable text; run OCR before uploading a scanned PDF")
    return text
