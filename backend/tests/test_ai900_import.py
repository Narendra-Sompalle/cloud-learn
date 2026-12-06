from scripts.import_ai900_pdf import parse_questions


def test_import_parser_handles_single_and_multiple_choice_keys():
    questions = parse_questions(["""QUESTION NO: 1
Which option is correct?
A. First
B. Second

Answer: B
Explanation: Authored explanation.
Reference: https://example.test

QUESTION NO: 2
Which two options should you select?
A. Alpha
B. Beta
C. Gamma

Answer: AC
"""])

    assert len(questions) == 2
    assert questions[0]["question_type"] == "single_choice"
    assert questions[0]["answer_labels"] == ["B"]
    assert questions[0]["explanation"] == "Authored explanation."
    assert questions[0]["status"] == "published"
    assert questions[1]["question_type"] == "multiple_select"
    assert questions[1]["answer_labels"] == ["A", "C"]
    assert questions[1]["content_json"]["required_selections"] == 2


def test_visual_question_without_transcribed_answer_area_stays_draft():
    questions = parse_questions(["""QUESTION NO: 5 HOTSPOT
For each of the following statements, select Yes if true. Otherwise, select No.

Answer: <map><c start="0" stop="1" /></map>
Explanation:
Box 1: Yes
"""])

    assert questions[0]["question_type"] == "yes_no_statements"
    assert questions[0]["status"] == "draft"
    assert questions[0]["content_json"]["statements"] == []
