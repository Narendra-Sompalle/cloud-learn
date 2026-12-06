import pytest
from pydantic import ValidationError
from app.schemas import GeneratedQuiz, QuizDetail

def test_generated_quiz_schema_rejects_unsupported_kind():
    payload={"title":"Quiz","questions":[{"kind":"essay","prompt":"Question?","explanation":"Because.","concept":"Concept","source_excerpt":"A sufficiently long exact source excerpt.","options":["A","B"],"correct_index":0}]}
    with pytest.raises(ValidationError):GeneratedQuiz.model_validate(payload)

def test_generated_quiz_schema_rejects_invalid_correct_index():
    payload={"title":"Quiz","questions":[{"kind":"multiple_choice","prompt":"Question?","explanation":"Because.","concept":"Concept","source_excerpt":"A sufficiently long exact source excerpt.","options":["A","B"],"correct_index":2}]}
    with pytest.raises(ValidationError):GeneratedQuiz.model_validate(payload)

def test_generated_quiz_schema_accepts_supported_question():
    payload={"title":"Quiz","questions":[{"kind":"scenario","prompt":"What happens?","explanation":"The source says so.","concept":"Concept","source_excerpt":"A sufficiently long exact source excerpt.","options":["A","B"],"correct_index":1}]}
    assert GeneratedQuiz.model_validate(payload).questions[0].correct_index==1

def test_quiz_retrieval_schema_never_serializes_answers_or_explanations():
    import uuid
    payload={"id":uuid.uuid4(),"topic_id":"cloud-storage","title":"Quiz","status":"published","version":1,"questions":[{"id":uuid.uuid4(),"kind":"multiple_choice","prompt":"Question?","explanation":"Answer explanation","concept":"Concept","position":0,"options":[{"id":uuid.uuid4(),"option_text":"A","position":0,"is_correct":True},{"id":uuid.uuid4(),"option_text":"B","position":1,"is_correct":False}]}]}
    serialized=str(QuizDetail.model_validate(payload).model_dump())
    assert "is_correct" not in serialized
    assert "explanation" not in serialized
