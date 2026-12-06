"""Course-scoped practice snapshots and server-side challenge scoring."""
import re
from fastapi import HTTPException
from sqlalchemy import select
from app import models as m
from app.services.practice_bank import _questions_for_set
from app.services.practice_question_html import html_has_response_controls, normalize_html_answer_key


def _code(value):
    return re.sub(r'[^a-z0-9]', '', (value or '').lower())


def course_bank(db, course_id, question_set_id=None):
    course = db.get(m.CertificationPath, course_id)
    if course is None or not course.is_published:
        return None, []
    credentials = db.scalars(select(m.Credential).join(m.PathCredential, m.PathCredential.credential_id == m.Credential.id).where(m.PathCredential.path_id == course_id)).all()
    codes = {_code(item.code) for item in credentials if item.code}
    names = {item.name.strip().casefold() for item in credentials} | {course.name.strip().casefold()}
    keys = {f'credential-{item.id}' for item in credentials}
    topic_ids = set(db.scalars(select(m.PathTopic.topic_id).where(m.PathTopic.path_id == course_id)).all())
    linked = set(db.scalars(select(m.PathFinalExamBank.question_set_id).where(m.PathFinalExamBank.path_id == course_id, m.PathFinalExamBank.status == 'published')).all())
    query = select(m.ExamQuestionSet, m.CertificationExam).join(m.CertificationExam, m.CertificationExam.id == m.ExamQuestionSet.exam_id).where(
        m.ExamQuestionSet.status == 'published', m.CertificationExam.provider_id == course.provider_id,
        m.CertificationExam.availability == 'available',
    ).order_by(m.ExamQuestionSet.version.desc(), m.ExamQuestionSet.id)
    if question_set_id is not None:
        query = query.where(m.ExamQuestionSet.id == question_set_id)
    best = (None, [])
    for bank, exam in db.execute(query).all():
        mapped = bank.id in linked or exam.catalog_key in keys or (_code(exam.exam_code) in codes if exam.exam_code else False) or exam.name.strip().casefold() in names
        questions = _questions_for_set(db, bank.id, None if mapped else topic_ids)
        snapshots = []
        for question, options in questions:
            content = question.content_json or {}
            markup = content.get('question_html')
            correct_ids = [str(item.id) for item in options if item.is_correct]
            if markup:
                key = (question.answer_key_json or {}).get('html')
                key = normalize_html_answer_key(key if key is not None else question.answer_key_json, markup)
                if not key or not html_has_response_controls(markup):
                    continue
            elif question.question_type in {'yes_no_statements', 'dropdown', 'hotspot', 'drag_drop_match', 'drag_drop_workflow'}:
                key = question.answer_key_json.get('responses')
                if question.question_type == 'yes_no_statements':
                    key = {str(k): str(v).strip().lower() for k, v in key.items()}
            else:
                key = correct_ids if question.question_type == 'multiple_select' else correct_ids[0] if len(correct_ids) == 1 else None
            if key is None:
                continue
            snapshots.append({'id': str(question.id), 'prompt': question.prompt,
                'question_type': question.question_type, 'instructions': question.instructions, 'note': question.note,
                'content': content, 'question_html': markup, 'concept': question.concept, 'difficulty': question.difficulty,
                'options': [{'id': str(item.id), 'text': item.option_text} for item in options],
                'correct_response': key, 'explanation': question.explanation or ''})
        if len(snapshots) >= 5:
            return bank, snapshots
        if len(snapshots) > len(best[1]):
            best = (bank, snapshots)
    return best


def public_question(question, redact_answer_metadata=False):
    result = {key: value for key, value in question.items() if key in {
        'id', 'prompt', 'options', 'question_type', 'instructions', 'note', 'content', 'question_html', 'concept', 'difficulty',
    }}
    if redact_answer_metadata:
        sensitive = re.compile(r'(?:correct|answer(?:.?key|s?)?$|explanation|is.?correct|score)', re.IGNORECASE)
        def scrub(value, key=None):
            if isinstance(value, dict):
                return {key: scrub(item, key) for key, item in value.items() if not sensitive.search(str(key))}
            if isinstance(value, list):
                return [scrub(item) for item in value]
            if key == 'question_html' and isinstance(value, str):
                return re.sub(
                    r'''\s+data-(?:correct[\w-]*|answer(?:-key)?|is-correct)\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)''',
                    '', value, flags=re.IGNORECASE)
            return value
        for key in ('content', 'question_html'):
            if key in result:
                result[key] = scrub(result[key], key)
    return result


def canonical(value):
    if isinstance(value, dict):
        return {str(key): canonical(item) for key, item in sorted(value.items())}
    if isinstance(value, list):
        return sorted((canonical(item) for item in value), key=str)
    return value.strip() if isinstance(value, str) else value


def score_answer(question, response):
    expected = question.get('correct_response', question.get('correct_option_id'))
    if response is None or response == '' or response == [] or response == {}:
        return False
    if isinstance(expected, dict):
        if not isinstance(response, dict):
            raise HTTPException(422, 'This question requires answers for its answer areas')
        if not set(response).issubset(expected):
            raise HTTPException(422, 'An answer area does not belong to this question')
        if question.get('question_type') == 'yes_no_statements' and not question.get('question_html'):
            response = {key: str(value).strip().lower() for key, value in response.items()}
    else:
        selected = response if isinstance(response, list) else [response]
        allowed = {item['id'] for item in question['options']}
        if any(not isinstance(item, str) or item not in allowed for item in selected):
            raise HTTPException(422, 'Option does not belong to this question')
        if len(set(selected)) != len(selected):
            raise HTTPException(422, 'Select each option at most once')
        if isinstance(expected, str) and isinstance(response, list):
            response = response[0] if len(response) == 1 else response
    return canonical(response) == canonical(expected)
