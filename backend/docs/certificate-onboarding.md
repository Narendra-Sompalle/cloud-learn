# Certificate onboarding API

`POST /api/v1/content/certificates/onboard` creates a certification and optional course content in one database transaction. `GET /api/v1/content/certificates/{credential_id}/onboard` loads a saved certification, HTML lessons, lesson questions, and practice bank for the admin editor. `PUT /api/v1/content/certificates/{credential_id}/onboard` edits an existing certification and applies the same related-content workflow. `DELETE /api/v1/content/certificates/{credential_id}/onboard` permanently removes the certificate and its related content. A learning path linked only to that certificate is also removed with its enrollments and topic progress; shared paths remain. It returns `409` if an earned certificate, exam attempt, study plan, saved topic, or other retained learner history depends on the content. These routes require the authenticated admin session; normal authenticated learners receive `403`, and anonymous callers receive `401`.

Send `multipart/form-data` with a `metadata` JSON part and one `.html` file part for every `learning_topics[].file_part`. For example, if metadata names `html_0`, attach the HTML file using the multipart field name `html_0`. Legacy `pdf_sources` file parts remain supported for compatibility. The `/docs` OpenAPI schema documents the JSON metadata shape and dynamic binary file parts. `Idempotency-Key` is optional; when omitted, the backend derives a stable key from canonical metadata and file content hashes. Reusing an explicit key with changed content returns `409`.

Example metadata:

```json
{
  "certificate": {
    "provider_id": "azure",
    "name": "Azure Fundamentals",
    "code": "AZ-900",
    "area": "Cloud",
    "level": "Fundamentals",
    "url": "https://learn.microsoft.com/en-us/credentials/certifications/azure-fundamentals/",
    "status": "current"
  },
  "prerequisite_credential_id": null,
  "course_path_id": "azure-fundamentals",
  "learning_topics": [
    {
      "topic_title": "Cloud Concepts",
      "title": "Cloud Concepts",
      "slug": "cloud-concepts",
      "file_part": "html_0",
      "summary": "Core cloud service and deployment concepts.",
      "duration_minutes": 10
    }
  ],
  "quiz_questions": [],
  "practice_bank": null
}
```

Optional topic details on each HTML lesson are `summary`, `duration_minutes`, `example`, `simple_explanation`, and `simple_example`. Missing text fields get starter text derived from the topic title. Topic IDs are generated from the normalized topic title; the supplied slug is stored on the topic. Existing topics with a matching title are reused. Upload at most one HTML file for each topic in a request.

HTML files must be valid UTF-8 and fit within the configured request size. The server sanitizes the markup using an allow-list for lesson headings, paragraphs, lists, tables, links, callout classes, and code blocks. Scripts, styles, event attributes, unsafe links, and embedded active content are removed. The sanitized markup is stored in `topics.content_html`; uploaded bytes are not retained. New or replaced lesson content is published during onboarding so it is immediately available in the learner path.

Public `GET /api/v1/topics/{topic_id}` and path topic responses include `content_html` only when the topic lesson status is `published`; drafts return `content_html: null`. Change publication state with `PUT /api/v1/content/topics/{topic_id}/status?status=published`. The status endpoint also accepts `draft`, `reviewed`, and `archived`; publishing requires saved HTML lesson content.

PDF contents are parsed in memory. Extracted text is stored in `blog_posts.body` and a `blog_post_versions` row; the `BlogPost` status stays `draft`. The original PDF bytes are discarded after the request. Scanned PDFs require OCR before upload. Preview text is returned to the admin and the source remains hidden from learners until explicitly published.

Lesson questions are stored in `questions` and `question_options`, and are published with their quiz so they are available in the topic knowledge check. A `quiz_id` may be provided when choosing an existing quiz. If omitted, onboarding reuses the topic's only existing quiz, or creates a quiz named `<Topic title> Quiz` when no quiz exists. If a topic has multiple quizzes, the admin must select one explicitly. The response includes quiz IDs, titles, and whether each quiz was created during onboarding. Practice material creates or updates `certification_exams`, `exam_question_sets`, `exam_questions`, and `exam_question_options`; the question set and questions are published to Mock test during onboarding. Exam-bank questions are not assigned to a learning topic.

Prerequisites use the distinct `credential_prerequisites` table and are exposed as `prerequisite_credential_ids` in the credential directory. They are not written into `credential_recommendations`, which remain next-step suggestions. Omit `course_path_id`, send `null`, or send a blank string to create a dedicated learner-facing path for the certificate and link its onboarding topics. The path and HTML lesson content are published in the catalog. If `course_path_id` is provided, the endpoint appends the certificate and onboarding topics to that existing path without reordering existing entries. The response includes the path ID.

To repair certificates onboarded before automatic path creation was added, run `python -m scripts.backfill_onboarded_paths` from the backend directory to preview the changes, then rerun with `--apply` to create missing paths and restore topic links from onboarding history. The operation is safe to repeat.

Success returns the certificate ID, resolved topics, published HTML lessons (topic ID, title, slug, sanitized `content_html`, and status), any legacy draft PDF source IDs/previews, quiz IDs/titles/statuses, quiz question IDs, and optional practice question set ID, version, and status. Validation errors use the standard envelope and field paths, for example:

```json
{
  "error": {
    "code": "validation_error",
    "message": "Onboarding metadata is invalid",
    "details": {
      "metadata.learning_topics.0.file_part": "HTML file must use valid UTF-8 encoding"
    }
  }
}
```

Database writes commit together. Any related-content or database failure rolls the transaction back. Repeated identical requests return their original response; different content with the same idempotency key returns `409`.
