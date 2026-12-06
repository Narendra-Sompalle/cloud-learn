"""Shared published practice-question eligibility, used without changing attempts."""
import uuid
from sqlalchemy import select
from sqlalchemy.orm import Session
from app import models as m


def _valid_question_options(db: Session, question: m.ExamQuestion):
    options = db.scalars(
        select(m.ExamQuestionOption)
        .where(m.ExamQuestionOption.question_id == question.id)
        .order_by(m.ExamQuestionOption.position)
    ).all()
    correct_count = sum(option.is_correct for option in options)
    if len(options) < 2 or correct_count < 1:
        return None
    if question.question_type == "single_choice" and correct_count != 1:
        return None
    if question.question_type not in {"single_choice", "multiple_select", "image_choice"}:
        return None
    return options


def _published_sets_for_exam(db: Session, exam_id: uuid.UUID):
    return db.scalars(
        select(m.ExamQuestionSet)
        .where(
            m.ExamQuestionSet.exam_id == exam_id,
            m.ExamQuestionSet.status == "published",
        )
        .order_by(m.ExamQuestionSet.version.desc())
    ).all()


def _questions_for_set(
    db: Session,
    question_set_id: uuid.UUID,
    topic_ids: set[str] | None = None,
):
    query = select(m.ExamQuestion).where(
        m.ExamQuestion.question_set_id == question_set_id,
        m.ExamQuestion.status == "published",
    )
    if topic_ids is not None:
        if not topic_ids:
            return []
        query = query.where(m.ExamQuestion.topic_id.in_(topic_ids))
    questions = db.scalars(query.order_by(m.ExamQuestion.position)).all()
    result = []
    for question in questions:
        options = db.scalars(select(m.ExamQuestionOption).where(
            m.ExamQuestionOption.question_id == question.id
        ).order_by(m.ExamQuestionOption.position)).all()
        if question.content_json and question.content_json.get("question_html"):
            result.append((question, options))
        elif question.question_type == "yes_no_statements" and _valid_yes_no_question(question):
            result.append((question, options))
        elif question.question_type in {"dropdown", "hotspot", "drag_drop_match", "drag_drop_workflow"} and _valid_structured_question(question):
            result.append((question, options))
        elif question.question_type in {"single_choice", "multiple_select", "image_choice"} and _valid_question_options(db, question) is not None:
            result.append((question, options))
    return result


def _valid_yes_no_question(question: m.ExamQuestion) -> bool:
    statements = (question.content_json or {}).get("statements")
    responses = (question.answer_key_json or {}).get("responses")
    if not isinstance(statements, list) or not statements or not isinstance(responses, dict):
        return False
    ids = [str(item.get("id", "")).strip() for item in statements if isinstance(item, dict) and str(item.get("text", "")).strip()]
    return (
        len(ids) == len(statements) and all(ids) and len(ids) == len(set(ids))
        and set(ids) == set(responses)
        and all(str(value).strip().lower() in {"yes", "no"} for value in responses.values())
    )


def _valid_structured_question(question: m.ExamQuestion) -> bool:
    content = question.content_json or {}
    responses = (question.answer_key_json or {}).get("responses")
    if not isinstance(responses, dict) or not responses:
        return False
    if question.question_type == "dropdown":
        dropdowns = content.get("responses")
        if not isinstance(dropdowns, list) or not dropdowns:
            return False
        response_ids = [str(row.get("id", "")) for row in dropdowns if isinstance(row, dict)]
        if len(response_ids) != len(dropdowns) or not response_ids or len(response_ids) != len(set(response_ids)) or set(responses) != set(response_ids):
            return False
        for row in dropdowns:
            options = row.get("options")
            option_ids = {str(option.get("id", "")) for option in options if isinstance(option, dict)} if isinstance(options, list) else set()
            if not option_ids or str(responses.get(str(row.get("id", "")), "")) not in option_ids:
                return False
        return True
    if question.question_type in {"drag_drop_match", "drag_drop_workflow"}:
        items = content.get("items", content.get("modules"))
        areas = content.get("answer_areas")
        if question.question_type == "drag_drop_workflow":
            areas = [node for node in content.get("workflow_nodes", []) if isinstance(node, dict) and node.get("kind") == "answer_slot"]
        item_ids = {str(item.get("id", "")) for item in items if isinstance(item, dict)} if isinstance(items, list) else set()
        area_ids = {str(area.get("id", area.get("target_id", ""))) for area in areas if isinstance(area, dict)} if isinstance(areas, list) else set()
        return bool(item_ids and area_ids and set(responses) == area_ids and set(responses.values()).issubset(item_ids))
    statements = content.get("statements")
    if isinstance(statements, list) and statements:
        ids = {str(item.get("id", "")) for item in statements if isinstance(item, dict) and str(item.get("text", "")).strip()}
        return len(ids) == len(statements) and bool(ids) and set(responses) == ids
    hotspots = content.get("hotspots")
    if isinstance(hotspots, list) and hotspots and content.get("image"):
        ids = {str(item.get("id", "")) for item in hotspots if isinstance(item, dict)}
        return len(ids) == len(hotspots) and set(responses) == {"hotspot"} and responses.get("hotspot") in ids
    return bool(content.get("sentence_completion")) and set(responses) == {"blank-1"}


