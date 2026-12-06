"""One certificate design for owner previews, PDFs, and public social images."""
from datetime import datetime
from html import escape
from io import BytesIO
import textwrap

import cairosvg
from pypdf import PdfReader, PdfWriter


def certificate_values(certificate, include_name=True):
    from app.services.certificates import certificate_validity_status
    return {
        "learner_display_name": certificate.learner_name_snapshot if include_name else "A Cloudpath learner",
        "course_title": certificate.course_title_snapshot,
        "provider_name": certificate.provider_name_snapshot,
        "certificate_number": certificate.certificate_number,
        "issued_at": certificate.issued_at.isoformat(), "expires_at": certificate.expires_at.isoformat(),
        "score": float(certificate.score_percentage), "score_detail": f"{certificate.score}/{certificate.total_questions}",
        "completion_source": certificate.completion_source, "status": certificate_validity_status(certificate),
    }


def _date(value):
    try:
        return datetime.fromisoformat(str(value).replace("Z", "+00:00")).strftime("%B %d, %Y").replace(" 0", " ")
    except (ValueError, TypeError):
        return ""


def certificate_svg(values):
    def label(text, x, y, size=20, color="#526e58", weight="normal", anchor="middle", italic=False):
        return f'<text x="{x}" y="{y}" font-size="{size}" fill="{color}" font-weight="{weight}" text-anchor="{anchor}" font-style="{"italic" if italic else "normal"}">{escape(str(text))}</text>'

    parts = ['<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="860" viewBox="0 0 1200 860">',
        '<defs><linearGradient id="paper" x1="0" y1="1" x2="1" y2="0"><stop stop-color="#ffffff"/><stop offset=".7" stop-color="#f7faf5"/><stop offset="1" stop-color="#f7f0de"/></linearGradient></defs>',
        '<rect width="1200" height="860" rx="14" fill="#fff"/>',
        '<rect x="12" y="12" width="1176" height="836" rx="10" fill="url(#paper)" stroke="#c9d9c8"/>',
        '<rect x="23" y="23" width="1154" height="814" rx="6" fill="none" stroke="#dce8d9"/>',
        '<g font-family="DejaVu Sans, sans-serif">',
        '<circle cx="435" cy="84" r="28" fill="#eaf2e7"/><path d="M421 90h28c13-1 12-18 1-19-4-16-27-15-30 0-13 2-12 18 1 19z" fill="none" stroke="#56805b" stroke-width="2.4"/>',
        label("CLOUDPATH", 485, 81, 25, weight="bold", anchor="start"),
        label("LEARNING ACHIEVEMENT", 485, 103, 10, weight="bold", anchor="start"),
        '<path d="M225 142h750" stroke="#dce8d9"/>',
        label("CERTIFICATE OF COMPLETION", 600, 180, 14, weight="bold"),
        label("Certificate of Achievement", 600, 242, 43, "#344b3c"),
        label("This certificate is presented to", 600, 288, 18, italic=True)]
    name = str(values.get("learner_display_name", "A Cloudpath learner"))
    name_lines = textwrap.wrap(name, width=46) or [name]
    for index, line in enumerate(name_lines[:2]):
        parts.append(label(line, 600, 349 + index * 35, 44 if len(name_lines) == 1 else 32, weight="bold"))
    parts += ['<path d="M320 392h560" stroke="#cbd9ca"/>',
              label("for successfully completing the learning course", 600, 425, 18, italic=True)]
    course = str(values.get("course_title", "Cloudpath course"))
    course_lines = textwrap.wrap(course, width=56) or [course]
    for index, line in enumerate(course_lines[:2]):
        parts.append(label(line, 600, 470 + index * 30, 29 if len(course_lines) == 1 else 24, "#344b3c", "bold"))
    if values.get("completion_source"):
        basis = "and passing its required topic quizzes." if values["completion_source"] == "topic_quizzes" else "and passing the course final examination."
        parts.append(label(basis, 600, 536, 17, italic=True))
    if "provider_name" in values:
        parts += ['<rect x="415" y="555" width="370" height="35" rx="17" fill="#edf3ea"/>', label(values["provider_name"], 600, 578, 16)]
    parts.append('<path d="M75 615h1050M75 700h1050" stroke="#d9e4d7"/>')
    columns = []
    for key, title in [("issued_at", "ISSUED"), ("expires_at", "VALID THROUGH")]:
        if key in values:
            columns.append((title, _date(values[key])))
    if "score" in values:
        title = "TOPIC QUIZ SCORE" if values.get("completion_source") == "topic_quizzes" else "FINAL EXAM SCORE"
        score = f'{float(values["score"]):.0f}%'
        if values.get("score_detail"):
            score = f'{values["score_detail"]} · {score}'
        columns.append((title, score))
    for index, (title, value) in enumerate(columns):
        x = 75 + 1050 * (index + .5) / len(columns)
        parts += [label(title, x, 643, 11, weight="bold"), label(value, x, 676, 17, "#344b3c", "bold")]
    if "certificate_number" in values:
        parts += [label("CERTIFICATE ID", 75, 738, 11, weight="bold", anchor="start"), label(values["certificate_number"], 75, 766, 15, anchor="start")]
    if values.get("status"):
        status = "VALID"
        if values["status"] in {"revoked", "expired"}:
            status = str(values["status"]).upper()
        parts += ['<rect x="1000" y="735" width="118" height="43" rx="5" fill="none" stroke="#56805b"/>', label(status, 1059, 763, 15, weight="bold")]
    parts += [label("Verify the current certificate status with Cloudpath.", 600, 809, 12), '</g></svg>']
    return ''.join(parts)


def artwork_png(values):
    return cairosvg.svg2png(bytestring=certificate_svg(values).encode())


def artwork_pdf(values):
    source = cairosvg.svg2pdf(bytestring=certificate_svg(values).encode())
    writer = PdfWriter()
    writer.append_pages_from_reader(PdfReader(BytesIO(source)))
    writer.add_metadata({"/Title": str(values.get("course_title", "Cloudpath certificate")),
                         "/Author": "Cloudpath", "/Subject": str(values.get("certificate_number", ""))})
    target = BytesIO(); writer.write(target)
    return target.getvalue()
