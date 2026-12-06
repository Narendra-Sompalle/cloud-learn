# AI-900 PDF question bank

The AI-900 PDF import uses the existing `certification_exams`, `exam_question_sets`, `exam_questions`, and `exam_question_options` SQL tables. The importer saves all 196 question records with source document, source page, source question number, source hash, question type, structured content, private answer key, and a draft/published status.

The PDF contains image-only hotspot and drag/drop answer areas, and some exhibit images contain answer markings. These questions are stored as `draft` and excluded from learner APIs until their visual content and keys are transcribed and reviewed. Text questions with complete prompts, options, and keys are published. The PDF's retired AI-900 exam availability is preserved rather than represented as a current certification.

## Import

Apply schema changes and import the adjacent `ai-900.pdf` file:

```bash
alembic upgrade head
python -m scripts.import_ai900_pdf --dry-run
python -m scripts.import_ai900_pdf
```

The importer checks the source fingerprint and is safe to rerun; an unchanged source is not duplicated. Use `python -m scripts.import_ai900_pdf /absolute/path/to/ai-900.pdf` for a different location.

## Frontend API

1. Call `GET /api/v1/exams?provider_id=azure` and locate the `AI-900` exam. Its `question_bank_available` flag reflects a published bank.
2. Call `GET /api/v1/exams/{exam_id}/question-bank?limit=100&offset=0`.
3. Render each item using `question_type`; use `prompt`, `instructions`, `note`, `content`, and ordered `options`. Paginate with the returned `pagination` object.

Example question-bank response:

```json
{
  "exam_id": "exam-uuid",
  "question_set_id": "set-uuid",
  "version": 1,
  "items": [{
    "id": "question-uuid",
    "position": 0,
    "question_type": "single_choice",
    "prompt": "Which business benefit should the company expect?",
    "instructions": null,
    "note": null,
    "content": {"source_content_incomplete": false, "source_pdf_version": "11.0"},
    "options": [
      {"id": "option-uuid", "label": "increased sales", "choice_label": "A", "position": 0}
    ],
    "source": {"document": "ai-900.pdf", "page": 1, "question_number": 1}
  }],
  "pagination": {"limit": 100, "offset": 0, "total": 96}
}
```

The question-bank endpoint never returns `answer_key_json` or option correctness. The existing practice-test start route returns single-choice questions and also omits answer keys. Multiple-select content is available through the question-bank endpoint; the current attempt grader remains single-choice. Do not make the retired exam look current or enable exam attempts solely because its archived PDF bank exists.
