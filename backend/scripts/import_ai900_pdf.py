"""Import the supplied AI-900 PDF into the existing SQL exam question bank.

Complete text-choice questions are published. Visual questions whose answer
areas are image-only are retained as drafts so the frontend cannot display an
incomplete question or accidentally reveal a marked answer image.
"""
from __future__ import annotations

import argparse
import hashlib
import re
from bisect import bisect_right
from datetime import datetime, timezone
from pathlib import Path

from sqlalchemy import func, select

from app import models as m
from app.database.session import SessionLocal

QUESTION_HEADER = re.compile(r"(?m)^\s*QUESTION\s+NO:\s*(\d+)(?:\s+(HOTSPOT|DRAG\s+DROP))?\s*$", re.I)
OPTION_HEADER = re.compile(r"(?m)^\s*([A-F])\.\s+")
ANSWER_LINE = re.compile(r"(?im)^\s*Answer:\s*([^\n]*)")
EXPLANATION = re.compile(r"(?is)\bExplanation:\s*(.*?)(?=\n\s*Reference:|\Z)")
MEDIA_HINT = re.compile(r"\b(exhibit|diagram|chart|image|graphic|figure shown|table shown|dataset shown|shown below)\b", re.I)


def page_offsets(page_texts: list[str]) -> tuple[str, list[int]]:
    offsets = []
    chunks = []
    total = 0
    for page_text in page_texts:
        offsets.append(total)
        normalized = page_text or ""
        chunks.append(normalized)
        total += len(normalized) + 1
    return "\n".join(chunks), offsets


def _answer_labels(answer_line: str) -> list[str]:
    value = answer_line.strip().upper()
    if not value or not re.fullmatch(r"[A-F](?:\s*,\s*[A-F])*|[A-F]{1,6}", value):
        return []
    return re.findall(r"[A-F]", value)


def _split_options(stem_and_options: str) -> tuple[str, list[dict[str, str]]]:
    matches = list(OPTION_HEADER.finditer(stem_and_options))
    if not matches:
        return stem_and_options.strip(), []
    prompt = stem_and_options[:matches[0].start()].strip()
    choices = []
    for index, match in enumerate(matches):
        end = matches[index + 1].start() if index + 1 < len(matches) else len(stem_and_options)
        text = " ".join(stem_and_options[match.end():end].split())
        if text:
            choices.append({"label": match.group(1).upper(), "text": text})
    return prompt, choices


def parse_questions(page_texts: list[str]) -> list[dict]:
    text, offsets = page_offsets(page_texts)
    headers = list(QUESTION_HEADER.finditer(text))
    questions = []
    section = "AI-900"
    for index, header in enumerate(headers):
        start = header.end()
        end = headers[index + 1].start() if index + 1 < len(headers) else len(text)
        raw = text[start:end].strip()
        page = bisect_right(offsets, header.start())
        # Keep the nearest objective heading as provenance/concept when present.
        prior_page_text = text[:header.start()]
        objective_matches = list(re.finditer(r"(?m)^\s*Topic\s+\d+\s*,\s*(.+?)\s*$", prior_page_text))
        if objective_matches:
            section = objective_matches[-1].group(1).strip()
        answer_match = ANSWER_LINE.search(raw)
        pre_answer = raw[:answer_match.start()].strip() if answer_match else raw
        prompt, choices = _split_options(pre_answer)
        raw_answer = answer_match.group(1).strip() if answer_match else ""
        answer_labels = _answer_labels(raw_answer)
        distinct_answers = list(dict.fromkeys(answer_labels))
        kind_marker = (header.group(2) or "").upper().replace(" ", "_")
        if kind_marker == "HOTSPOT":
            question_type = "yes_no_statements" if re.search(r"for each of the following statements", prompt, re.I) else "hotspot"
        elif kind_marker == "DRAG_DROP":
            question_type = "drag_drop_workflow" if re.search(r"workflow|place .*modules?|process in sequence", prompt, re.I) else "drag_drop_match"
        elif len(distinct_answers) > 1:
            question_type = "multiple_select"
        else:
            question_type = "single_choice"

        explanation_match = EXPLANATION.search(raw[answer_match.end():] if answer_match else "")
        explanation = explanation_match.group(1).strip() if explanation_match else None
        select_count = re.search(r"Which\s+(two|three|four|\d+)\b|select\s+(two|three|four|\d+)\b", prompt, re.I)
        count_token = next((part for part in select_count.groups() if part), None) if select_count else None
        count_map = {"two": 2, "three": 3, "four": 4}
        required_selections = count_map.get(count_token.lower(), int(count_token) if count_token.isdigit() else None) if count_token else None
        needs_visual = bool(MEDIA_HINT.search(prompt))
        original_choice_type = question_type
        if needs_visual and question_type in {"single_choice", "multiple_select"}:
            question_type = "image_choice"
        if question_type in {"hotspot", "yes_no_statements", "drag_drop_match", "drag_drop_workflow"}:
            status = "draft"
            content = {"source_content_incomplete": True, "source_page": page,
                       "reason": "The PDF answer area is visual and needs checked transcription."}
            if question_type == "yes_no_statements":
                content.update({"columns": ["Yes", "No"], "statements": []})
            elif question_type == "drag_drop_match":
                content.update({"reuse_rule": "unspecified_in_pdf_text", "items": [], "answer_areas": []})
            elif question_type == "drag_drop_workflow":
                content.update({"modules": [], "workflow_nodes": [], "connections": [], "reuse_rule": "unspecified_in_pdf_text"})
        else:
            content = {"source_content_incomplete": needs_visual}
            if question_type == "multiple_select":
                content["selection_rule"] = "select the required number of choices"
                content["required_selections"] = required_selections or len(distinct_answers)
            if question_type == "image_choice":
                content["selection_type"] = original_choice_type
                if original_choice_type == "multiple_select":
                    content["required_selections"] = required_selections or len(distinct_answers)
            status = "published" if choices and distinct_answers and set(distinct_answers).issubset({choice["label"] for choice in choices}) and not needs_visual else "draft"
            if needs_visual:
                content["reason"] = "The prompt refers to an exhibit that needs an authored media asset."
                content["media_references"] = []

        source_map = re.search(r"(?is)Answer:\s*(<map>.*?</map>)", raw)
        questions.append({
            "source_question_number": int(header.group(1)),
            "question_type": question_type,
            "prompt": prompt,
            "choices": choices,
            "answer_labels": distinct_answers,
            "raw_pdf_answer": raw_answer,
            "explanation": explanation,
            "concept": section or "AI-900",
            "source_page": page,
            "status": status,
            "instructions": None,
            "note": None,
            "content_json": content,
            "answer_map_markup": source_map.group(1) if source_map else None,
        })
    return questions


def read_pdf(pdf_path: Path) -> tuple[list[str], str, str]:
    try:
        from pypdf import PdfReader
    except ImportError as exc:
        raise SystemExit("PDF import requires pypdf. Install the project dependencies first.") from exc
    raw_bytes = pdf_path.read_bytes()
    reader = PdfReader(str(pdf_path))
    pages = [page.extract_text() or "" for page in reader.pages]
    if not pages or not any(pages):
        raise SystemExit("No selectable text was found in the supplied PDF.")
    return pages, hashlib.sha256(raw_bytes).hexdigest(), str(len(pages))


def _get_ai900_exam(db):
    provider = db.get(m.Provider, "azure")
    if provider is None:
        provider = m.Provider(id="azure", slug="microsoft-azure", name="Microsoft Azure")
        db.add(provider)
        db.flush()
    exam = db.scalar(select(m.CertificationExam).where(
        m.CertificationExam.provider_id == "azure",
        m.CertificationExam.exam_code == "AI-900",
    ))
    if exam is None:
        exam = m.CertificationExam(provider_id="azure", exam_code="AI-900", catalog_key="ai-900",
            name="Microsoft Azure AI Fundamentals", level="Fundamentals", availability="retired")
        db.add(exam)
        db.flush()
    return exam


def import_into_database(questions: list[dict], pdf_name: str, fingerprint: str) -> dict:
    db = SessionLocal()
    try:
        exam = _get_ai900_exam(db)
        existing_sets = db.scalars(select(m.ExamQuestionSet).where(
            m.ExamQuestionSet.exam_id == exam.id, m.ExamQuestionSet.source == "curated"
        ).order_by(m.ExamQuestionSet.version.desc())).all()
        for question_set in existing_sets:
            existing = db.scalars(select(m.ExamQuestion).where(
                m.ExamQuestion.question_set_id == question_set.id,
                m.ExamQuestion.source_document == pdf_name,
            )).all()
            if existing and all((row.content_json or {}).get("source_sha256") == fingerprint for row in existing):
                db.rollback()
                return {"exam_id": str(exam.id), "question_set_id": str(question_set.id), "imported": 0,
                        "already_imported": True, "question_count": len(existing)}
        version = (db.scalar(select(func.max(m.ExamQuestionSet.version)).where(m.ExamQuestionSet.exam_id == exam.id)) or 0) + 1
        question_set = m.ExamQuestionSet(exam_id=exam.id, version=version, status="published",
            source="curated", published_at=datetime.now(timezone.utc))
        db.add(question_set)
        db.flush()
        for item in questions:
            content = dict(item["content_json"])
            content["source_sha256"] = fingerprint
            content["source_pdf_version"] = "11.0"
            row = m.ExamQuestion(
                question_set_id=question_set.id, topic_id=None,
                position=item["source_question_number"] - 1,
                prompt=item["prompt"] or f"AI-900 question {item['source_question_number']}",
                explanation=item["explanation"], concept=item["concept"] or "AI-900",
                difficulty="medium", question_type=item["question_type"],
                instructions=item["instructions"], note=item["note"], content_json=content,
                answer_key_json={"correct_option_labels": item["answer_labels"],
                                 "raw_pdf_answer": item["raw_pdf_answer"],
                                 "answer_map_markup": item["answer_map_markup"]},
                source_document=pdf_name, source_page=item["source_page"],
                source_question_number=item["source_question_number"], status=item["status"],
            )
            db.add(row)
            db.flush()
            choices_by_label = {}
            for choice_position, choice in enumerate(item["choices"]):
                # The existing practice-attempt index permits one correct option.
                # Multi-select answer keys live in answer_key_json and are served
                # only to the grader after that response flow supports the type.
                is_correct = item["question_type"] == "single_choice" and choice["label"] in item["answer_labels"]
                option = m.ExamQuestionOption(question_id=row.id, option_text=choice["text"],
                    position=choice_position, is_correct=is_correct)
                db.add(option)
                choices_by_label[choice["label"]] = option
            db.flush()
            if item["question_type"] == "multiple_select":
                row.answer_key_json = {**row.answer_key_json,
                    "correct_option_ids": [str(choices_by_label[label].id) for label in item["answer_labels"] if label in choices_by_label]}
            if item["question_type"] == "single_choice":
                row.answer_key_json = {**row.answer_key_json,
                    "correct_option_ids": [str(choices_by_label[label].id) for label in item["answer_labels"] if label in choices_by_label]}
        db.commit()
        published = sum(question["status"] == "published" for question in questions)
        return {"exam_id": str(exam.id), "question_set_id": str(question_set.id),
                "imported": len(questions), "published": published, "draft": len(questions) - published,
                "already_imported": False}
    except Exception:
        db.rollback()
        raise
    finally:
        db.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("pdf", nargs="?", type=Path, default=Path(__file__).resolve().parents[2] / "ai-900.pdf")
    parser.add_argument("--dry-run", action="store_true", help="Parse and report without writing to SQL")
    args = parser.parse_args()
    if not args.pdf.is_file():
        raise SystemExit(f"PDF not found: {args.pdf}")
    pages, fingerprint, page_count = read_pdf(args.pdf)
    questions = parse_questions(pages)
    if len(questions) < 100:
        raise SystemExit(f"Only {len(questions)} question headers parsed from {page_count} pages; refusing partial import.")
    published = sum(question["status"] == "published" for question in questions)
    types = {}
    for question in questions:
        types[question["question_type"]] = types.get(question["question_type"], 0) + 1
    print(f"PDF: {args.pdf.name} ({page_count} pages; SHA-256 {fingerprint})")
    print(f"Parsed questions: {len(questions)}; published: {published}; draft for content review: {len(questions)-published}")
    print("Question types:", ", ".join(f"{key}={value}" for key, value in sorted(types.items())))
    if args.dry_run:
        return
    result = import_into_database(questions, args.pdf.name, fingerprint)
    print(result)


if __name__ == "__main__":
    main()
