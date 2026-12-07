import uuid
import re
import base64
import html
import json
import posixpath
import zipfile
from datetime import datetime, timezone
from typing import Literal
from io import BytesIO
from fastapi import APIRouter, Depends, File, Form, Header, HTTPException, Query, Request, UploadFile
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session
from app import models as m
from app.database.session import get_db
from app.schemas import ErrorResponse, LinkIn, PathIn, PathTopicsIn, TopicIn
from app.schemas.content import (
    AdminCredentialIn, AdminExamIn, AdminExamQuestionSetIn, AdminQuestionIn,
    BlogCreate, BlogUpdate, TopicCreate, ProviderCreate,
    PathCredentialsIn, CredentialRecommendationsIn,
)
from app.api.dependencies import page, topic_detail, write_enabled
from app.schemas.responses import (
    BlogResponse,
    BlogWriteResponse,
    IDSlugResponse,
    IDUpdatedResponse,
    QuizStatusResponse,
    TopicContentStatusResponse,
    ReplacePathTopicsResponse,
    UUIDResponse,
)
from app.schemas.onboarding import CertificateOnboardMetadata, CertificateOnboardResponse
from app.schemas.roadmaps import AdminRoadmapIn
from app.services.certificate_onboarding import (
    delete_certificate_onboarding,
    onboard_certificate,
    parse_metadata,
)
from app.services.roadmap_links import (
    link_roadmap_step,
    roadmap_step_credential_id,
    roadmap_step_id_for_credential,
)
from app.services.auth import require_admin
from app.core.config import settings
from app.infrastructure.storage import validate_image, validate_video
from app.services.lesson_html import sanitize_lesson_html
from app.services.practice_question_html import html_has_response_controls, normalize_html_answer_key
from pypdf import PdfReader

# Content mutations are exclusively for authenticated administrators. Public
# catalog and learner-facing reads remain on the catalog/learner routers.
router = APIRouter(dependencies=[Depends(require_admin)])


def _zip_member_name(parent: str, reference: str) -> str:
    reference = reference.replace("\\", "/").split("#", 1)[0].split("?", 1)[0]
    if reference.startswith("/") or re.match(r"^[a-zA-Z][a-zA-Z0-9+.-]*:", reference):
        raise ValueError("Archive references must be relative file paths")
    name = posixpath.normpath(posixpath.join(posixpath.dirname(parent), reference))
    if name == ".." or name.startswith("../"):
        raise ValueError("Archive references cannot leave the ZIP folder")
    return name


def _zip_find_member(archive: zipfile.ZipFile, path: str) -> str:
    """Resolve common ZIP path variations without allowing path traversal."""
    normalized = posixpath.normpath(path.replace("\\", "/"))
    while normalized.startswith("./"):
        normalized = normalized[2:]
    names = [name.replace("\\", "/") for name in archive.namelist() if not name.endswith("/")]
    exact = next((name for name in names if name == normalized), None)
    if exact:
        return exact
    casefolded = [name for name in names if name.casefold() == normalized.casefold()]
    if len(casefolded) == 1:
        return casefolded[0]
    # ZIP tools sometimes add a containing directory even when metadata paths
    # are written relative to the package root. Resolve a unique suffix only.
    suffix = "/" + normalized.casefold()
    suffixed = [name for name in names if name.casefold().endswith(suffix)]
    if len(suffixed) == 1:
        return suffixed[0]
    if len(casefolded) > 1 or len(suffixed) > 1:
        raise ValueError(f"ZIP path is ambiguous: {path}")
    raise KeyError(path)


def _zip_json(archive: zipfile.ZipFile, path: str) -> dict | list:
    try:
        member = _zip_find_member(archive, path)
    except KeyError as exc:
        raise ValueError(f"JSON file was not found in the ZIP: {path}") from exc
    try:
        raw = archive.read(member).decode("utf-8-sig").strip()
    except UnicodeDecodeError as exc:
        raise ValueError(f"JSON file is not UTF-8 encoded: {member}") from exc
    # Accept the fenced JSON commonly returned by chat tools, while keeping
    # the package itself a normal JSON file.
    raw = re.sub(r"^```(?:json)?\s*|\s*```$", "", raw, flags=re.IGNORECASE)
    try:
        value = json.loads(raw)
    except json.JSONDecodeError as exc:
        raise ValueError(
            f"Invalid JSON in {member} at line {exc.lineno}, column {exc.colno}: {exc.msg}"
        ) from exc
    if not isinstance(value, (dict, list)):
        raise ValueError(f"JSON file must contain an object or array: {path}")
    return value


def _zip_questions(archive: zipfile.ZipFile, value, metadata_path: str, topic_title: str) -> list[dict]:
    if isinstance(value, str):
        value = _zip_json(archive, _zip_member_name(metadata_path, value))
    questions = value.get("questions", []) if isinstance(value, dict) else value
    if not isinstance(questions, list):
        raise ValueError(f"Questions for {topic_title} must be a JSON array")
    result = []
    for index, question in enumerate(questions):
        if not isinstance(question, dict):
            raise ValueError(f"Question {index + 1} for {topic_title} must be an object")
        options = question.get("options")
        if not isinstance(options, list) or len(options) < 2:
            raise ValueError(f"Question {index + 1} for {topic_title} needs at least two options")
        mapped = []
        correct_indices = []
        for option_index, option in enumerate(options):
            if isinstance(option, dict):
                text = str(option.get("text", option.get("label", ""))).strip()
                correct = bool(option.get("is_correct", option.get("correct", False)))
            else:
                text = str(option).strip()
                correct = False
            if not text:
                raise ValueError(f"Question {index + 1} for {topic_title} has an empty option")
            mapped.append({"text": text, "is_correct": correct})
            if correct:
                correct_indices.append(option_index)
        answer = question.get("answer_index", question.get("correct_option_index", question.get("answer")))
        answer_key = question.get("answer_key")
        answer_ids = answer_key.get("option_ids", []) if isinstance(answer_key, dict) else []
        if answer is None and isinstance(answer_ids, list) and answer_ids:
            correct_indices = [
                option_index for option_index, option in enumerate(options)
                if isinstance(option, dict) and str(option.get("id", option.get("option_id", ""))) in {str(value) for value in answer_ids}
            ]
        if answer is not None:
            if isinstance(answer, str) and len(answer) == 1 and answer.isalpha():
                answer = ord(answer.upper()) - ord("A")
            try:
                correct_indices = [int(answer)]
            except (TypeError, ValueError):
                raise ValueError(f"Question {index + 1} for {topic_title} has an invalid answer index")
        if len(correct_indices) != 1 or not 0 <= correct_indices[0] < len(mapped):
            raise ValueError(f"Question {index + 1} for {topic_title} must identify exactly one correct option")
        mapped = [dict(option, is_correct=i == correct_indices[0]) for i, option in enumerate(mapped)]
        prompt = str(question.get("prompt", "")).strip()
        concept = str(question.get("concept", "")).strip()
        explanation = str(question.get("explanation", "")).strip()
        if not prompt or not concept or not explanation:
            raise ValueError(f"Question {index + 1} for {topic_title} needs prompt, concept, and explanation")
        result.append({"topic_title": topic_title, "prompt": prompt, "concept": concept, "explanation": explanation, "options": mapped, "answer": correct_indices[0]})
    return result


def _legacy_practice_question(item: dict) -> dict:
    """Adapt PDF-extraction JSON records into the normal practice-question shape."""
    raw_preview = item.get("content_preview")
    if not isinstance(raw_preview, str) or not raw_preview.strip():
        return item

    lines = raw_preview.replace("\r\n", "\n").replace("\r", "\n").split("\n")
    option_pattern = re.compile(r"^\s*([A-J])\.\s*(.*?)\s*$", re.IGNORECASE)
    metadata_pattern = re.compile(
        r"^(?:---\s*PAGE\s+\d+\s*---|Correct\s+Answer\s*:|Section\s*:|Explanation(?:/Reference)?\s*:|References\s*:)",
        re.IGNORECASE,
    )
    content_lines = []
    marker_answer = ""
    for line in lines:
        stripped = line.strip()
        answer_match = re.match(r"^Correct\s+Answer\s*:\s*(.*)$", stripped, re.IGNORECASE)
        if answer_match:
            marker_answer = answer_match.group(1).strip()
            break
        if metadata_pattern.match(stripped):
            break
        if re.match(r"^https?://", stripped, re.IGNORECASE):
            continue
        # PDF extraction often inserts a repeated publisher URL or checksum.
        if re.fullmatch(r"[A-F0-9]{20,}", stripped, re.IGNORECASE):
            continue
        content_lines.append(line.rstrip())

    parsed_options: list[dict] = []
    prompt_lines: list[str] = []
    active_option: dict | None = None
    for line in content_lines:
        match = option_pattern.match(line)
        if match:
            active_option = {"id": match.group(1).upper(), "text": match.group(2).strip()}
            parsed_options.append(active_option)
        elif active_option is not None:
            if line.strip():
                active_option["text"] = f"{active_option['text']} {line.strip()}".strip()
        else:
            prompt_lines.append(line)

    prompt = "\n".join(prompt_lines).strip()
    prompt = re.sub(r"\n{3,}", "\n\n", prompt)
    existing_prompt = item.get("prompt")
    if isinstance(existing_prompt, str) and existing_prompt.strip():
        prompt = existing_prompt.strip()

    answer_candidate = item.get("correct_answer")
    answer_text = answer_candidate.strip() if isinstance(answer_candidate, str) else ""
    if not re.fullmatch(r"[A-J](?:[\s,;/]+[A-J])*|[A-J]{2,}", answer_text, re.IGNORECASE):
        answer_text = marker_answer
    answer_letters = re.findall(r"[A-J]", answer_text.upper()) if answer_text else []
    option_ids = {option["id"] for option in parsed_options}
    answer_letters = list(dict.fromkeys(letter for letter in answer_letters if letter in option_ids))

    if parsed_options and not (isinstance(item.get("options"), list) and item["options"]):
        item = {**item, "options": parsed_options}
    if prompt and not (isinstance(item.get("prompt"), str) and item["prompt"].strip()):
        item = {**item, "prompt": prompt}
    if answer_letters and not item.get("answer_key"):
        item = {**item, "answer_key": {"option_ids": answer_letters}}
    if not item.get("concept") and item.get("section"):
        item = {**item, "concept": str(item["section"]).strip()}

    if not item.get("type") and not item.get("question_type"):
        lead = " ".join(content_lines[:6]).casefold()
        if re.search(r"yes\s+if the statement|yes/no", lead):
            question_type = "yes_no_statements"
        elif re.search(r"\bdrag\s+(?:and\s+)?drop\b", lead):
            question_type = "drag_drop_match"
        elif re.search(r"\bhotspot\b|hot\s+area|drop-down|dropdown", lead):
            question_type = "hotspot"
        elif len(answer_letters) > 1:
            question_type = "multiple_select"
        else:
            question_type = "single_choice"
        item = {**item, "question_type": question_type}

    if not item.get("source_question_number") and item.get("question_number") is not None:
        item = {**item, "source_question_number": item["question_number"]}
    return item


def _canonical_question_type(value) -> str:
    raw = re.sub(r"[\s-]+", "_", str(value or "single_choice").strip().lower())
    return {
        "yes_no": "yes_no_statements",
        "yes_no_statement": "yes_no_statements",
        "true_false": "yes_no_statements",
        "multi_select": "multiple_select",
        "multiple_answer": "multiple_select",
        "drag_and_drop": "drag_drop_match",
        "drag_drop": "drag_drop_match",
        "drag_and_drop_match": "drag_drop_match",
        "matching": "drag_drop_match",
        "match": "drag_drop_match",
        "workflow": "drag_drop_workflow",
        "drop_down": "dropdown",
        "hot_spot": "hotspot",
    }.get(raw, raw)


def _html_practice_answer_key(answer_key, markup: str) -> dict:
    """Normalize JSON answer-key variants to the response map emitted by HTML controls."""
    if not isinstance(answer_key, dict):
        answer_key = {"answer": answer_key} if answer_key is not None else {}
    responses = answer_key.get("responses")
    if isinstance(responses, dict) and responses:
        return {str(key): value for key, value in responses.items()}
    matches = answer_key.get("matches")
    if isinstance(matches, dict) and matches:
        return {str(key): value for key, value in matches.items()}
    if isinstance(matches, list) and matches:
        mapped = {}
        for pair in matches:
            if not isinstance(pair, dict):
                continue
            target = pair.get("target_id", pair.get("target"))
            item = pair.get("item_id", pair.get("item"))
            if target is not None and item is not None:
                mapped[str(target)] = str(item)
        if mapped:
            return mapped

    option_ids = answer_key.get("option_ids")
    control_groups: list[tuple[str, str]] = []
    control_types: dict[str, set[str]] = {}
    for tag in re.findall(r"<input\b[^>]*>", markup, re.IGNORECASE):
        attrs = {name.lower(): html.unescape(value or "") for name, _, value in re.findall(
            r"([\w:-]+)\s*=\s*(['\"])(.*?)\2", tag, re.IGNORECASE | re.DOTALL
        )}
        kind = attrs.get("type", "text").lower()
        if kind not in {"radio", "checkbox", "text", "number"}:
            continue
        group = attrs.get("data-response-id") or attrs.get("data-statement-id") or attrs.get("name") or "answer"
        value = attrs.get("data-option-id") or attrs.get("value")
        if value:
            control_groups.append((group, value))
            control_types.setdefault(group, set()).add(kind)
    for match in re.finditer(r"<select\b([^>]*)>(.*?)</select\s*>", markup, re.IGNORECASE | re.DOTALL):
        attrs = {name.lower(): html.unescape(value or "") for name, _, value in re.findall(
            r"([\w:-]+)\s*=\s*(['\"])(.*?)\2", match.group(1), re.IGNORECASE | re.DOTALL
        )}
        group = attrs.get("data-response-id") or attrs.get("data-statement-id") or attrs.get("name") or "answer"
        control_types.setdefault(group, set()).add("select")
        for option_match in re.finditer(r"<option\b([^>]*)>", match.group(2), re.IGNORECASE | re.DOTALL):
            option_attrs = {name.lower(): html.unescape(value or "") for name, _, value in re.findall(
                r"([\w:-]+)\s*=\s*(['\"])(.*?)\2", option_match.group(1), re.IGNORECASE | re.DOTALL
            )}
            value = option_attrs.get("data-option-id") or option_attrs.get("value")
            if value:
                control_groups.append((group, value))
    if isinstance(option_ids, list) and option_ids:
        selected_ids = {str(value).strip().casefold() for value in option_ids}
        groups: dict[str, list[str]] = {}
        for group, value in control_groups:
            if value.casefold() in selected_ids:
                groups.setdefault(group, []).append(value)
        if groups:
            normalized = {}
            for group, values in groups.items():
                is_multiple = "checkbox" in control_types.get(group, set())
                normalized[group] = values if is_multiple or len(values) > 1 else values[0]
            return normalized
        # Do not publish an unscorable question when option IDs cannot be tied
        # to a value the learner's HTML form can submit.
        return {}

    # Permit concise schemas such as {"answer":"b"}, or a legacy scalar.
    if "answer" in answer_key:
        group = next(iter(control_types), "answer")
        value = answer_key["answer"]
        return {group: value}
    if len(answer_key) == 1:
        return {str(key): value for key, value in answer_key.items()}
    return answer_key


def _zip_practice_questions(archive: zipfile.ZipFile, value, metadata_path: str) -> tuple[list[dict], list[dict]]:
    questions_path = metadata_path
    if isinstance(value, str):
        questions_path = _zip_find_member(archive, _zip_member_name(metadata_path, value))
        value = _zip_json(archive, questions_path)
    questions = value.get("questions", []) if isinstance(value, dict) else value
    if not isinstance(questions, list):
        raise ValueError("Full-exam practice questions must be a JSON array")
    result = []
    needs_review = []

    def review_entry(item, number, kind, reason, html_markup=None):
        item_content = item.get("content") if isinstance(item.get("content"), dict) else {}
        raw_options = item.get("options", item.get("choices", item.get("answer_options", item_content.get("options", []))))
        if not isinstance(raw_options, list):
            raw_options = []
        preview_prompt = next((str(item.get(key)).strip() for key in (
            "prompt", "question", "question_text", "stem", "question_statement",
        ) if isinstance(item.get(key), str) and item.get(key).strip()), "")
        html_content = html_markup or next((item.get(key) for key in (
            "question_html", "question_content", "html",
        ) if isinstance(item.get(key), str) and item.get(key).strip()), None)
        if not html_content and re.search(
            r"<(?:section|div|p|table|input|select|button|ol|ul|figure|img|video|fieldset|label)\b", preview_prompt, re.I
        ):
            html_content, preview_prompt = preview_prompt, ""
        safe_html = None
        if isinstance(html_content, str) and html_content.strip():
            try:
                markup = _inline_zip_images(archive, questions_path, html_content)
                markup = _inline_zip_videos(archive, questions_path, markup)
            except ValueError:
                markup = html_content
            try:
                safe_html = sanitize_lesson_html(
                    markup.encode("utf-8"), max_bytes=settings.max_certificate_onboarding_bytes, question=True
                )
            except ValueError:
                safe_html = None
        preview_content = item.get("content") if isinstance(item.get("content"), dict) else {}
        try:
            preview_content = _inline_zip_question_image(archive, questions_path, preview_content)
        except ValueError:
            # Keep the source reference visible in admin review when an image
            # is missing or invalid; the question remains unscored.
            pass
        return {
            "id": item.get("id"), "source_question_number": number, "type": kind,
            "reason": reason, "source_file": questions_path,
            "preview": {
                "prompt": preview_prompt,
                "question_html": safe_html,
                "content": preview_content,
                "answer_key": item.get("answer_key") if isinstance(item.get("answer_key"), dict) else {},
                "case_study": item.get("case_study"),
                "options": [
                    str(option.get("text", option.get("label", option.get("value", ""))) if isinstance(option, dict) else option)
                    for option in raw_options
                ],
                "instructions": str(item.get("instructions") or ""),
                "note": str(item.get("note") or ""),
            },
        }

    for index, question in enumerate(questions):
        if not isinstance(question, dict):
            raise ValueError(f"Practice question {index + 1} must be an object")
        question = _legacy_practice_question(question)
        raw_question_type = re.sub(r"[\s-]+", "_", str(question.get("type", question.get("question_type", "single_choice"))).strip().lower())
        question_type = _canonical_question_type(raw_question_type)
        source_number = question.get("source_question_number", index + 1)
        review_note = question.get("review_note")
        question_content = question.get("content") if isinstance(question.get("content"), dict) else {}
        question_content = dict(question_content)
        if raw_question_type in {"matching", "match"}:
            question_content.setdefault("answer_mode", "dropdown")
        for canonical, aliases in {
            "statements": ("statements", "rows"),
            "items": ("items", "draggable_items", "drag_items", "modules"),
            "answer_areas": ("answer_areas", "drop_targets", "targets", "answer_targets"),
            "hotspots": ("hotspots", "hot_areas"),
            "sentence_completion": ("sentence_completion", "sentence", "completion_text"),
        }.items():
            if canonical not in question_content:
                value = next((question_content.get(alias) for alias in aliases if question_content.get(alias) is not None), None)
                if value is None:
                    value = next((question.get(alias) for alias in aliases if question.get(alias) is not None), None)
                if value is not None:
                    question_content[canonical] = value
        if "image" not in question_content:
            image_ref = question_content.get("image_file", question.get("image_file", question.get("image")))
            if image_ref is not None:
                question_content["image"] = image_ref
        if question.get("case_study"):
            question_content = {**question_content, "case_study": question["case_study"]}
        explicit_html = next((candidate for candidate in (
            question.get("question_html"), question.get("question_content"), question.get("html"),
            question_content.get("question_html"), question_content.get("html"),
            question.get("content") if isinstance(question.get("content"), str) else None,
        ) if isinstance(candidate, str) and candidate.strip()), None)
        question_html = explicit_html or next((candidate for candidate in (
            question.get("prompt"), question.get("question"),
        ) if isinstance(candidate, str) and re.search(
            r"<(?:section|div|p|table|input|select|button|ol|ul|figure|img|video|fieldset|label)\b", candidate, re.I
        )), None)
        if question.get("needs_manual_review") or question.get("needs_review") is True:
            needs_review.append(review_entry(question, source_number, question_type, review_note or "Question is flagged for manual review", question_html))
            continue
        answer_key = question.get("answer_key")
        if not isinstance(answer_key, dict) or not answer_key:
            answer = question.get("answer")
            if isinstance(answer, dict):
                answer_key = answer
            elif answer is not None:
                answer_key = {"answer": answer}
            elif isinstance(answer_key, (str, list)) and answer_key:
                answer_key = {"answer": answer_key}
        question_content = _inline_zip_question_image(archive, questions_path, question_content)
        if isinstance(question_html, str) and question_html.strip():
            supported_types = {"single_choice", "multiple_select", "yes_no_statements", "drag_drop_match", "drag_drop_workflow", "image_choice", "hotspot"}
            question_type = question_type if question_type in supported_types else "single_choice"
            question_html = _inline_zip_images(archive, questions_path, question_html)
            question_html = _inline_zip_videos(archive, questions_path, question_html)
            try:
                safe_question_html = sanitize_lesson_html(
                    question_html.encode("utf-8"), max_bytes=settings.max_certificate_onboarding_bytes, question=True
                )
            except ValueError as exc:
                raise ValueError(f"Practice question {index + 1} has invalid question_html: {exc}") from exc
            answer_key = normalize_html_answer_key(
                answer_key if answer_key else question.get("correct_answer", question.get("answer")),
                question_html,
            )
            if not html_has_response_controls(safe_question_html):
                needs_review.append(review_entry(
                    question,
                    source_number,
                    question_type,
                    "HTML contains question text but no answer controls; add named radio/checkbox/select inputs or interactive hotspot/drop targets",
                    safe_question_html,
                ))
                continue
            if not answer_key:
                needs_review.append(review_entry(
                    question,
                    source_number,
                    question_type,
                    "HTML question needs an answer_key that matches its named controls",
                    safe_question_html,
                ))
                continue
            concept = str(question.get("concept") or "General").strip()
            difficulty = str(question.get("difficulty", "medium")).strip().lower()
            if difficulty not in {"easy", "medium", "hard"}:
                difficulty = "medium"
            question_out = {
                "question_type": question_type,
                "prompt": str(question.get("prompt") or "Interactive question"),
                "question_html": safe_question_html,
                "concept": concept,
                "difficulty": difficulty,
                "options": [],
                "answer_key": answer_key,
                "content": question_content,
                "instructions": question.get("instructions"),
                "note": question.get("note"),
                "explanation": question.get("explanation"),
            }
            if question.get("source_page") is not None:
                try:
                    question_out["source_page"] = max(1, int(question["source_page"]))
                except (TypeError, ValueError) as exc:
                    raise ValueError(f"Practice question {index + 1} has an invalid source_page") from exc
            try:
                question_out["source_question_number"] = int(source_number)
            except (TypeError, ValueError):
                question_out["source_question_number"] = index + 1
            result.append(question_out)
            continue
        if question_type == "yes_no_statements":
            statements = question_content.get("statements")
            responses = answer_key.get("responses") if isinstance(answer_key, dict) else None
            valid_statements = (
                isinstance(statements, list) and bool(statements)
                and all(isinstance(statement, dict)
                        and str(statement.get("id", "")).strip()
                        and str(statement.get("text", "")).strip()
                        for statement in statements)
            )
            statement_ids = [str(statement["id"]).strip() for statement in statements] if valid_statements else []
            normalized_responses = (
                {str(key).strip(): str(value).strip().lower() for key, value in responses.items()}
                if isinstance(responses, dict) else {}
            )
            if (not valid_statements or len(set(statement_ids)) != len(statement_ids)
                    or set(normalized_responses) != set(statement_ids)
                    or any(value not in {"yes", "no"} for value in normalized_responses.values())):
                if not valid_statements:
                    reason = "content.statements is missing or empty. The PDF Hot Area was extracted as an image, so include each visible statement as structured text."
                else:
                    reason = "answer_key.responses must contain a Yes/No answer for every content.statements ID."
                needs_review.append(review_entry(
                    question, source_number, question_type,
                    reason,
                    question_html,
                ))
                continue
            try:
                parsed_number = int(source_number)
            except (TypeError, ValueError):
                parsed_number = index + 1
            result.append({
                "question_type": "yes_no_statements",
                "prompt": str(question.get("prompt") or "Review each statement and choose Yes or No."),
                "concept": str(question.get("concept") or "General").strip(),
                "difficulty": str(question.get("difficulty", "medium")).strip().lower()
                    if str(question.get("difficulty", "medium")).strip().lower() in {"easy", "medium", "hard"}
                    else "medium",
                "options": [],
                "answer_key": {"responses": normalized_responses},
                "content": {**question_content, "statements": [
                    {"id": str(statement["id"]).strip(), "text": str(statement["text"]).strip()}
                    for statement in statements
                ]},
                "instructions": question.get("instructions"),
                "note": question.get("note"),
                "explanation": question.get("explanation"),
                "source_page": question.get("source_page"),
                "source_question_number": parsed_number,
            })
            continue
        if question_type == "dropdown":
            dropdowns = question_content.get("responses")
            expected = answer_key.get("responses") if isinstance(answer_key, dict) else None
            response_ids = [str(row.get("id", "")).strip() for row in dropdowns if isinstance(row, dict)] if isinstance(dropdowns, list) else []
            valid = bool(response_ids) and len(response_ids) == len(dropdowns) and all(response_ids) and len(set(response_ids)) == len(response_ids)
            if valid:
                valid = isinstance(expected, dict) and set(expected) == set(response_ids)
            if valid:
                for row in dropdowns:
                    choices = row.get("options")
                    ids = [str(choice.get("id", "")).strip() for choice in choices if isinstance(choice, dict)] if isinstance(choices, list) else []
                    if not ids or len(ids) != len(choices) or not all(ids) or len(set(ids)) != len(ids) or str(expected[row["id"]]) not in ids:
                        valid = False
                        break
            if not valid:
                needs_review.append(review_entry(question, source_number, question_type, "Dropdown questions need options and one answer-key selection for every response", question_html))
                continue
            try:
                parsed_number = int(source_number)
            except (TypeError, ValueError):
                parsed_number = index + 1
            question_out = {
                "question_type": "dropdown",
                "prompt": str(question.get("prompt") or "Complete each dropdown response."),
                "concept": str(question.get("concept") or "General").strip(),
                "difficulty": str(question.get("difficulty", "medium")).strip().lower() if str(question.get("difficulty", "medium")).strip().lower() in {"easy", "medium", "hard"} else "medium",
                "options": [], "answer_key": {"responses": {str(key): str(value) for key, value in expected.items()}},
                "content": question_content, "instructions": question.get("instructions"),
                "note": question.get("note"), "explanation": question.get("explanation"),
                "source_page": question.get("source_page"), "source_question_number": parsed_number,
            }
            result.append(question_out)
            continue
        if question_type in {"hotspot", "drag_drop_match", "drag_drop_workflow"}:
            raw_responses = answer_key.get("responses") if isinstance(answer_key, dict) else None
            raw_matches = answer_key.get("matches") if isinstance(answer_key, dict) else None
            responses = {}
            if isinstance(raw_responses, dict):
                responses = {str(key).strip(): str(value).strip() for key, value in raw_responses.items()}
            elif isinstance(raw_matches, dict):
                responses = {str(key).strip(): str(value).strip() for key, value in raw_matches.items()}
            elif isinstance(raw_matches, list):
                for match in raw_matches:
                    if isinstance(match, dict):
                        target = match.get("target_id", match.get("target"))
                        item = match.get("item_id", match.get("item"))
                        if target is not None and item is not None:
                            responses[str(target).strip()] = str(item).strip()
            if question_type in {"drag_drop_match", "drag_drop_workflow"}:
                areas = question_content.get("answer_areas", question_content.get("workflow_nodes", []))
                if question_type == "drag_drop_workflow" and isinstance(areas, list):
                    areas = [area for area in areas if isinstance(area, dict) and area.get("kind") == "answer_slot"]
                items = question_content.get("items", question_content.get("modules", []))
                target_ids = {
                    str(area.get("id", area.get("target_id", ""))).strip()
                    for area in areas if isinstance(area, dict)
                } if isinstance(areas, list) else set()
                item_ids = {
                    str(item.get("id", item.get("item_id", ""))).strip()
                    for item in items if isinstance(item, dict)
                } if isinstance(items, list) else set()
                if set(responses).issubset(item_ids) and set(responses.values()).issubset(target_ids):
                    responses = {target: item for item, target in responses.items()}
                valid = bool(target_ids and item_ids and set(responses) == target_ids
                             and set(responses.values()).issubset(item_ids)
                             and (question_content.get("reuse_items") is True or len(set(responses.values())) == len(responses)))
            else:
                statements = question_content.get("statements")
                hotspots = question_content.get("hotspots")
                sentence = question_content.get("sentence_completion")
                if isinstance(statements, list) and statements:
                    ids = {str(item.get("id", "")).strip() for item in statements if isinstance(item, dict) and str(item.get("text", "")).strip()}
                    valid = len(ids) == len(statements) and bool(ids) and set(responses) == ids
                elif isinstance(hotspots, list) and hotspots:
                    ids = {str(item.get("id", "")).strip() for item in hotspots if isinstance(item, dict)}
                    valid = bool(question_content.get("image")) and len(ids) == len(hotspots) and bool(ids) and set(responses) == {"hotspot"} and responses.get("hotspot") in ids
                elif sentence and isinstance(question.get("options"), list):
                    valid = set(responses) == {"blank-1"} and bool(responses["blank-1"])
                else:
                    valid = False
            if not valid:
                needs_review.append(review_entry(
                    question, source_number, question_type,
                    "This interactive question needs complete answer areas, choices, and a matching answer key",
                    question_html,
                ))
                continue
            result.append({
                "question_type": question_type,
                "prompt": str(question.get("prompt") or "Complete the interactive question."),
                "concept": str(question.get("concept") or "General").strip(),
                "difficulty": str(question.get("difficulty", "medium")).strip().lower()
                    if str(question.get("difficulty", "medium")).strip().lower() in {"easy", "medium", "hard"}
                    else "medium",
                "options": [],
                "answer_key": {"responses": responses},
                "content": question_content,
                "instructions": question.get("instructions"),
                "note": question.get("note"),
                "explanation": question.get("explanation"),
                "source_page": question.get("source_page"),
                "source_question_number": int(source_number) if str(source_number).isdigit() else index + 1,
            })
            continue
        if question_type not in {"single_choice", "multiple_select", "multiple_choice", "image_choice"}:
            answer_key = question.get("answer_key") if isinstance(question.get("answer_key"), dict) else {}
            responses = answer_key.get("responses") if isinstance(answer_key.get("responses"), dict) else {}
            usable_responses = {
                str(key): str(value).strip()
                for key, value in responses.items()
                if str(value).strip().casefold() not in {"", "verified via explanation", "selected from options"}
            }
            if question_type == "yes_no_statements":
                reason = (
                    "Yes/No answer values are present, but the statement text is missing from content.statements"
                    if usable_responses
                    else "Statement text and scorable Yes/No answers are missing"
                )
            elif question_type == "hotspot":
                reason = "Hotspot question is missing structured statement rows, dropdown responses, or image hotspots with a matching answer key"
            elif question_type in {"drag_drop_match", "drag_drop_workflow"}:
                reason = "Drag-and-drop items, targets, and a scorable matching answer key are missing"
            else:
                reason = f"Question type '{question_type}' is not supported for scoring"
            needs_review.append(review_entry(question, source_number, question_type, reason, question_html))
            continue
        question_type = "multiple_select" if question_type in {"multiple_select", "multiple_choice"} else "image_choice" if question_type == "image_choice" else "single_choice"
        options = question.get("options", question_content.get("options"))
        if not isinstance(options, list) or not 2 <= len(options) <= 10:
            normalized_prompt = re.sub(r"\s+", "", str(question.get("prompt", ""))).casefold()
            if "hotspot" in normalized_prompt or "selectyesif" in normalized_prompt:
                reason = "Question is labeled single_choice, but its prompt describes a Hotspot/Yes–No interaction and has no options"
            elif isinstance(question.get("content_preview"), str):
                reason = "The content_preview does not contain at least two complete answer options; include the full question and choices in the JSON"
            else:
                reason = "Question needs complete question_html (or HTML in prompt) plus an answer_key, or two to ten separate options"
            needs_review.append(review_entry(question, source_number, question_type, reason, question_html))
            continue
        labels = [str(option.get("text", option.get("label", "")) if isinstance(option, dict) else option).strip() for option in options]
        if any(not label for label in labels) or len({label.casefold() for label in labels}) != len(labels):
            needs_review.append(review_entry(question, source_number, question_type, "Question has empty or duplicate options", question_html))
            continue
        if question_type == "image_choice" and not question_content.get("image"):
            needs_review.append(review_entry(
                question, source_number, question_type,
                "Image-choice question needs a readable image in content.image",
                question_html,
            ))
            continue
        answer = question.get("answer_index", question.get("correct_option_index", question.get("answer")))
        answer_key = question.get("answer_key")
        answer_indices = []
        if answer is None and isinstance(answer_key, dict):
            answer_ids = answer_key.get("option_ids", [])
            if isinstance(answer_ids, list) and answer_ids:
                answer_indices = [
                    i for i, option in enumerate(options)
                    if isinstance(option, dict) and any(str(option.get("id", "")) == str(answer_id) for answer_id in answer_ids)
                ]
                if len(answer_indices) != len(answer_ids):
                    answer_indices = []
            elif isinstance(answer_key.get("option_id"), str):
                answer = next(
                    (i for i, option in enumerate(options)
                     if isinstance(option, dict) and str(option.get("id", "")) == answer_key["option_id"]),
                    None,
                )
        elif answer is None and isinstance(answer_key, str):
            answer = next(
                (i for i, option in enumerate(options)
                 if isinstance(option, dict) and str(option.get("id", "")) == answer_key),
                answer_key,
            )
        if answer is not None:
            raw_answers = answer if isinstance(answer, list) else [answer]
            for raw_answer in raw_answers:
                if isinstance(raw_answer, str) and len(raw_answer) == 1 and raw_answer.isalpha():
                    raw_answer = ord(raw_answer.upper()) - ord("A")
                try:
                    answer_indices.append(int(raw_answer))
                except (TypeError, ValueError):
                    answer_indices = []
                    break
        answer_indices = list(dict.fromkeys(answer_indices))
        if not answer_indices or any(i < 0 or i >= len(labels) for i in answer_indices):
            needs_review.append(review_entry(question, source_number, question_type, "Correct option IDs or answer key are missing or invalid", question_html))
            continue
        if question_type == "single_choice" and len(answer_indices) != 1:
            needs_review.append(review_entry(question, source_number, question_type, "Single-choice questions need exactly one correct answer", question_html))
            continue
        prompt = str(question.get("prompt", "")).strip()
        concept = str(question.get("concept") or "General").strip()
        difficulty = str(question.get("difficulty", "medium")).strip().lower()
        if not prompt or not concept or difficulty not in {"easy", "medium", "hard"}:
            needs_review.append(review_entry(question, source_number, question_type, "Prompt, concept, or difficulty is missing/invalid", question_html))
            continue
        mapped_options = [
            {"id": str(option.get("id") or f"choice-{option_index + 1}") if isinstance(option, dict) else f"choice-{option_index + 1}",
             "label": labels[option_index], "choice_label": chr(65 + option_index), "position": option_index}
            for option_index, option in enumerate(options)
        ]
        if question_type == "multiple_select" and len(answer_indices) > 1:
            question_content = {**question_content, "required_selections": len(answer_indices)}
        question_out = {
            "question_type": question_type, "prompt": prompt, "concept": concept,
            "difficulty": difficulty, "options": mapped_options,
            "answer_key": [mapped_options[i]["id"] for i in answer_indices],
            "content": question_content,
            "instructions": question.get("instructions"), "note": question.get("note"),
            "explanation": question.get("explanation"),
        }
        source_page = question.get("source_page")
        if source_page is not None:
            try:
                question_out["source_page"] = max(1, int(source_page))
            except (TypeError, ValueError) as exc:
                raise ValueError(f"Practice question {index + 1} has an invalid source_page") from exc
        try:
            question_out["source_question_number"] = int(source_number)
        except (TypeError, ValueError):
            question_out["source_question_number"] = index + 1
        result.append(question_out)
    return result, needs_review


def _inline_zip_images(archive: zipfile.ZipFile, html_path: str, markup: str) -> str:
    pattern = re.compile(r"(<img\b[^>]*?\bsrc\s*=\s*)(['\"])(.*?)\2", re.IGNORECASE | re.DOTALL)
    def replace(match):
        source = html.unescape(match.group(3).strip())
        if source.startswith("data:image/"):
            return match.group(0)
        try:
            image_path = _zip_member_name(html_path, source)
            image = archive.read(image_path)
        except (ValueError, KeyError) as exc:
            raise ValueError(f"Image referenced by {html_path} was not found: {source}") from exc
        mime = {".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp"}.get(posixpath.splitext(image_path)[1].lower())
        if not mime or not validate_image(image, mime):
            raise ValueError(f"Image must be a valid PNG, JPEG, or WebP file: {image_path}")
        data_url = f"data:{mime};base64,{base64.b64encode(image).decode('ascii')}"
        return f"{match.group(1)}{match.group(2)}{data_url}{match.group(2)}"
    return pattern.sub(replace, markup)


def _inline_zip_videos(archive: zipfile.ZipFile, html_path: str, markup: str) -> str:
    pattern = re.compile(r"(<(?:video|source)\b[^>]*?\bsrc\s*=\s*)(['\"])(.*?)\2", re.IGNORECASE | re.DOTALL)
    mime_by_extension = {".mp4": "video/mp4", ".webm": "video/webm", ".ogv": "video/ogg", ".ogg": "video/ogg"}

    def replace(match):
        source = html.unescape(match.group(3).strip())
        if source.startswith("data:video/"):
            return match.group(0)
        try:
            video_path = _zip_member_name(html_path, source)
            video = archive.read(video_path)
        except (ValueError, KeyError) as exc:
            raise ValueError(f"Video referenced by {html_path} was not found: {source}") from exc
        mime = mime_by_extension.get(posixpath.splitext(video_path)[1].lower())
        if not mime or not validate_video(video, mime):
            raise ValueError(f"Video must be a valid MP4, WebM, or Ogg video file: {video_path}")
        data_url = f"data:{mime};base64,{base64.b64encode(video).decode('ascii')}"
        return f"{match.group(1)}{match.group(2)}{data_url}{match.group(2)}"

    return pattern.sub(replace, markup)


def _inline_zip_question_image(archive: zipfile.ZipFile, question_path: str, content: dict) -> dict:
    """Resolve a question image path from the package into a self-contained data URL."""
    content = dict(content)
    image = content.get("image")
    if isinstance(image, str):
        image = {"url": image}
    if not isinstance(image, dict):
        return content
    image = dict(image)
    reference = image.get("url", image.get("file", image.get("path")))
    if not isinstance(reference, str) or not reference.strip() or reference.startswith("data:image/"):
        content["image"] = image
        return content
    image_path = _zip_member_name(question_path, reference)
    try:
        image_bytes = archive.read(image_path)
    except KeyError as exc:
        raise ValueError(f"Image referenced by {question_path} was not found: {reference}") from exc
    mime = {".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp"}.get(posixpath.splitext(image_path)[1].lower())
    if not mime or not validate_image(image_bytes, mime):
        raise ValueError(f"Question image must be a valid PNG, JPEG, or WebP file: {image_path}")
    image["url"] = f"data:{mime};base64,{base64.b64encode(image_bytes).decode('ascii')}"
    content["image"] = image
    return content


@router.post("/api/v1/content/certificates/inspect-zip", tags=["content"])
async def inspect_certificate_zip(file: UploadFile = File(...), db: Session = Depends(get_db)):
    """Safely extract a certificate package for admin preview; this does not save data."""
    if not str(file.filename or "").lower().endswith(".zip"):
        raise HTTPException(415, "Upload a .zip file")
    raw = await file.read(settings.max_certificate_zip_bytes + 1)
    if len(raw) > settings.max_certificate_zip_bytes:
        raise HTTPException(413, "ZIP archive exceeds the configured upload limit")
    try:
        archive = zipfile.ZipFile(BytesIO(raw))
        infos = [item for item in archive.infolist() if not item.is_dir()]
        names = [item.filename.replace("\\", "/") for item in infos]
        if len(names) != len(set(names)):
            raise ValueError("ZIP contains duplicate file names")
        if any(name.startswith("/") or ".." in name.split("/") for name in names):
            raise ValueError("ZIP contains an unsafe file path")
        if sum(item.file_size for item in infos) > settings.max_certificate_expanded_bytes:
            raise ValueError("ZIP expands beyond the configured content limit")
        archive_names = set(names)
        manifest_names = {"metadata.json", "manifest.json", "certificate.json"}
        manifest_path = next((name for name in manifest_names if name in archive_names), None)
        if manifest_path is None:
            # Accept a ZIP created from the package folder itself, which adds
            # one or more enclosing directory components to every entry.
            manifest_candidates = [
                name for name in names
                if posixpath.basename(name).casefold() in manifest_names
            ]
            if manifest_candidates:
                shallowest = min(name.count("/") for name in manifest_candidates)
                nearest = [name for name in manifest_candidates if name.count("/") == shallowest]
                if len(nearest) == 1:
                    manifest_path = nearest[0]
                else:
                    raise ValueError(
                        "ZIP contains multiple possible root metadata files: "
                        + ", ".join(nearest[:8])
                    )
        if manifest_path is None:
            raise ValueError("ZIP must include one metadata.json, manifest.json, or certificate.json file")
        manifest = _zip_json(archive, manifest_path)
        if not isinstance(manifest, dict):
            raise ValueError("The certificate manifest must be a JSON object")
        # Accept both the onboarding manifest's `certificate` object and the
        # Gemini exam metadata shape (`exam: {provider, name, code}`).
        certificate = manifest.get("certificate", manifest.get("exam", manifest))
        if not isinstance(certificate, dict):
            raise ValueError("The manifest certificate field must be an object")
        raw_topics = manifest.get("topics", [])
        if isinstance(raw_topics, list) and raw_topics and all(isinstance(item, str) for item in raw_topics):
            topic_files = [_zip_member_name(manifest_path, item) for item in raw_topics]
            raw_topics = []
            for topic_file in topic_files:
                topic_metadata = _zip_json(archive, topic_file)
                if not isinstance(topic_metadata, dict):
                    raise ValueError(f"Topic metadata must be an object: {topic_file}")
                topic_metadata.setdefault("metadata_file", topic_file)
                raw_topics.append(topic_metadata)
        if not raw_topics:
            raw_topics = []
            for name in names:
                if name.lower().endswith(".json") and name != manifest_path and "/topics/" in f"/{name.lower()}":
                    topic_metadata = _zip_json(archive, name)
                    if isinstance(topic_metadata, dict):
                        topic_metadata.setdefault("metadata_file", name)
                        raw_topics.append(topic_metadata)
        if not isinstance(raw_topics, list):
            raise ValueError("The manifest topics field must be an array")
        topics = []
        for index, item in enumerate(raw_topics):
            if not isinstance(item, dict):
                raise ValueError(f"Topic metadata {index + 1} must be an object")
            metadata_path = str(item.get("metadata_file", manifest_path))
            topic_file_stem = posixpath.splitext(posixpath.basename(metadata_path))[0]
            topic_title = str(item.get("topic_title", item.get("topic", item.get("name", "")))).strip()
            title = str(item.get("title", item.get("lesson_title", topic_title))).strip()
            html_ref = item.get("html_file", item.get("html"))
            if isinstance(html_ref, dict):
                html_ref = html_ref.get("file")
            # ZIPs may use the conventional layout without duplicating file
            # paths in every topic JSON: topics/<slug>.json pairs with
            # lessons/<slug>.html and questions/topics/<slug>.json.
            if not html_ref and metadata_path != manifest_path:
                topic_dir = posixpath.dirname(metadata_path)
                package_dir = posixpath.dirname(topic_dir)
                lesson_candidate = next((candidate for candidate in (
                    posixpath.join(package_dir, f"lessons/{topic_file_stem}.html"),
                    posixpath.join(package_dir, f"lessons/{topic_file_stem}.htm"),
                ) if candidate in archive_names), None)
                if lesson_candidate:
                    html_ref = posixpath.relpath(lesson_candidate, topic_dir)
            if not topic_title or not title or not isinstance(html_ref, str):
                raise ValueError(f"Topic {index + 1} needs topic_title, title, and html_file")
            html_path = _zip_member_name(metadata_path, html_ref)
            try:
                markup = archive.read(html_path).decode("utf-8")
            except (KeyError, UnicodeDecodeError) as exc:
                raise ValueError(f"Could not read UTF-8 HTML lesson: {html_path}") from exc
            markup = _inline_zip_images(archive, html_path, markup)
            if not re.search(r"<video\b", markup, re.IGNORECASE):
                video_ref = item.get("video_file")
                video_path = _zip_member_name(metadata_path, video_ref) if isinstance(video_ref, str) and video_ref else None
                if video_path is None and metadata_path != manifest_path:
                    video_stem = posixpath.splitext(posixpath.basename(metadata_path))[0]
                    video_path = next((candidate for candidate in (
                        f"videos/{video_stem}.mp4", f"videos/{video_stem}.webm",
                        f"videos/{video_stem}.ogv", f"videos/{video_stem}.ogg",
                    ) if candidate in archive_names), None)
                if video_path:
                    relative_video = posixpath.relpath(video_path, posixpath.dirname(html_path))
                    markup += f'<video controls preload="metadata"><source src="{html.escape(relative_video, quote=True)}"></video>'
            markup = _inline_zip_videos(archive, html_path, markup)
            slug = str(item.get("slug") or re.sub(r"[^a-z0-9]+", "-", topic_title.lower()).strip("-"))
            duration = item.get("duration_minutes", item.get("estimated_minutes", item.get("estimated_time_minutes", 10)))
            try:
                duration = max(1, min(100000, int(duration)))
            except (TypeError, ValueError):
                raise ValueError(f"Topic {topic_title} has an invalid duration")
            questions = item.get("questions_file", item.get("questions", item.get("quiz_file", [])))
            if not questions and metadata_path != manifest_path:
                conventional_questions = posixpath.join(
                    posixpath.dirname(posixpath.dirname(metadata_path)),
                    f"questions/topics/{topic_file_stem}.json",
                )
                if conventional_questions in archive_names:
                    questions = _zip_json(archive, conventional_questions)
            topics.append({
                "topic_title": topic_title, "title": title, "slug": slug,
                "summary": str(item.get("summary", "")), "duration_minutes": duration,
                "content_html": markup,
                "quiz_questions": _zip_questions(archive, questions, metadata_path, topic_title),
            })
        if not topics:
            raise ValueError("The ZIP must include at least one topic metadata entry")
        html_total = sum(len(topic["content_html"].encode("utf-8")) for topic in topics)
        if html_total > settings.max_certificate_onboarding_bytes:
            raise ValueError("Lessons and embedded images exceed the configured upload limit")
        practice_ref = manifest.get("practice_questions_file")
        if practice_ref is None and isinstance(manifest.get("practice_bank"), dict):
            practice_ref = manifest["practice_bank"].get("questions_file", manifest["practice_bank"].get("questions"))
        if practice_ref is None:
            conventional_practice = posixpath.join(
                posixpath.dirname(manifest_path),
                "questions/practice-exam/practice-exam.json",
            )
            if conventional_practice in archive_names:
                practice_ref = conventional_practice
        practice_questions, practice_questions_needing_review = (
            _zip_practice_questions(archive, practice_ref, manifest_path) if practice_ref else ([], [])
        )
        provider_id = str(certificate.get("provider_id", "")).strip()
        if not provider_id:
            provider_name = str(certificate.get("provider_name", certificate.get("provider", ""))).strip()
            provider_id = db.scalar(select(m.Provider.id).where(func.lower(m.Provider.name) == provider_name.casefold())) or ""
        area = str(certificate.get("area", certificate.get("subject_area", ""))).strip()
        level = str(certificate.get("level", "")).strip()
        code = str(certificate.get("code", certificate.get("exam_code", ""))).strip()
        name = str(certificate.get("name", certificate.get("certificate_name", ""))).strip()
        category = db.scalar(select(m.CredentialCategory).where(
            m.CredentialCategory.provider_id == provider_id,
            m.CredentialCategory.area == area,
            m.CredentialCategory.level == level,
        )) if provider_id and area and level else None
        existing_credential = None
        if category is not None:
            identity = m.Credential.code == code if code else m.Credential.name == name
            existing_credential = db.scalar(select(m.Credential).where(
                m.Credential.category_id == category.id,
                identity,
            ).order_by(m.Credential.position, m.Credential.id).limit(1))
        cover_image = None
        cover_image_ref = certificate.get("cover_image_file", certificate.get("image_file", certificate.get("cover_image", manifest.get("cover_image_file", manifest.get("cover_image")))))
        cover_image_alt = str(certificate.get("cover_image_alt", manifest.get("cover_image_alt", "Course cover image")))
        if isinstance(cover_image_ref, dict):
            cover_image_alt = str(cover_image_ref.get("alt", cover_image_alt))
            cover_image_ref = cover_image_ref.get("file")
        if isinstance(cover_image_ref, str) and cover_image_ref.strip():
            cover_image_path = _zip_member_name(manifest_path, cover_image_ref)
            if cover_image_path not in archive_names:
                raise ValueError(f"Cover image was not found in the ZIP: {cover_image_path}")
            suffix = posixpath.splitext(cover_image_path)[1].lower()
            image_mime = {".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp"}.get(suffix)
            image_bytes = archive.read(cover_image_path)
            if not image_mime or len(image_bytes) > settings.max_logo_bytes or not validate_image(image_bytes, image_mime):
                raise ValueError("The cover image must be a valid PNG, JPEG, or WEBP image within the configured size limit")
            cover_image = {
                "file_part": "cover_image",
                "filename": posixpath.basename(cover_image_path),
                "mime_type": image_mime,
                "alt_text": cover_image_alt,
                "preview_data_url": f"data:{image_mime};base64,{base64.b64encode(image_bytes).decode('ascii')}",
            }
        return {
            "certificate": {
                "provider_id": provider_id,
                "provider_name": certificate.get("provider_name", certificate.get("provider", "")),
                "name": certificate.get("name", certificate.get("certificate_name", "")),
                "code": certificate.get("code", certificate.get("exam_code", "")),
                "level": certificate.get("level", ""),
                "area": certificate.get("area", certificate.get("subject_area", "")),
                "url": certificate.get("url", ""),
                "cover_image": cover_image,
            },
            "existing_certificate_id": str(existing_credential.id) if existing_credential else None,
            "topics": topics,
            "practice_questions": practice_questions,
            "practice_questions_needing_review": practice_questions_needing_review,
        }
    except (zipfile.BadZipFile, ValueError) as exc:
        raise HTTPException(422, {"code": "invalid_certificate_zip", "message": str(exc)}) from exc
    finally:
        await file.close()


@router.post("/api/v1/content/providers", tags=["content"], status_code=201, response_model=dict)
def create_provider(payload: ProviderCreate, db: Session = Depends(get_db)):
    """Create or reuse a certification vendor/provider for universal onboarding."""
    write_enabled()
    name = payload.name.strip()
    if not name or len(name) > 200:
        raise HTTPException(422, "Provider name must contain 1 to 200 characters")
    existing = db.scalar(select(m.Provider).where(func.lower(m.Provider.name) == name.lower()))
    if existing:
        return {"id": existing.id, "slug": existing.slug, "name": existing.name}
    slug = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")[:120]
    if not slug:
        raise HTTPException(422, "Provider name must include letters or numbers")
    provider_id = slug[:50]
    if db.get(m.Provider, provider_id) or db.scalar(select(m.Provider).where(m.Provider.slug == slug)):
        suffix = uuid.uuid4().hex[:8]
        provider_id = f"{slug[:41]}-{suffix}"
        slug = f"{slug[:110]}-{suffix}"
    provider = m.Provider(id=provider_id, slug=slug, name=name)
    db.add(provider)
    db.commit()
    db.refresh(provider)
    return {"id": provider.id, "slug": provider.slug, "name": provider.name}


_ONBOARD_OPENAPI = {
    "requestBody": {
        "required": True,
        "content": {
            "multipart/form-data": {
                "schema": {
                    "type": "object",
                    "required": ["metadata"],
                    "properties": {
                        "metadata": {
                            "type": "string",
                            "description": "JSON string matching CertificateOnboardMetadata. HTML lesson file parts are named by learning_topics[].file_part; legacy PDF sources remain supported through pdf_sources[].file_part.",
                            "contentMediaType": "application/json",
                            "contentSchema": CertificateOnboardMetadata.model_json_schema(),
                            "example": '{"certificate":{"provider_id":"azure","name":"Azure Fundamentals","code":"AZ-900","area":"Cloud","level":"Fundamentals","status":"current"},"learning_topics":[{"topic_title":"Cloud Concepts","title":"Cloud Concepts","slug":"cloud-concepts","file_part":"html_0","summary":"An introduction to cloud concepts.","duration_minutes":10}]}'
                        }
                    },
                    "additionalProperties": {"type": "string", "format": "binary", "description": "HTML lesson or legacy PDF file part; its name must match the metadata file_part"},
                },
                "encoding": {"metadata": {"contentType": "application/json"}},
            }
        },
    }
}


async def _onboard_request_files(request: Request, metadata: CertificateOnboardMetadata) -> dict[str, bytes]:
    try:
        form = await request.form()
    except Exception as exc:
        raise HTTPException(422, detail={"code": "validation_error", "message": "Could not parse multipart form", "details": {"request": "Send multipart/form-data with a JSON metadata part"}}) from exc
    files: dict[str, bytes] = {}
    total = 0
    for name, value in form.multi_items():
        if name == "metadata":
            continue
        if not hasattr(value, "read") or not hasattr(value, "filename"):
            raise HTTPException(422, detail={"code": "validation_error", "message": "Unexpected multipart field", "details": {f"form.{name}": "Only metadata and named content file parts are accepted"}})
        if name in files:
            raise HTTPException(422, detail={"code": "validation_error", "message": "Duplicate content file part", "details": {f"files.{name}": "Each file part name must be unique"}})
        filename = str(value.filename or "").lower()
        html_index = next((i for i, source in enumerate(metadata.learning_topics) if source.file_part == name), None)
        pdf_index = next((i for i, source in enumerate(metadata.pdf_sources) if source.file_part == name), None)
        cover_image = metadata.cover_image_file_part == name
        if html_index is not None and not filename.endswith(".html"):
            field = f"metadata.learning_topics.{html_index}.file_part"
            raise HTTPException(422, detail={"code": "validation_error", "message": "Invalid HTML lesson file type", "details": {field: "Upload an .html file for this topic"}})
        if pdf_index is not None and not filename.endswith(".pdf"):
            field = f"metadata.pdf_sources.{pdf_index}.file_part"
            raise HTTPException(422, detail={"code": "validation_error", "message": "Invalid PDF source file type", "details": {field: "Upload a .pdf file for this source"}})
        if cover_image and value.content_type != metadata.cover_image_mime_type:
            raise HTTPException(415, detail={"code": "validation_error", "message": "Cover image content type does not match ZIP metadata", "details": {f"files.{name}": "Upload the declared PNG, JPEG, or WEBP image"}})
        if html_index is None and pdf_index is None and not cover_image and not (filename.endswith(".pdf") or filename.endswith(".html")):
            raise HTTPException(422, detail={"code": "validation_error", "message": "Invalid lesson file type", "details": {f"files.{name}": "Upload an .html lesson file"}})
        upload_limit = settings.max_logo_bytes if cover_image else settings.max_certificate_onboarding_bytes
        data = await value.read(upload_limit + 1)
        total += len(data)
        if len(data) > upload_limit or total > settings.max_certificate_onboarding_bytes:
            field = f"metadata.learning_topics.{html_index}.file_part" if html_index is not None else f"metadata.pdf_sources.{pdf_index}.file_part" if pdf_index is not None else f"files.{name}"
            raise HTTPException(413, detail={"code": "request_too_large", "message": "Uploaded content files exceed the configured request size", "details": {field: "Reduce the file size"}})
        if cover_image and not validate_image(data, metadata.cover_image_mime_type or ""):
            raise HTTPException(415, detail={"code": "validation_error", "message": "Invalid cover image", "details": {f"files.{name}": "Image bytes must match the declared type"}})
        files[name] = data
        await value.close()
    if metadata.cover_image_file_part and metadata.cover_image_file_part not in files:
        raise HTTPException(422, detail={"code": "validation_error", "message": "Cover image file is missing", "details": {f"files.{metadata.cover_image_file_part}": "Include the cover image file part from the ZIP preview"}})
    return files


@router.post(
    "/api/v1/content/certificates/onboard",
    tags=["content"],
    status_code=201,
    response_model=CertificateOnboardResponse,
    openapi_extra=_ONBOARD_OPENAPI,
    responses={401: {"model": ErrorResponse}, 403: {"model": ErrorResponse}, 409: {"model": ErrorResponse}, 413: {"model": ErrorResponse}, 422: {"model": ErrorResponse}},
    summary="Create a certificate and its optional learning content atomically",
)
async def onboard_new_certificate(
    request: Request,
    metadata: str = Form(..., description="JSON object with certificate, optional HTML learning_topics, and optional questions"),
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
    db: Session = Depends(get_db),
):
    write_enabled()
    payload = parse_metadata(metadata)
    files = await _onboard_request_files(request, payload)
    certificate = payload.certificate
    # Preserve the original create-mode idempotency hash if this request is
    # retried after its credential was linked to the roadmap on first success.
    if idempotency_key and db.get(m.CertificateOnboardingRequest, idempotency_key.strip()):
        return onboard_certificate(db, payload, files, method="POST", idempotency_key=idempotency_key)
    if payload.journey_step_id:
        selected_step = db.scalar(
            select(m.CertificationJourneyStep)
            .join(m.CertificationJourney, m.CertificationJourney.id == m.CertificationJourneyStep.journey_id)
            .where(m.CertificationJourneyStep.id == payload.journey_step_id)
        )
        if selected_step is None:
            raise HTTPException(422, "Selected certification roadmap step does not exist")
        journey = selected_step.journey
        normalize = lambda value: "".join(char for char in (value or "").casefold() if char.isalnum())
        if journey.provider_id != certificate.provider_id:
            raise HTTPException(422, "Selected roadmap certification belongs to a different provider")
        same_step_code = bool(certificate.code) and normalize(certificate.code) == normalize(selected_step.exam)
        same_step_name = normalize(certificate.name) == normalize(selected_step.name)
        if not (same_step_code or same_step_name):
            raise HTTPException(422, "Certificate details do not match the selected roadmap step")
        linked_credential_id = roadmap_step_credential_id(db, selected_step.id)
        existing = db.get(m.Credential, linked_credential_id) if linked_credential_id else None
        if existing is None:
            categories = db.scalars(select(m.CredentialCategory).where(
                m.CredentialCategory.provider_id == journey.provider_id
            )).all()
            category_ids = [item.id for item in categories]
            identity = m.Credential.code == certificate.code if certificate.code else m.Credential.name.ilike(certificate.name)
            existing = db.scalar(select(m.Credential).where(
                m.Credential.category_id.in_(category_ids or [None]), identity
            ).order_by(m.Credential.position, m.Credential.id).limit(1))
            if existing is None:
                existing = db.scalar(select(m.Credential).where(
                    m.Credential.category_id.in_(category_ids or [None]),
                    func.lower(m.Credential.name) == certificate.name.lower(),
                ).order_by(m.Credential.position, m.Credential.id).limit(1))
        if existing is not None:
            payload.replace_related_content = True
            return onboard_certificate(
                db, payload, files, method="PUT", credential_id=existing.id,
                idempotency_key=idempotency_key,
            )
    category = db.scalar(select(m.CredentialCategory).where(
        m.CredentialCategory.provider_id == certificate.provider_id,
        m.CredentialCategory.area == certificate.area,
        m.CredentialCategory.level == certificate.level,
    ))
    if category is not None:
        identity = m.Credential.code == certificate.code if certificate.code else m.Credential.name == certificate.name
        existing = db.scalar(select(m.Credential).where(
            m.Credential.category_id == category.id,
            identity,
        ).order_by(m.Credential.position, m.Credential.id).limit(1))
        if existing is not None:
            # A full ZIP uploaded through the create flow means replace the
            # matching certificate package; onboarding service still enforces
            # ownership, shared-path, learner-history, and version safeguards.
            payload.replace_related_content = True
            return onboard_certificate(
                db, payload, files, method="PUT", credential_id=existing.id,
                idempotency_key=idempotency_key,
            )
    return onboard_certificate(db, payload, files, method="POST", idempotency_key=idempotency_key)


@router.get(
    "/api/v1/content/certificates/{credential_id}/onboard",
    tags=["content"],
    summary="Load a certificate and its saved content for editing",
)
def get_certificate_onboarding(
    credential_id: uuid.UUID,
    db: Session = Depends(get_db),
):
    credential = db.get(m.Credential, credential_id)
    if credential is None:
        raise HTTPException(404, "Certificate not found")

    category = credential.category
    path_link = db.scalar(
        select(m.PathCredential)
        .where(m.PathCredential.credential_id == credential.id)
        .order_by(m.PathCredential.position)
        .limit(1)
    )
    prerequisite_id = db.scalar(
        select(m.CredentialPrerequisite.prerequisite_credential_id)
        .where(m.CredentialPrerequisite.credential_id == credential.id)
    )
    journey_step_id = roadmap_step_id_for_credential(db, credential.id)
    receipts = db.scalars(
        select(m.CertificateOnboardingRequest)
        .where(m.CertificateOnboardingRequest.credential_id == credential.id)
        .order_by(m.CertificateOnboardingRequest.created_at.desc())
    ).all()

    lesson_ids: list[str] = []
    question_ids: list[uuid.UUID] = []
    practice_bank = None
    for receipt in receipts:
        saved = receipt.response_json if isinstance(receipt.response_json, dict) else {}
        for lesson in saved.get("learning_topics", []):
            topic_id = lesson.get("id") if isinstance(lesson, dict) else None
            if topic_id and topic_id not in lesson_ids:
                lesson_ids.append(topic_id)
        for question_id in saved.get("quiz_question_ids", []):
            try:
                parsed_id = uuid.UUID(str(question_id))
            except (TypeError, ValueError):
                continue
            if parsed_id not in question_ids:
                question_ids.append(parsed_id)
        if practice_bank is None:
            practice_bank = saved.get("practice_bank")

    if not lesson_ids and path_link:
        lesson_ids = db.scalars(
            select(m.PathTopic.topic_id)
            .where(m.PathTopic.path_id == path_link.path_id)
            .order_by(m.PathTopic.position)
        ).all()
    lesson_rows = db.scalars(
        select(m.Topic).where(m.Topic.id.in_(lesson_ids))
    ).all() if lesson_ids else []
    lessons_by_id = {topic.id: topic for topic in lesson_rows}
    learning_topics = [
        {
            "topic_id": topic.id,
            "id": topic.id,
            "topic_title": topic.title,
            "title": topic.title,
            "slug": topic.slug,
            "summary": topic.summary,
            "duration_minutes": topic.duration_minutes,
            "content_html": topic.content_html or "",
            "status": topic.content_status,
        }
        for topic_id in lesson_ids
        if (topic := lessons_by_id.get(topic_id)) is not None and topic.content_html
    ]

    quiz_questions = []
    if question_ids:
        questions = db.scalars(
            select(m.Question)
            .where(m.Question.id.in_(question_ids))
            .order_by(m.Question.created_at, m.Question.position)
        ).all()
        for question in questions:
            options = db.scalars(
                select(m.QuestionOption)
                .where(m.QuestionOption.question_id == question.id)
                .order_by(m.QuestionOption.position)
            ).all()
            quiz_questions.append({
                "question_id": str(question.id),
                "quiz_id": str(question.quiz_id),
                "topic_title": question.topic.title,
                "prompt": question.prompt,
                "concept": question.concept,
                "explanation": question.explanation or "",
                "options": [
                    {"text": option.option_text, "is_correct": option.is_correct}
                    for option in options
                ],
            })

    practice_result = None
    if isinstance(practice_bank, dict) and practice_bank.get("question_set_id"):
        try:
            question_set_id = uuid.UUID(str(practice_bank["question_set_id"]))
        except (TypeError, ValueError):
            question_set_id = None
        question_set = db.get(m.ExamQuestionSet, question_set_id) if question_set_id else None
        if question_set is not None:
            practice_questions = db.scalars(
                select(m.ExamQuestion)
                .where(m.ExamQuestion.question_set_id == question_set.id)
                .order_by(m.ExamQuestion.position)
            ).all()
            question_rows = []
            for question in practice_questions:
                options = db.scalars(
                    select(m.ExamQuestionOption)
                    .where(m.ExamQuestionOption.question_id == question.id)
                    .order_by(m.ExamQuestionOption.position)
                ).all()
                question_rows.append({
                    "question_id": str(question.id),
                    "question_type": question.question_type,
                    "prompt": question.prompt,
                    "concept": question.concept,
                    "difficulty": question.difficulty,
                    "topic_title": question.topic.title if question.topic else "",
                    "source_page": question.source_page,
                    "source_question_number": question.source_question_number,
                    "instructions": question.instructions,
                    "note": question.note,
                    "explanation": question.explanation,
                    "content": question.content_json or {},
                    "question_html": (question.content_json or {}).get("question_html"),
                    "answer_key": question.answer_key_json.get("html", question.answer_key_json.get(
                        "option_ids", [question.answer_key_json["option_id"]]
                        if question.answer_key_json.get("option_id") else []
                    )),
                    "options": [
                        {
                            "id": str(option.id),
                            "label": option.option_text,
                            "choice_label": chr(65 + option.position) if option.position < 26 else str(option.position + 1),
                            "position": option.position,
                            "is_correct": option.is_correct,
                        }
                        for option in options
                    ],
                })
            practice_result = {
                "exam_id": str(question_set.exam_id),
                "question_set_id": str(question_set.id),
                "version": question_set.version,
                "status": question_set.status,
                "questions": question_rows,
            }

    return {
        "certificate": {
            "id": str(credential.id),
            "provider_id": category.provider_id,
            "name": credential.name,
            "code": credential.code,
            "area": category.area,
            "level": category.level,
            "url": credential.url,
            "note": credential.note,
            "status": credential.status,
        },
        "course_path_id": path_link.path_id if path_link else None,
        "journey_step_id": str(journey_step_id) if journey_step_id else None,
        "prerequisite_credential_id": str(prerequisite_id) if prerequisite_id else None,
        "learning_topics": learning_topics,
        "quiz_questions": quiz_questions,
        "practice_bank": practice_result,
    }


@router.get("/api/v1/content/certificates/onboarded", tags=["content"])
def list_onboarded_certificates(db: Session = Depends(get_db)):
    """List only credentials with a saved admin onboarding package."""
    latest_receipts = (
        select(
            m.CertificateOnboardingRequest.credential_id.label("credential_id"),
            func.max(m.CertificateOnboardingRequest.created_at).label("onboarded_at"),
        )
        .group_by(m.CertificateOnboardingRequest.credential_id)
        .subquery()
    )
    rows = db.execute(
        select(m.Credential, m.CredentialCategory, m.Provider, latest_receipts.c.onboarded_at)
        .join(latest_receipts, latest_receipts.c.credential_id == m.Credential.id)
        .join(m.CredentialCategory, m.CredentialCategory.id == m.Credential.category_id)
        .join(m.Provider, m.Provider.id == m.CredentialCategory.provider_id)
        .order_by(latest_receipts.c.onboarded_at.desc(), m.Credential.name)
    ).all()
    onboarded = [
        {
            "id": str(credential.id),
            "provider_id": category.provider_id,
            "provider_name": provider.name,
            "name": credential.name,
            "code": credential.code,
            "area": category.area,
            "level": category.level,
            "status": credential.status,
            "onboarded_at": onboarded_at,
        }
        for credential, category, provider, onboarded_at in rows
    ]
    receipt_credential_ids = {item[0].id for item in rows}
    legacy_cleanup = []
    legacy_exams = db.scalars(select(m.CertificationExam).where(
        m.CertificationExam.catalog_key.like("credential-%")
    )).all()
    for exam in legacy_exams:
        try:
            owner_id = uuid.UUID(exam.catalog_key.removeprefix("credential-"))
        except ValueError:
            continue
        if owner_id in receipt_credential_ids or db.get(m.Credential, owner_id) is None:
            continue
        linked_paths = db.scalars(select(m.CertificationPath).join(
            m.PathCredential, m.PathCredential.path_id == m.CertificationPath.id
        ).where(m.PathCredential.credential_id == owner_id)).all()
        if any(path.is_published for path in linked_paths):
            continue
        remaining_set_ids = db.scalars(select(m.ExamQuestionSet.id).where(
            m.ExamQuestionSet.exam_id == exam.id
        )).all()
        shared_published_bank = db.scalar(select(m.PathFinalExamBank.id).join(
            m.CertificationPath,
            m.CertificationPath.id == m.PathFinalExamBank.path_id,
        ).where(
            m.PathFinalExamBank.question_set_id.in_(remaining_set_ids),
            m.CertificationPath.is_published.is_(True),
        ).limit(1)) if remaining_set_ids else None
        has_practice_data = bool(remaining_set_ids) and shared_published_bank is None
        has_removed_path_data = bool(linked_paths) and any(
            not path.is_published for path in linked_paths
        )
        if not has_practice_data and not has_removed_path_data:
            continue
        credential, category, provider = db.execute(
            select(m.Credential, m.CredentialCategory, m.Provider)
            .join(m.CredentialCategory, m.CredentialCategory.id == m.Credential.category_id)
            .join(m.Provider, m.Provider.id == m.CredentialCategory.provider_id)
            .where(m.Credential.id == owner_id)
        ).one()
        legacy_cleanup.append({
            "id": str(owner_id),
            "provider_id": category.provider_id,
            "provider_name": provider.name,
            "name": credential.name,
            "code": credential.code,
            "area": category.area,
            "level": category.level,
            "status": "cleanup_required",
            "cleanup_pending": True,
            "onboarded_at": None,
        })
    return onboarded + legacy_cleanup


@router.put(
    "/api/v1/content/certificates/{credential_id}/onboard",
    tags=["content"],
    response_model=CertificateOnboardResponse,
    openapi_extra=_ONBOARD_OPENAPI,
    responses={401: {"model": ErrorResponse}, 403: {"model": ErrorResponse}, 404: {"model": ErrorResponse}, 409: {"model": ErrorResponse}, 413: {"model": ErrorResponse}, 422: {"model": ErrorResponse}},
    summary="Update a certificate and its optional learning content atomically",
)
async def onboard_edit_certificate(
    credential_id: uuid.UUID,
    request: Request,
    metadata: str = Form(..., description="JSON object with certificate, optional HTML learning_topics, and optional questions"),
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
    db: Session = Depends(get_db),
):
    write_enabled()
    payload = parse_metadata(metadata)
    files = await _onboard_request_files(request, payload)
    return onboard_certificate(
        db, payload, files, method="PUT", credential_id=credential_id,
        idempotency_key=idempotency_key,
    )


@router.delete(
    "/api/v1/content/certificates/{credential_id}/onboard",
    tags=["content"],
    status_code=204,
    response_model=None,
    summary="Delete an onboarded course and learner course data while retaining earned XP and its vendor credential",
)
def delete_onboarded_certificate(
    credential_id: uuid.UUID,
    db: Session = Depends(get_db),
):
    write_enabled()
    delete_certificate_onboarding(db, credential_id)

@router.put("/api/v1/content/quizzes/{quiz_id}/status", tags=["content"], response_model=QuizStatusResponse)
def review_quiz(
    quiz_id: uuid.UUID,
    status: Literal["reviewed", "published", "archived"],
    db: Session = Depends(get_db),
):
    write_enabled()
    quiz = db.get(m.Quiz, quiz_id)
    if not quiz:
        raise HTTPException(404, "Quiz not found")
    if status not in {"reviewed", "published", "archived"}:
        raise HTTPException(422, "Status must be reviewed, published, or archived")
    if status == "published":
        questions = db.scalars(
            select(m.Question).where(m.Question.quiz_id == quiz_id)
        ).all()
        if not questions or any(
            len(
                db.scalars(
                    select(m.QuestionOption).where(m.QuestionOption.question_id == q.id)
                ).all()
            )
            < 2
            for q in questions
        ):
            raise HTTPException(
                422, "Quiz requires questions with options before publishing"
            )
        for q in questions:
            q.status = "published"
        quiz.published_at = datetime.now(timezone.utc)
    quiz.status = status
    db.commit()
    return {"id": str(quiz.id), "status": quiz.status}


@router.get("/api/v1/content/paths", tags=["content"])
def list_admin_paths(db: Session = Depends(get_db)):
    """Return published and unpublished paths for the admin content workspace."""
    paths = db.scalars(
        select(m.CertificationPath).order_by(
            m.CertificationPath.position, m.CertificationPath.name
        )
    ).all()
    result = []
    for path in paths:
        topic_rows = db.execute(
            select(m.PathTopic, m.Topic)
            .join(m.Topic, m.Topic.id == m.PathTopic.topic_id)
            .where(m.PathTopic.path_id == path.id)
            .order_by(m.PathTopic.position)
        ).all()
        credential_rows = db.execute(
            select(m.Credential, m.CredentialCategory.provider_id)
            .join(m.PathCredential, m.PathCredential.credential_id == m.Credential.id)
            .join(m.CredentialCategory, m.CredentialCategory.id == m.Credential.category_id)
            .where(m.PathCredential.path_id == path.id)
            .order_by(m.PathCredential.position)
        ).all()
        result.append({
            "id": path.id,
            "provider_id": path.provider_id,
            "slug": path.slug,
            "name": path.name,
            "level": path.level,
            "description": path.description,
            "estimated_hours": path.estimated_hours,
            "position": path.position,
            "is_published": path.is_published,
            "topics": [
                {
                    **topic_detail(db, topic),
                    "position": membership.position,
                    "is_required": membership.is_required,
                }
                for membership, topic in topic_rows
            ],
            "credentials": [
                {
                    "id": credential.id,
                    "provider_id": provider_id,
                    "name": credential.name,
                    "code": credential.code,
                    "status": credential.status,
                }
                for credential, provider_id in credential_rows
            ],
        })
    return result


@router.post("/api/v1/content/paths", tags=["content"], status_code=201, response_model=IDSlugResponse)
def create_path(payload: PathIn, db: Session = Depends(get_db)):
    write_enabled()
    x = m.CertificationPath(**payload.model_dump())
    db.add(x)
    db.commit()
    return {"id": x.id, "slug": x.slug}


@router.post("/api/v1/content/topics", tags=["content"], status_code=201, response_model=IDSlugResponse)
def create_topic(payload: TopicCreate, db: Session = Depends(get_db)):
    write_enabled()
    x = m.Topic(**payload.model_dump())
    db.add(x)
    db.commit()
    return {"id": x.id, "slug": x.slug}


@router.post("/api/v1/content/blogs", tags=["content"], status_code=201, response_model=BlogWriteResponse)
def create_blog(payload: BlogCreate, db: Session = Depends(get_db)):
    write_enabled()
    x = m.BlogPost(
        **payload.model_dump(),
        author_type="human",
        published_at=(
            datetime.now(timezone.utc) if payload.status == "published" else None
        ),
    )
    db.add(x)
    db.flush()
    db.add(m.BlogPostVersion(blog_post_id=x.id, version=1, body=x.body))
    db.commit()
    return {"id": str(x.id), "version": x.version, "status": x.status}


@router.post("/api/v1/content/topics/{topic_id}/pdf-source", tags=["content"], status_code=201)
async def upload_pdf_source(
    topic_id: str,
    title: str = Query(min_length=1, max_length=250),
    slug: str = Query(min_length=1, max_length=180),
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
):
    """Extract PDF text into a draft article/version for grounded practice generation."""
    if not db.get(m.Topic, topic_id):
        raise HTTPException(404, "Topic not found")
    if file.content_type != "application/pdf":
        raise HTTPException(415, "Upload a PDF file")
    data = await file.read(settings.max_request_bytes + 1)
    if len(data) > settings.max_request_bytes:
        raise HTTPException(413, "PDF exceeds configured request size")
    try:
        reader = PdfReader(BytesIO(data))
        text = "\n\n".join((page.extract_text() or "") for page in reader.pages).strip()
    except Exception as exc:
        raise HTTPException(422, "Could not read PDF text") from exc
    if len(text) < 80:
        raise HTTPException(422, "PDF has insufficient extractable text; scanned PDFs need OCR before upload")
    blog = m.BlogPost(
        topic_id=topic_id, title=title, slug=slug,
        summary=f"PDF source material: {file.filename or title}",
        body=text, content_format="text", status="draft", author_type="human",
    )
    db.add(blog)
    db.flush()
    db.add(m.BlogPostVersion(blog_post_id=blog.id, version=1, body=text))
    db.commit()
    return {"id": str(blog.id), "version": 1, "status": "draft", "extracted_characters": len(text)}


@router.post("/api/v1/content/documentation-links", tags=["content"], status_code=201, response_model=UUIDResponse)
def create_link(payload: LinkIn, db: Session = Depends(get_db)):
    write_enabled()
    x = m.DocumentationLink(**payload.model_dump())
    x.url = str(payload.url)
    db.add(x)
    db.commit()
    return {"id": str(x.id)}


@router.post("/api/v1/content/credentials", tags=["content"], status_code=201)
def create_credential(payload: AdminCredentialIn, db: Session = Depends(get_db)):
    """Create a public catalog credential; link it to paths/roadmaps separately."""
    provider = db.get(m.Provider, payload.provider_id)
    if provider is None:
        raise HTTPException(422, "Unknown provider_id")
    category = db.scalar(select(m.CredentialCategory).where(
        m.CredentialCategory.provider_id == payload.provider_id,
        m.CredentialCategory.area == payload.area,
        m.CredentialCategory.level == payload.level,
    ))
    if category is None:
        category = m.CredentialCategory(
            provider_id=payload.provider_id, area=payload.area,
            level=payload.level, position=payload.category_position,
        )
        db.add(category)
        db.flush()
    credential = m.Credential(
        category_id=category.id, code=payload.code, name=payload.name,
        url=str(payload.url) if payload.url else None, note=payload.note,
        kind=payload.kind, status=payload.status, status_note=payload.status_note,
        position=payload.position,
    )
    db.add(credential)
    db.commit()
    return {"id": str(credential.id), "provider_id": provider.id,
            "name": credential.name, "status": credential.status}


@router.put("/api/v1/content/credentials/{credential_id}", tags=["content"])
def update_credential(credential_id: uuid.UUID, payload: AdminCredentialIn, db: Session = Depends(get_db)):
    credential = db.get(m.Credential, credential_id)
    provider = db.get(m.Provider, payload.provider_id)
    if credential is None:
        raise HTTPException(404, "Credential not found")
    if provider is None:
        raise HTTPException(422, "Unknown provider_id")
    category = db.scalar(select(m.CredentialCategory).where(
        m.CredentialCategory.provider_id == payload.provider_id,
        m.CredentialCategory.area == payload.area,
        m.CredentialCategory.level == payload.level,
    ))
    if category is None:
        category = m.CredentialCategory(provider_id=payload.provider_id,
            area=payload.area, level=payload.level, position=payload.category_position)
        db.add(category)
        db.flush()
    credential.category_id = category.id
    credential.code, credential.name = payload.code, payload.name
    credential.url = str(payload.url) if payload.url else None
    credential.note, credential.kind = payload.note, payload.kind
    credential.status, credential.status_note = payload.status, payload.status_note
    credential.position = payload.position
    db.commit()
    return {"id": str(credential.id), "updated": True, "status": credential.status}


@router.delete("/api/v1/content/credentials/{credential_id}", tags=["content"], status_code=200)
def retire_credential(credential_id: uuid.UUID, db: Session = Depends(get_db)):
    """Remove a credential from active choices without breaking learner history."""
    credential = db.get(m.Credential, credential_id)
    if credential is None:
        raise HTTPException(404, "Credential not found")
    credential.status = "retired"
    credential.status_note = "Retired by administrator"
    db.commit()
    return {"id": str(credential.id), "status": credential.status}


def _save_roadmap_steps(db: Session, journey: m.CertificationJourney, payload: AdminRoadmapIn):
    steps = [step.model_dump() for step in payload.steps]
    if len(steps) == 1:
        as_of = datetime.now(timezone.utc).date()
        foundation = db.execute(
            select(m.Credential, m.CredentialCategory.position)
            .join(m.CredentialCategory, m.CredentialCategory.id == m.Credential.category_id)
            .where(
                m.CredentialCategory.provider_id == journey.provider_id,
                func.lower(m.CredentialCategory.level).in_(("foundational", "fundamentals")),
                ~(
                    (m.Credential.status == "retired")
                    | (
                        (m.Credential.status == "retiring")
                        & (m.Credential.status_effective_at.is_not(None))
                        & (m.Credential.status_effective_at <= as_of)
                    )
                ),
            )
            .order_by(m.CredentialCategory.position, m.Credential.position)
        ).first()
        if foundation:
            credential = foundation[0]
            normalize = lambda value: re.sub(r"[^A-Z0-9]", "", (value or "").upper())
            current = steps[0]
            already_foundation = (
                bool(credential.code and normalize(credential.code) in normalize(current["exam"]))
                or normalize(credential.name) in normalize(current["name"])
            )
            if not already_foundation:
                steps.insert(0, {
                    "name": credential.name,
                    "exam": credential.code or "Foundational",
                    "note": "Optional foundation for learners who are new to this provider.",
                    "url": credential.url or "",
                    "optional": True,
                    "required": False,
                })
    db.execute(delete(m.CertificationJourneyStep).where(
        m.CertificationJourneyStep.journey_id == journey.id
    ))
    for position, step in enumerate(steps):
        normalize = lambda value: re.sub(r"[^A-Z0-9]", "", (value or "").upper())
        candidate = db.scalar(
            select(m.Credential)
            .join(m.CredentialCategory, m.CredentialCategory.id == m.Credential.category_id)
            .where(
                m.CredentialCategory.provider_id == journey.provider_id,
                (
                    m.Credential.code == step["exam"]
                    if re.fullmatch(r"[A-Z]{2,}-[A-Z0-9-]+", step["exam"] or "")
                    else func.lower(m.Credential.name) == (step["name"] or "").lower()
                ),
            )
            .order_by(m.Credential.position, m.Credential.id)
            .limit(1)
        )
        if candidate is None:
            candidate = db.scalar(
                select(m.Credential)
                .join(m.CredentialCategory, m.CredentialCategory.id == m.Credential.category_id)
                .where(
                    m.CredentialCategory.provider_id == journey.provider_id,
                    func.regexp_replace(func.upper(m.Credential.name), "[^A-Z0-9]", "", "g") == normalize(step["name"]),
                )
                .order_by(m.Credential.position, m.Credential.id)
                .limit(1)
            )
        roadmap_step = m.CertificationJourneyStep(
            journey_id=journey.id,
            position=position,
            name=step.name,
            exam=step.exam,
            note=step.note,
            url=step.url,
            is_optional=step.optional,
            is_required=step.required,
        )
        db.add(roadmap_step)
        db.flush()
        if candidate is not None:
            link_roadmap_step(db, roadmap_step.id, candidate.id)


@router.post("/api/v1/content/certification-journeys", tags=["content"], status_code=201)
def create_certification_journey(payload: AdminRoadmapIn, db: Session = Depends(get_db)):
    write_enabled()
    provider = db.get(m.Provider, payload.provider_id)
    if provider is None:
        raise HTTPException(422, "Unknown provider_id")
    slug = re.sub(r"[^a-z0-9]+", "-", payload.title.lower()).strip("-")[:100] or "roadmap"
    journey = m.CertificationJourney(
        id=f"{slug}-{uuid.uuid4().hex[:8]}",
        provider_id=provider.id,
        area=payload.area,
        role=payload.role,
        title=payload.title,
        summary=payload.summary,
    )
    db.add(journey)
    _save_roadmap_steps(db, journey, payload)
    db.commit()
    return {"id": journey.id, "title": journey.title, "provider_id": provider.id}


@router.put("/api/v1/content/certification-journeys/{journey_id}", tags=["content"])
def update_certification_journey(journey_id: str, payload: AdminRoadmapIn, db: Session = Depends(get_db)):
    write_enabled()
    journey = db.get(m.CertificationJourney, journey_id)
    provider = db.get(m.Provider, payload.provider_id)
    if journey is None:
        raise HTTPException(404, "Certification roadmap not found")
    if provider is None:
        raise HTTPException(422, "Unknown provider_id")
    journey.provider_id = provider.id
    journey.area, journey.role = payload.area, payload.role
    journey.title, journey.summary = payload.title, payload.summary
    _save_roadmap_steps(db, journey, payload)
    db.commit()
    return {"id": journey.id, "updated": True}


@router.delete("/api/v1/content/certification-journeys/{journey_id}", tags=["content"])
def delete_certification_journey(journey_id: str, db: Session = Depends(get_db)):
    write_enabled()
    journey = db.get(m.CertificationJourney, journey_id)
    if journey is None:
        raise HTTPException(404, "Certification roadmap not found")
    db.delete(journey)
    db.commit()
    return {"id": journey_id, "deleted": True}


@router.post("/api/v1/content/exams", tags=["content"], status_code=201)
def create_exam(payload: AdminExamIn, db: Session = Depends(get_db)):
    if not db.get(m.Provider, payload.provider_id):
        raise HTTPException(422, "Unknown provider_id")
    exam = m.CertificationExam(**payload.model_dump())
    db.add(exam)
    db.commit()
    return {"id": str(exam.id), "name": exam.name, "availability": exam.availability}


@router.put("/api/v1/content/exams/{exam_id}", tags=["content"])
def update_exam(exam_id: uuid.UUID, payload: AdminExamIn, db: Session = Depends(get_db)):
    exam = db.get(m.CertificationExam, exam_id)
    if exam is None:
        raise HTTPException(404, "Exam not found")
    if not db.get(m.Provider, payload.provider_id):
        raise HTTPException(422, "Unknown provider_id")
    for key, value in payload.model_dump().items():
        setattr(exam, key, value)
    db.commit()
    return {"id": str(exam.id), "updated": True}


@router.post("/api/v1/content/exams/{exam_id}/question-sets", tags=["content"], status_code=201)
def create_exam_question_set(exam_id: uuid.UUID, payload: AdminExamQuestionSetIn, db: Session = Depends(get_db)):
    exam = db.get(m.CertificationExam, exam_id)
    if exam is None:
        raise HTTPException(404, "Exam not found")
    latest = db.scalar(select(m.ExamQuestionSet).where(
        m.ExamQuestionSet.exam_id == exam.id
    ).order_by(m.ExamQuestionSet.version.desc()))
    question_set = m.ExamQuestionSet(
        exam_id=exam.id, version=(latest.version + 1 if latest else 1),
        status="draft", source="curated",
    )
    db.add(question_set)
    db.flush()
    for position, item in enumerate(payload.questions):
        if item.topic_id and not db.get(m.Topic, item.topic_id):
            raise HTTPException(422, f"Unknown topic_id: {item.topic_id}")
        question = m.ExamQuestion(
            question_set_id=question_set.id, topic_id=item.topic_id,
            domain=(item.domain.strip() or None) if item.domain else None,
            position=position, prompt=item.prompt, explanation=item.explanation,
            concept=item.concept, difficulty=item.difficulty,
            source_document=payload.source_document,
            source_page=item.source_page,
            source_question_number=item.source_question_number,
            question_type="single_choice", status="draft",
        )
        db.add(question)
        db.flush()
        for option_position, option in enumerate(item.options):
            db.add(m.ExamQuestionOption(
                question_id=question.id, option_text=option.option_text,
                position=option_position, is_correct=option.is_correct,
            ))
    db.commit()
    return {"id": str(question_set.id), "exam_id": str(exam.id),
            "version": question_set.version, "status": question_set.status,
            "question_count": len(payload.questions)}


@router.put("/api/v1/content/question-sets/{question_set_id}/status", tags=["content"])
def update_exam_question_set_status(
    question_set_id: uuid.UUID,
    status: Literal["reviewed", "published", "archived"],
    db: Session = Depends(get_db),
):
    question_set = db.get(m.ExamQuestionSet, question_set_id)
    if question_set is None:
        raise HTTPException(404, "Question set not found")
    if status == "published":
        questions = db.scalars(select(m.ExamQuestion).where(
            m.ExamQuestion.question_set_id == question_set.id
        )).all()
        if not questions:
            raise HTTPException(422, "Question set must contain questions")
        for question in questions:
            options = db.scalars(select(m.ExamQuestionOption).where(
                m.ExamQuestionOption.question_id == question.id
            )).all()
            if len(options) < 2 or sum(option.is_correct for option in options) != 1:
                raise HTTPException(422, "Each question needs at least two options and one correct answer")
            question.status = "published"
        question_set.published_at = datetime.now(timezone.utc)
    question_set.status = status
    db.commit()
    return {"id": str(question_set.id), "status": question_set.status}


@router.post("/api/v1/content/quizzes/{quiz_id}/questions", tags=["content"], status_code=201)
def add_quiz_question(quiz_id: uuid.UUID, payload: AdminQuestionIn, db: Session = Depends(get_db)):
    quiz = db.get(m.Quiz, quiz_id)
    if quiz is None:
        raise HTTPException(404, "Quiz not found")
    question = m.Question(
        quiz_id=quiz.id, topic_id=quiz.topic_id, kind=payload.kind,
        prompt=payload.prompt, explanation=payload.explanation,
        concept=payload.concept, difficulty=payload.difficulty,
        status="published" if quiz.status == "published" else "draft",
        position=payload.position,
    )
    db.add(question)
    db.flush()
    for position, option in enumerate(payload.options):
        db.add(m.QuestionOption(
            question_id=question.id, option_text=option.option_text,
            position=position, is_correct=option.is_correct,
            explanation=option.explanation,
        ))
    quiz.version += 1
    db.commit()
    return {"id": str(question.id), "quiz_id": str(quiz.id), "status": question.status}


@router.put("/api/v1/content/questions/{question_id}", tags=["content"])
def update_quiz_question(question_id: uuid.UUID, payload: AdminQuestionIn, db: Session = Depends(get_db)):
    question = db.get(m.Question, question_id)
    if question is None:
        raise HTTPException(404, "Question not found")
    if db.scalar(select(m.QuizAttemptAnswer.id).where(m.QuizAttemptAnswer.question_id == question.id).limit(1)):
        raise HTTPException(409, "Question has learner attempt history; add a replacement question instead")
    question.kind, question.prompt = payload.kind, payload.prompt
    question.explanation, question.concept = payload.explanation, payload.concept
    question.difficulty, question.position = payload.difficulty, payload.position
    db.query(m.QuestionOption).filter(m.QuestionOption.question_id == question.id).delete()
    for position, option in enumerate(payload.options):
        db.add(m.QuestionOption(
            question_id=question.id, option_text=option.option_text,
            position=position, is_correct=option.is_correct,
            explanation=option.explanation,
        ))
    question.quiz.version += 1
    db.commit()
    return {"id": str(question.id), "updated": True}


@router.delete("/api/v1/content/questions/{question_id}", tags=["content"], status_code=204, response_model=None)
def delete_quiz_question(question_id: uuid.UUID, db: Session = Depends(get_db)):
    question = db.get(m.Question, question_id)
    if question is None:
        raise HTTPException(404, "Question not found")
    if db.scalar(select(m.QuizAttemptAnswer.id).where(m.QuizAttemptAnswer.question_id == question.id).limit(1)):
        raise HTTPException(409, "Question has learner attempt history; archive the quiz or replace the question")
    question.quiz.version += 1
    db.delete(question)
    db.commit()


@router.put("/api/v1/content/paths/{path_id}", tags=["content"], response_model=IDUpdatedResponse)
def update_path(path_id: str, payload: PathIn, db: Session = Depends(get_db)):
    write_enabled()
    x = db.get(m.CertificationPath, path_id)
    if not x:
        raise HTTPException(404, "Path not found")
    if payload.id != path_id:
        raise HTTPException(422, "Path ID cannot be changed")
    for key, value in payload.model_dump().items():
        setattr(x, key, value)
    db.commit()
    return {"id": x.id, "updated": True}


@router.put("/api/v1/content/paths/{path_id}/topics", tags=["content"], response_model=ReplacePathTopicsResponse)
def replace_path_topics(
    path_id: str, payload: PathTopicsIn, db: Session = Depends(get_db)
):
    write_enabled()
    if not db.get(m.CertificationPath, path_id):
        raise HTTPException(404, "Path not found")
    ids = [item.topic_id for item in payload.topics]
    positions = [item.position for item in payload.topics]
    if len(ids) != len(set(ids)) or len(positions) != len(set(positions)):
        raise HTTPException(422, "Topic IDs and positions must be unique")
    for item in payload.topics:
        if not db.get(m.Topic, item.topic_id):
            raise HTTPException(422, f"Unknown topic ID: {item.topic_id}")
    db.execute(delete(m.PathTopic).where(m.PathTopic.path_id == path_id))
    for item in payload.topics:
        db.add(
            m.PathTopic(
                path_id=path_id,
                topic_id=item.topic_id,
                position=item.position,
                is_required=item.is_required,
            )
        )
    db.commit()
    return {"path_id": path_id, "topics_count": len(payload.topics)}


@router.put("/api/v1/content/paths/{path_id}/credentials", tags=["content"])
def replace_path_credentials(
    path_id: str, payload: PathCredentialsIn, db: Session = Depends(get_db)
):
    """Replace curated exam credentials linked to a published learning path."""
    write_enabled()
    if not db.get(m.CertificationPath, path_id):
        raise HTTPException(404, "Path not found")
    for item in payload.credentials:
        if not db.get(m.Credential, item.credential_id):
            raise HTTPException(422, f"Unknown credential ID: {item.credential_id}")
    db.execute(delete(m.PathCredential).where(m.PathCredential.path_id == path_id))
    for item in payload.credentials:
        db.add(m.PathCredential(
            path_id=path_id, credential_id=item.credential_id,
            position=item.position, is_primary=item.is_primary,
        ))
    db.commit()
    return {"path_id": path_id, "credentials_count": len(payload.credentials)}


@router.put("/api/v1/content/credentials/{credential_id}/recommendations", tags=["content"])
def replace_credential_recommendations(
    credential_id: uuid.UUID,
    payload: CredentialRecommendationsIn,
    db: Session = Depends(get_db),
):
    """Replace ordered, editorially curated next-credential recommendations."""
    write_enabled()
    if not db.get(m.Credential, credential_id):
        raise HTTPException(404, "Credential not found")
    for item in payload.recommendations:
        if item.recommended_credential_id == credential_id:
            raise HTTPException(422, "A credential cannot recommend itself")
        if not db.get(m.Credential, item.recommended_credential_id):
            raise HTTPException(422, f"Unknown credential ID: {item.recommended_credential_id}")
    db.execute(delete(m.CredentialRecommendation).where(
        m.CredentialRecommendation.source_credential_id == credential_id
    ))
    for item in payload.recommendations:
        db.add(m.CredentialRecommendation(
            source_credential_id=credential_id,
            recommended_credential_id=item.recommended_credential_id,
            position=item.position, rationale=item.rationale,
        ))
    db.commit()
    return {"credential_id": str(credential_id), "recommendations_count": len(payload.recommendations)}


@router.delete("/api/v1/content/paths/{path_id}", tags=["content"], status_code=204, response_model=None)
def delete_path(path_id: str, db: Session = Depends(get_db)):
    write_enabled()
    x = db.get(m.CertificationPath, path_id)
    if not x:
        raise HTTPException(404, "Path not found")
    db.delete(x)
    db.commit()


@router.put("/api/v1/content/topics/{topic_id}", tags=["content"], response_model=IDUpdatedResponse)
def update_topic(topic_id: str, payload: TopicIn, db: Session = Depends(get_db)):
    write_enabled()
    x = db.get(m.Topic, topic_id)
    if not x:
        raise HTTPException(404, "Topic not found")
    if payload.id != topic_id:
        raise HTTPException(422, "Topic ID cannot be changed")
    for key, value in payload.model_dump().items():
        setattr(x, key, value)
    db.commit()
    return {"id": x.id, "updated": True}


@router.put(
    "/api/v1/content/topics/{topic_id}/status",
    tags=["content"],
    response_model=TopicContentStatusResponse,
)
def update_topic_content_status(
    topic_id: str,
    status: Literal["draft", "reviewed", "published", "archived"],
    db: Session = Depends(get_db),
):
    write_enabled()
    topic = db.get(m.Topic, topic_id)
    if topic is None:
        raise HTTPException(404, "Topic not found")
    if status == "published" and not (topic.content_html or "").strip():
        raise HTTPException(
            422,
            detail={
                "code": "validation_error",
                "message": "Topic has no HTML lesson content to publish",
                "details": {"content_html": "Upload lesson HTML before publishing"},
            },
        )
    topic.content_status = status
    db.commit()
    return {"id": topic.id, "status": topic.content_status}


@router.delete("/api/v1/content/topics/{topic_id}", tags=["content"], status_code=204, response_model=None)
def delete_topic(topic_id: str, db: Session = Depends(get_db)):
    write_enabled()
    x = db.get(m.Topic, topic_id)
    if not x:
        raise HTTPException(404, "Topic not found")
    db.delete(x)
    db.commit()


@router.put("/api/v1/content/blogs/{blog_id}", tags=["content"], response_model=BlogWriteResponse)
def update_blog(blog_id: uuid.UUID, payload: BlogUpdate, db: Session = Depends(get_db)):
    write_enabled()
    x = db.get(m.BlogPost, blog_id)
    if not x:
        raise HTTPException(404, "Blog post not found")
    x.version += 1
    for key in (
        "topic_id",
        "title",
        "slug",
        "summary",
        "body",
        "content_format",
        "status",
    ):
        setattr(x, key, getattr(payload, key))
    x.published_at = datetime.now(timezone.utc) if x.status == "published" else None
    db.add(m.BlogPostVersion(blog_post_id=x.id, version=x.version, body=x.body))
    db.commit()
    return {"id": str(x.id), "version": x.version, "status": x.status}


@router.delete("/api/v1/content/blogs/{blog_id}", tags=["content"], status_code=204, response_model=None)
def delete_blog(blog_id: uuid.UUID, db: Session = Depends(get_db)):
    write_enabled()
    x = db.get(m.BlogPost, blog_id)
    if not x:
        raise HTTPException(404, "Blog post not found")
    db.delete(x)
    db.commit()


@router.put("/api/v1/content/documentation-links/{link_id}", tags=["content"], response_model=IDUpdatedResponse)
def update_link(link_id: uuid.UUID, payload: LinkIn, db: Session = Depends(get_db)):
    write_enabled()
    x = db.get(m.DocumentationLink, link_id)
    if not x:
        raise HTTPException(404, "Documentation link not found")
    for key, value in payload.model_dump().items():
        setattr(x, key, str(value) if key == "url" else value)
    db.commit()
    return {"id": str(x.id), "updated": True}


@router.delete(
    "/api/v1/content/documentation-links/{link_id}", tags=["content"], status_code=204, response_model=None
)
def delete_link(link_id: uuid.UUID, db: Session = Depends(get_db)):
    write_enabled()
    x = db.get(m.DocumentationLink, link_id)
    if not x:
        raise HTTPException(404, "Documentation link not found")
    db.delete(x)
    db.commit()


@router.get("/api/v1/content/blogs", tags=["content"], response_model=list[BlogResponse])
def list_blogs(
    status: Literal["draft", "published", "archived"] | None = None,
    topic_id: str | None = None,
    limit: int = Query(50, ge=1, le=100),
    offset: int = Query(0, ge=0),
    db: Session = Depends(get_db),
):
    q = select(m.BlogPost)
    if status:
        q = q.where(m.BlogPost.status == status)
    if topic_id:
        q = q.where(m.BlogPost.topic_id == topic_id)
    rows = db.scalars(
        page(q.order_by(m.BlogPost.updated_at.desc()), limit, offset)
    ).all()
    return [
        {
            "id": str(x.id),
            "topic_id": x.topic_id,
            "title": x.title,
            "slug": x.slug,
            "summary": x.summary,
            "body": x.body,
            "content_format": x.content_format,
            "version": x.version,
            "status": x.status,
            "author_type": x.author_type,
            "published_at": x.published_at,
        }
        for x in rows
    ]


@router.get("/api/v1/content/blogs/{blog_id}", tags=["content"], response_model=BlogResponse)
def get_blog_for_edit(blog_id: uuid.UUID, db: Session = Depends(get_db)):
    x = db.get(m.BlogPost, blog_id)
    if not x:
        raise HTTPException(404, "Blog post not found")
    return {
        "id": str(x.id),
        "topic_id": x.topic_id,
        "title": x.title,
        "slug": x.slug,
        "summary": x.summary,
        "body": x.body,
        "content_format": x.content_format,
        "version": x.version,
        "status": x.status,
        "author_type": x.author_type,
        "published_at": x.published_at,
    }
