# Cloudpath Learning API

Study planning, resume, completion feedback, certificate sharing, help, and support routes are documented in [docs/learner-profile-flows.md](docs/learner-profile-flows.md).
Private topic-quiz challenges, scoring, deadlines, participant privacy, blocking, and reporting are documented in [docs/quiz-challenges.md](docs/quiz-challenges.md).

FastAPI + PostgreSQL backend for the Cloudpath frontend. Account endpoints issue revocable HttpOnly cookie sessions; learner-owned data routes require authentication and verify that the learner belongs to the signed-in account. Catalog, health, and public certificate verification routes remain public. Learner UUIDs are identifiers, not credentials.

## Application layout

The backend is organized by responsibility. HTTP endpoints live under `app/api/routes/`; database-backed workflows live in `app/services/`; Gemini agent execution is isolated under `app/agents/`; SQLAlchemy models and Pydantic schemas are grouped by domain. PostgreSQL and uploaded files run locally. Gemini API is used only for optional LLM generation.

```text
app/
├── agents/                 # LLM agent definitions and execution
├── api/
│   ├── routes/             # Health, catalog, learners, quizzes, AI, content, assets
│   ├── dependencies.py     # Shared API dependencies and response helpers
│   ├── middleware.py       # Request middleware and exception handling
│   └── router.py           # API route registration
├── core/                   # Runtime configuration and logging
├── database/               # SQLAlchemy base, engine, and session lifecycle
├── infrastructure/         # Local filesystem storage
├── models/                 # ORM models grouped by business domain
├── schemas/                # API and generated-content schemas
├── services/               # Database-backed use cases
└── main.py                 # FastAPI application factory and entry point
```

Start the application with `python -m uvicorn app.main:app`.

Google, Facebook, and Apple sign-in setup, callback URLs, and account handling
are documented in [social-login.md](docs/social-login.md). Successful first sign-in
creates the learner profile without a separate registration form.

## Local run

### One command (recommended)

From this folder run:

```sh
bash scripts/dev-up.sh
```

The script creates `.env` if needed, makes `.venv`, installs dependencies, uses the PostgreSQL URL in `.env`, migrates the schema, removes legacy synthetic exam banks and demo fixtures, then runs Uvicorn. It does not seed example content; Admin onboarding is the source of learner-facing certificates and paths. Keep this terminal open while using the API; press `Ctrl+C` to stop the API. It does not start cloud infrastructure. Set `USE_DOCKER_DB=1` only if you want PostgreSQL in a local Compose container.

For a separately installed PostgreSQL server, make sure it is running and `DATABASE_URL` points to your local `cloudpath` database before starting the script.

Install project dependencies in the same Python environment that runs Uvicorn.
Daily earnings requires the declared `tzdata` dependency to recognize browser
timezone aliases such as `Asia/Calcutta`, including on systems with a reduced
timezone database. Daily totals use local midnight in that timezone.

### Manual setup

```sh
cp .env.example .env
python3 -m venv .venv
source .venv/bin/activate
pip install -e '.[dev]'
# Ensure local PostgreSQL is running and DATABASE_URL points to it.
python -m alembic upgrade head
python -m scripts.remove_synthetic_data
python -m uvicorn app.main:app --reload
```

The API is at `http://localhost:8000`; interactive OpenAPI docs are at `/docs`, JSON OpenAPI at `/openapi.json`. `DATABASE_URL` is for host-run API and commands; `DATABASE_URL_DOCKER` is for the API container. Keep `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD`, and both URLs consistent. The `.env.example` password is a development placeholder; replace it and keep `.env` out of version control. URL-encode reserved characters in database usernames or passwords.

`python -m scripts.import_frontend` is an optional import of the legacy baseline catalog, provider exam catalog, journeys, and bundled topic quiz examples. It is not run during startup and will repopulate those records if run. Onboard certificates and their content through Admin for the normal V1 workflow.

Synthetic demo fixtures are disabled. `scripts/dev-up.sh` removes legacy synthetic practice banks and fixed demo fixtures on startup. While no certificate has been onboarded, `python -m scripts.remove_synthetic_data` also clears the legacy unlinked course, quiz, exam, and journey catalog while preserving provider names and learner accounts. If you start Uvicorn directly, run that command once after migrations or when clearing the old baseline catalog.

Run `python -m scripts.smoke_api` after migration and import to exercise the HTTP API routes against the configured local database. It uses disposable records and cleans them up; exam-mode coverage runs when a published exam question bank exists. Add `--with-ai` to publish a temporary source, call Gemini through the Developer API, validate and publish the generated quiz, then clean up the records. This optional check requires `GOOGLE_API_KEY`, internet access, and may use Gemini API quota. The normal smoke run does not call Gemini. Run `python -m pytest` for the unit suite.

```sh
curl http://localhost:8000/api/v1/learners/00000000-0000-4000-8000-000000000001
curl http://localhost:8000/api/v1/learners/00000000-0000-4000-8000-000000000001/progress
curl http://localhost:8000/api/v1/learners/00000000-0000-4000-8000-000000000001/saved-topics
curl http://localhost:8000/api/v1/learners/00000000-0000-4000-8000-000000000001/quiz-attempts
```

## Environment

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | Local PostgreSQL SQLAlchemy URL. |
| `PUBLIC_WRITES_ENABLED` | Set `false` to disable public content, progress, attempt, upload, and learner writes. |
| `AI_GENERATION_ENABLED` | Set `false` to disable Gemini generation independently. |
| `AI_TIMEOUT_SECONDS` | Maximum duration for one ADK/Gemini generation call. |
| `MAX_REQUEST_BYTES` | Limit request body based on Content-Length. |
| `RATE_LIMIT` | SlowAPI per-IP default, e.g. `60/minute`. |
| `GEMINI_MODEL_ID` | Configurable Gemini model ID. |
| `GOOGLE_API_KEY` | Gemini Developer API key for optional LLM generation. Keep it in the ignored local `.env` file. |
| `STORAGE_PROVIDER` | `local` only. |
| `STORAGE_LOCAL_DIR`, `STORAGE_PUBLIC_BASE_URL` | Local object directory and URL base. |
| `MAX_LOGO_BYTES` | Image upload size ceiling. |
| `PASS_PERCENT`, `LOG_LEVEL` | Quiz pass threshold and application logging. |
| `AUTH_SESSION_TTL_HOURS` | Session lifetime (default `720`, maximum `8760`). |
| `CORS_ALLOWED_ORIGINS` | Comma-separated browser origins allowed to make credentialed requests; defaults to Vite on localhost ports 5173 and 5174. |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USERNAME`, `SMTP_APP_PASSWORD`, `SMTP_FROM_EMAIL` | STARTTLS settings for signup verification, welcome emails, and admin invitations. Email links use `OAUTH_FRONTEND_URL`. |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `ADMIN_DISPLAY_NAME` | Local bootstrap administrator account, used by `python -m scripts.seed_admin`. Keep the password in the ignored `.env` file. |

## Administrator content management

Revision `0020_admin_accounts` adds the `users.is_admin` role flag. Sign up remains a normal learner flow; a browser login response and `GET /api/v1/auth/me` include `user.is_admin`. The frontend should use that flag to send an administrator to its admin dashboard after the shared login page. The backend independently enforces the role: all `/api/v1/content/*` writes and content-asset uploads/edits require an authenticated administrator. Public catalog and learner reads remain public or learner-authenticated as before.

Set `ADMIN_EMAIL`, `ADMIN_PASSWORD`, and optionally `ADMIN_DISPLAY_NAME` in the local ignored `.env`, then run:

```sh
alembic upgrade head
python -m scripts.seed_admin
```

The seed command creates or promotes the configured account and creates its learner profile if needed. Never configure the bootstrap password in committed source or `.env.example`.

Admins can use the existing path/topic/blog/documentation write endpoints, add catalog credentials at `POST /api/v1/content/credentials`, attach credentials to paths and recommendations, and add/edit/remove quiz questions under `/api/v1/content/quizzes/{quiz_id}/questions` and `/api/v1/content/questions/{question_id}`. Changes to question sets with learner answer history are blocked to protect prior results. Credential removal marks it retired to preserve learner-earned records.

For exam practice banks, create or update an exam under `/api/v1/content/exams`, create a new version with `POST /api/v1/content/exams/{exam_id}/question-sets`, then review and publish it with `PUT /api/v1/content/question-sets/{question_set_id}/status?status=reviewed|published`. The question-set API accepts structured, authorized practice questions with options and answer keys; published banks immediately appear through the existing public exam/practice APIs. This versioning keeps historical practice attempts attached to their original question bank.

PDF learning sources can be uploaded to `POST /api/v1/content/topics/{topic_id}/pdf-source` with `title`, `slug`, and a PDF file. The backend extracts selectable text and saves it as a **draft** blog/article version in PostgreSQL, where the existing AI quiz generator can use it after an admin publishes it. Scanned PDFs need OCR before upload. The original PDF binary is not retained by this endpoint. Question-bank ingestion is structured JSON; arbitrary exam-dump PDFs are not automatically converted into questions.

For certificate setup, use `POST /api/v1/content/certificates/onboard`, `GET`/`PUT /api/v1/content/certificates/{credential_id}/onboard` to edit, or `DELETE` that credential route to permanently remove its related content. These admin-only endpoints persist certificate details and optional topics, published HTML lessons and quizzes, published exam banks, and draft PDF sources together. Deleting a path linked only to that certificate also removes its enrollments and topic progress; shared paths stay available; deletion is blocked with `409` when an earned certificate, attempt, study plan, or other retained learner history depends on the content. See [certificate onboarding API](docs/certificate-onboarding.md) and `/docs` for the request and response contracts.

For local development, keep the Gemini API key in `.env`; `.env` is ignored by Git and must not be committed. PostgreSQL and asset files stay on the local machine.

## API inventory (`/api/v1`)

* `GET /health/live`, `GET /health/ready` (readiness checks PostgreSQL).
* `POST /auth/signup` emails a verification code; `POST /auth/signup/verify` checks the code and creates the account and learner profile; `POST /auth/signup/resend` sends a replacement code; `POST /auth/login` (`email`, `password`) signs in; `GET /auth/me` restores the account and learner profile, including session `expires_at`; `POST /auth/logout` revokes the current session. Signup verification and login set an HttpOnly `cloudpath_session` cookie; browser API requests must use `credentials: "include"`. Signup verification and login responses include `user.id`, `user.email`, `user.learner_id`, `user.display_name`, and `expires_at`, never the session token. The old `/auth/register` route remains as a compatibility alias. Passwords use PBKDF2 hashes, and only session token hashes are stored. Unsafe requests from browsers must have an allowed `Origin`; configure `CORS_ALLOWED_ORIGINS` for Vite and deployed frontend origins. Cookies are `SameSite=Lax`, HttpOnly, and Secure on non-localhost hosts or HTTPS.
* `GET /providers`; `GET /catalog` returns providers plus published paths with ordered topics, credentials, documentation, and path assets in one request for the learner browse screen; `GET /paths` (provider_id, level, search, limit, offset); `GET /paths/{path_id}`; `GET /topics/{topic_id}`; `GET /certification-journeys` (provider_id or frontend-compatible provider display name, area, role, search, limit, offset).
* `GET /credential-directory` (optional provider_id, area, level, search, status, limit, offset); omitting provider_id returns certificates across providers, including standalone certificates not linked to a learning path. Results include catalog availability, status notes, and known status effective dates. A retiring credential is returned as retired after its stored effective date. `GET /credential-pathways` (provider_id).
* `GET /learners/{learner_id}/learning-paths` returns only started, unfinished paths without an issued course certificate, ordered by recent activity. Each path includes its linked exam credentials. `GET/POST /learners/{learner_id}/earned-credentials` reads or records vendor certifications independently of Cloudpath course certificates. New learner-reported records always start `unverified`; clients cannot set verification status.
* `GET /learners/{learner_id}/credential-recommendations` returns curated next credentials based on earned vendor credentials, filters out credentials already recorded as earned, and includes any published Cloudpath learning paths linked to each recommendation. These learner routes require the `cloudpath_session` cookie and verify learner ownership.
* `GET /learners/{learner_id}/certifications` returns every external provider certification independently of recommendation configuration. `POST` accepts a catalog `credential_id` or a self-reported `{provider, credential_name, exam_code, earned_at, expires_at?}` record; `PUT` updates one and `DELETE /learners/{learner_id}/certifications/{certification_id}` removes one. New records are labeled `source: self_reported` and `verification_status: unverified`. Duplicate learner/provider/exam-code/earned-date achievements return `409`. Cloudpath course-completion certificates are not included.

Example self-reported certification request (send with `credentials: "include"`):

```http
POST /api/v1/learners/{learner_id}/certifications
Content-Type: application/json

{"provider":"AWS","credential_name":"AWS Certified Solutions Architect – Associate","exam_code":"SAA-C03","earned_at":"2026-10-25","expires_at":"2029-10-25"}
```

`GET /api/v1/auth/me` returns the authenticated user's `id`, `email`, `learner_id`, `display_name`, and session `expires_at`.
* `PUT /content/paths/{path_id}/credentials` replaces the ordered credential links for a learning path. `PUT /content/credentials/{credential_id}/recommendations` replaces curated next-credential links and their rationale. These content writes follow `PUBLIC_WRITES_ENABLED`.
* `GET /paths/{path_id}/assets`; `POST /content/paths/{path_id}/assets` (PNG/JPEG/WebP, bounded bytes, local filesystem storage).
* `POST /learners`; `GET /learners/{learner_id}`; `PUT /learners/{learner_id}/active-path?path_id=...`; `GET /learners/{learner_id}/progress`; `PUT /learners/{learner_id}/progress/{path_id}/{topic_id}`.
* `GET/PUT /learners/{learner_id}/saved-topics[/{topic_id}]`; `GET /learners/{learner_id}/activity` (optional `from_date`, `to_date`, `timezone_offset_minutes`, `limit`, `offset`); `POST /learners/{learner_id}/activity` records a `lesson_opened` or `quiz_attempted` event; `GET /learners/{learner_id}/activity/summary` (weekly activity calendar and current streak); `GET /learners/{learner_id}/dashboard` (active path, next/revisit topics, weekly streak, recent activity); `GET /learners/{learner_id}/quiz-attempts`; `GET /learners/{learner_id}/insights`.
* `GET /quizzes`; `GET /quizzes/{quiz_id}` (correct answers omitted and configured `pass_percent` included); `POST /quizzes/{quiz_id}/attempts?learner_id=...` (one point per question; grades against `pass_percent` and returns correct answers/explanations only after submission).

Quiz attempts accept one answer per published question and are bound to the learner from the owned `learner_id` query parameter:

```json
{"path_id":"aws-practitioner","answers":[{"question_id":"<question-uuid>","option_id":"<option-uuid>"}]}
```

The response includes `attempt_id`, `path_id`, `score`, `total`, `passed`, `pass_percent`, and per-answer review with correct option IDs and explanations.

* `POST /ai/quizzes?topic_id=...`; `POST /ai/tutor` is the single streaming lesson tutor API for both direct questions and requests such as “explain simply”; `GET /ai/runs/{run_id}` returns saved output; `PUT /content/quizzes/{quiz_id}/status?status=reviewed|published|archived`.
* `GET /exams[?provider_id=...]`; `POST /learners/{learner_id}/practice-tests` starts a learning or exam-mode attempt; `POST /practice-tests/{attempt_id}/submit` submits and grades it. These learner-specific and attempt routes require a session belonging to the attempt owner. Correct options are withheld until submission.
* Content writes: `POST/PUT/DELETE /content/paths`, `/content/topics`, `/content/blogs`, and `/content/documentation-links` (POST for collection, item ID for PUT/DELETE).

Revision `0009_credential_roadmaps` adds `path_credentials` (many-to-many path/credential links), `learner_credentials` (vendor certifications earned by a learner), `credential_recommendations` (ordered source-to-next-credential roadmap edges), and learner-path `status`/`last_activity_at`. Existing learner paths are backfilled as `completed` when `completed_at` is set, otherwise `in_progress`; `last_activity_at` uses the latest matching activity or falls back to completion/start time. Apply it with `alembic upgrade head` after updating the backend.

Revision `0010_learner_cred_detail` extends the existing `learner_credentials` table for both catalog-linked and self-reported external certifications, including expiry, provider and exam snapshots, and uniqueness by earned date. Cloudpath course-completion certificates remain in the separate `learner_certificates` table. Apply it with `alembic upgrade head`.

Revision `0011_path_ordering` adds stable path ordering. Revision `0012_credential_status_dates` stores known dates for imported retirement/availability metadata. Re-run `python -m scripts.import_frontend` after upgrading to populate the new fields from the current frontend catalog.

Revision `0013_journey_area` adds optional journey area/category metadata. The current frontend import only populates area when its source journey supplies one; it does not infer categories.

Example content payloads (replace UUID placeholders with IDs from `/api/v1/credential-directory`):

```http
PUT /api/v1/content/paths/azure-fundamentals/credentials
{"credentials":[{"credential_id":"<AZ-900-UUID>","position":0,"is_primary":true}]}

PUT /api/v1/content/credentials/<AZ-900-UUID>/recommendations
{"recommendations":[
  {"recommended_credential_id":"<AZ-104-UUID>","position":0,"rationale":"Builds on Azure fundamentals with hands-on administration."},
  {"recommended_credential_id":"<AI-200-UUID>","position":1,"rationale":"Explore applied AI engineering on Azure."},
  {"recommended_credential_id":"<AZ-305-UUID>","position":2,"rationale":"Continue toward Azure solution architecture."}
]}
```

Path search now includes linked exam codes and names, and path list/detail responses include a `credentials` array with credential ID, provider, exam code, name, official URL, and catalog status. For example, `GET /api/v1/paths?search=AZ-104` finds any published learning path linked to AZ-104. To record a learner-reported certification, use `POST /api/v1/learners/{learner_id}/earned-credentials` with `{ "credential_id":"<UUID>", "earned_at":"2026-10-25", "source":"learner_reported" }`; do not send a verification status. Recommendations then return every configured next credential not present in that learner's earned-credential records.

Writes and AI generation are rate-limited and can be disabled by configuration. There is no reset endpoint. Error responses use `{ "error": { "code", "message" } }`; FastAPI's OpenAPI includes request and response models.

### Streaming lesson tutor

`POST /api/v1/ai/tutor` is the streaming API for learner questions, follow-ups, and requests to explain a topic simply. It records each run and reserves/reconciles learner AI tokens using the `0015_ai_token_usage` schema. Answers are grounded in the selected course/topic, its terms, official references, and up to three published articles. The latest question is answered directly; unsupported lesson-specific details are identified rather than guessed. Gemini requires `GOOGLE_API_KEY` and `AI_GENERATION_ENABLED=true`.

```http
POST /api/v1/ai/tutor
Content-Type: application/json

{
  "path_id": "gcp-foundations",
  "topic_id": "gcp-cloud-basics",
  "message": "Explain regions in simple English and give an example.",
  "history": []
}
```

The response is `text/event-stream`: `meta` contains `conversation_id` and `run_id`; each `delta` contains `text` to append to the answer; `done` contains the complete `answer` and both IDs; `error` contains a user-safe message. Send recent conversation messages in `history` on follow-up requests and reuse the returned `conversation_id`. POST streaming clients should use `fetch` with a response-body reader; native `EventSource` only supports GET. `GET /api/v1/ai/runs/{run_id}` retrieves the persisted final answer later.

Dashboard week dates use the supplied fixed `timezone_offset_minutes` (minutes east of UTC; e.g. `330` for India), with Sunday as the first day. If `week_start` is omitted, it is the Sunday of the current week in that offset. Activity date filters are inclusive local dates. Active days count distinct dates with at least one recorded learning activity. The current streak counts consecutive active local dates ending today, or yesterday when today has no activity. `up_next` selects the first active-path topic in `not_started` or `learning` status; `revisit` prefers the first `needs_review` topic, then the lowest topic insight below 70% mastery. A topic is never returned in both slots. Repeated progress updates with no status change and repeated activation of the current path do not create duplicate activity rows.

### Recording learner activity

`POST /api/v1/learners/{learner_id}/activity` requires the account session cookie and the same allowed browser `Origin` as other learner writes. The path must exist and the topic must belong to that path. The server sets the activity label and timestamp; clients cannot submit either value. Supply one UUID event ID per user action and reuse it on retries:

```json
{
  "event_id": "a72f9228-83e9-4c90-967c-fd53cb43af30",
  "event_type": "lesson_opened",
  "path_id": "aws-practitioner",
  "topic_id": "cloud-concepts"
}
```

`event_type` may be `lesson_opened` or `quiz_attempted`. The `201` response includes the stored activity (`id`, `learner_id`, `path_id`, `topic_id`, `event_id`, `event_type`, server-generated `label`, and `occurred_at`). Repeating the same event ID and payload returns that same record with `200`; reusing the ID with different event data returns `409`. These records appear in the activity feed and dashboard and count toward weekly active days/streaks. Revision `0008_activity_event_dedupe` adds the nullable event ID and per-learner uniqueness constraint while preserving existing activity rows.

Example requests:

```sh
curl 'http://localhost:8000/api/v1/learners/LEARNER_UUID/dashboard?timezone_offset_minutes=330&goal_days=4&activity_limit=10'
curl 'http://localhost:8000/api/v1/learners/LEARNER_UUID/activity/summary?week_start=2026-10-18&timezone_offset_minutes=330&goal_days=4'
curl 'http://localhost:8000/api/v1/learners/LEARNER_UUID/activity?from_date=2026-10-18&to_date=2026-10-24&timezone_offset_minutes=330&limit=20'
```

Practice-test question banks use the existing `certification_exams`, `exam_question_sets`, `exam_questions`, and `exam_question_options` tables from migration `0003_practice_test_tables`. Attempts and answer snapshots are stored in `practice_test_attempts` and `practice_test_attempt_answers`. Importing or syncing the frontend catalog updates exam listings only; it does not generate question banks. Mock tests are available when an administrator has onboarded and published exam questions. Topic quizzes remain separate from full-exam question banks.

### Course final exams and certificates

Course completion now issues a certificate after every required topic quiz has been passed, without an additional final exam. Quiz submission returns the certificate; earlier completed courses can request it through `POST /api/v1/learners/{learner_id}/paths/{path_id}/completion`. The backend validates mastery and passing quiz history, freezes the aggregate quiz score, and marks the enrollment completed. Apply `0034_topic_completion_certs` with `alembic upgrade head`. Existing final-exam certificates and APIs below remain supported.

Migration `0005_course_final_certs` adds course-specific published-bank links, final-exam attempts and answer snapshots, and durable certificate records. Migration `0006_certificate_expiry` adds non-null `expires_at`, backfilled from `issued_at` plus one calendar year. Apply both with `alembic upgrade head`. New certificate issue and expiry timestamps are set by the backend; clients cannot supply or extend expiry. A certificate is `valid` only while current server time is before `expires_at`; at or after that timestamp it is `expired`. A revoked certificate remains `revoked`. Set `FINAL_EXAM_PASS_PERCENT` to an integer from 1 to 100; it defaults to `70` and is snapshotted when an attempt starts. Final-exam banks require authored questions to be reviewed and published.

The final-exam start endpoint requires an enrolled learner and mastery of every required topic:

```http
POST /api/v1/learners/{learner_id}/paths/{path_id}/final-exam
Content-Type: application/json

{"question_count": 10}
```

The response contains `attempt_id`, `path_id`, `status`, `total_questions`, and questions with option IDs/text. It omits correct answers and explanations. Submit the exact question set to grade and issue a certificate when the server-computed score meets the threshold:

```http
POST /api/v1/final-exams/{attempt_id}/submit
Content-Type: application/json

{"answers":[{"question_id":"<question-uuid>","selected_option_id":"<option-uuid>"}]}
```

The submission response contains `score`, `total_questions`, `pass_threshold`, `passed`, answer review, and a nullable certificate summary. A repeat submission with the same answers returns the saved result; changed answers receive `409`. Certificate records and generated PDF files are persisted via the configured local storage directory.

```http
GET /api/v1/learners/{learner_id}/certificates
GET /api/v1/learners/{learner_id}/certificates/{certificate_id}
GET /api/v1/learners/{learner_id}/certificates/{certificate_id}/download
```

The list, detail, and final-exam submission certificate objects include `id`, `path_id`, `certificate_number`, `course_title`, `provider_name`, `learner_display_name`, `score`, `total_questions`, `score_percentage`, `issued_at`, `expires_at`, `download_url`, `status`, and derived `validity_status`. The download response includes `X-Certificate-Status`, `X-Certificate-Validity-Status`, and `X-Certificate-Expires-At` headers. Expired documents remain downloadable; revoked documents return `410`.

Public verification exposes only certificate number, course title, provider name, learner display name, issue and expiry timestamps, and validity status:

```http
GET /api/v1/certificates/{certificate_number}/verify
```

After certificate issuance, the backend activates the learner's most-complete unfinished enrolled course. Ties use most recent learning activity and then path ID. If no unfinished enrollment is available, it enrolls and activates the first eligible published course in stable path-ID order, or clears the active path if no eligible course remains. The dashboard reads this persisted active path. The active-path update endpoint remains available for explicit selection. The learner UUID identifies the learner and is not an authentication token.

### Frontend integration examples

Start signup and submit the emailed code in the same browser. Verification issues the HttpOnly session cookie. Restore the current profile on page load with `/auth/me`; use the returned learner ID as the profile identifier, and send cookies on API calls:

```ts
await fetch(`${API}/api/v1/auth/signup`, {
  method: 'POST', credentials: 'include',
  headers: {'Content-Type':'application/json'},
  body: JSON.stringify({email, display_name, password, accepted_terms: true, terms_version})
})
// After the learner enters the code from the email:
const session = await fetch(`${API}/api/v1/auth/signup/verify`, {
  method: 'POST', credentials: 'include',
  headers: {'Content-Type':'application/json'},
  body: JSON.stringify({email, code})
}).then(r => r.json())
const learnerId = session.user.learner_id
const current = await fetch(`${API}/api/v1/auth/me`, {credentials: 'include'})
```

Replace local catalog calls with `GET /api/v1/paths`, `GET /api/v1/paths/{id}`, `GET /api/v1/topics/{id}`, `GET /api/v1/certification-journeys`, `GET /api/v1/credential-directory`, and `GET /api/v1/credential-pathways`. Existing frontend provider labels map as AWS → `aws`, Microsoft Azure → `azure`, Google Cloud → `google-cloud`; path, topic, and journey IDs are preserved. UI status labels map to API enums: `Not started` → `not_started`, `Learning` → `learning`, `Needs review` → `needs_review`, `Mastered` → `mastered`. Topic bookmarks use the learner-specific saved-topic routes. Quiz attempts submit `{ "path_id":"aws-practitioner", "answers": [{"question_id":"...","option_id":"..."}] }`; construct the UI result from the server response rather than grading locally. All profile-specific requests must use `credentials: "include"` and the `learner_id` returned by `/auth/me`; keep profile state in memory and let the HttpOnly cookie restore the signed-in session.

## Data and provenance

Certification journeys and credential-directory records are stored in PostgreSQL and served by the public catalog API. The browser does not contain a certification catalog or roadmap fallback; an empty database response produces an empty state. Admins manage roadmaps in the Certification roadmaps section and credential/course content in Certifications. The migrations seed the initial provider catalog, while subsequent edits are persisted through the admin API. The browser's demo learner, activity and attempts are not imported. Uploads write actual image bytes to object storage and metadata to PostgreSQL.

### Certification journey records

The database is the source of truth for certification journeys. Admins create, edit, and remove journeys through the Certification roadmaps section; the public site reads the same rows through `GET /api/v1/certification-journeys`. Roadmap steps are stored as ordered rows in `certification_journey_steps` and include their names, exam codes, notes, links, and prerequisite flags.

The tables are `providers`, `certification_journeys`, and `certification_journey_steps`. A journey requires `id`, `provider_id`, `role`, `title`, and `summary`; `area` is nullable. Each ordered step requires `position`, `name`, `exam`, `note`, and `url`, with `is_optional` and `is_required` booleans. `credential_id` optionally links a roadmap milestone to an in-app credential and is populated when an admin uploads a course ZIP for that roadmap step. No journey publication-status column or publication filter exists: journey rows are returned as stored. The UI renders a journey only when it maps to one of its known providers and has at least one step.

`GET /api/v1/certification-journeys` returns a JSON array with `id`, `provider_id`, `area`, `role`, `title`, `summary`, and ordered `steps`. Each response step includes its ID, optional `credential_id`, `name`, `exam`, `exam_code` (derived when `exam` matches the API's exam-code pattern, otherwise null), `note`, `url`, `optional`, and `required`. Filters are `provider_id` (stable ID), `provider` (provider display name used by the frontend API client), `area`, `role`, and `search` (title/summary), plus `limit` and `offset`. If both provider filters are supplied, `provider_id` takes precedence. The admin ZIP onboarding form requires selecting the provider and roadmap milestone; the backend validates the selection and connects the uploaded course credential to that milestone.

AI quizzes use `google-adk`'s Python `LlmAgent` and `Runner` with the Gemini Developer API. Only the selected published blog version and topic title/summary are provided. The exact blog version is referenced from the generation run and the run ID from the quiz/questions. Output is validated against Pydantic fields and each excerpt must occur in that source. ADK has no tools for SQL or learner data. Generation fails visibly and records a run. The local setup has no Vertex AI or S3 configuration. Read the current [Google ADK Python documentation](https://google.github.io/adk-docs/) and [ADK PyPI project](https://pypi.org/project/google-adk/) for runtime compatibility and release updates.

## Schema overview

```mermaid
erDiagram
  PROVIDERS ||--o{ CERTIFICATION_PATHS : offers
  CERTIFICATION_PATHS ||--o{ PATH_TOPICS : contains
  TOPICS ||--o{ PATH_TOPICS : appears_in
  TOPICS ||--o{ BLOG_POSTS : explains
  BLOG_POSTS ||--o{ BLOG_POST_VERSIONS : versions
  TOPICS ||--o{ QUIZZES : assesses
  QUIZZES ||--o{ QUESTIONS : contains
  QUESTIONS ||--o{ QUESTION_OPTIONS : offers
  LEARNERS ||--o{ LEARNER_PATHS : enrolls
  LEARNER_PATHS ||--o{ TOPIC_PROGRESS : tracks
  LEARNERS ||--o{ SAVED_TOPICS : saves
  LEARNERS ||--o{ QUIZ_ATTEMPTS : submits
  QUIZ_ATTEMPTS ||--o{ QUIZ_ATTEMPT_ANSWERS : records
  LEARNERS ||--o{ LEARNER_TOPIC_INSIGHTS : aggregates
  LEARNERS ||--o{ LEARNING_ACTIVITY : creates
  AI_AGENTS ||--o{ AI_GENERATION_RUNS : executes
  BLOG_POST_VERSIONS ||--o{ AI_GENERATION_RUNS : grounds
  AI_GENERATION_RUNS ||--o{ QUIZZES : provenance
  PROVIDERS ||--o{ CERTIFICATION_EXAMS : offers
  CERTIFICATION_EXAMS ||--o{ EXAM_QUESTION_SETS : versions
  EXAM_QUESTION_SETS ||--o{ EXAM_QUESTIONS : contains
  TOPICS ||--o{ EXAM_QUESTIONS : categorizes
  EXAM_QUESTIONS ||--o{ EXAM_QUESTION_OPTIONS : offers
  LEARNERS ||--o{ PRACTICE_TEST_ATTEMPTS : takes
  LEARNER_PATHS ||--o{ PRACTICE_TEST_ATTEMPTS : learning_mode_requires_started_path
  CERTIFICATION_PATHS o|--o{ PRACTICE_TEST_ATTEMPTS : learning_mode
  CERTIFICATION_EXAMS o|--o{ PRACTICE_TEST_ATTEMPTS : exam_mode
  EXAM_QUESTION_SETS ||--o{ PRACTICE_TEST_ATTEMPTS : uses
  PRACTICE_TEST_ATTEMPTS ||--o{ PRACTICE_TEST_ATTEMPT_ANSWERS : records
  EXAM_QUESTIONS ||--o{ PRACTICE_TEST_ATTEMPT_ANSWERS : answered
  EXAM_QUESTION_OPTIONS o|--o{ PRACTICE_TEST_ATTEMPT_ANSWERS : selected
```

Practice-test tables are separate from the existing lesson quiz tables (`quizzes`, `questions`, `question_options`, `quiz_attempts`, and `quiz_attempt_answers`); those lesson quiz tables remain unchanged. Revision `0003_practice_test_tables` adds `certification_exams`, versioned `exam_question_sets`, `exam_questions`, `exam_question_options`, `practice_test_attempts`, and `practice_test_attempt_answers`. A learning-mode attempt must reference a matching `learner_paths` enrollment and a selected learning path. Its question selection should be limited by the application to topics marked `mastered` for that learner and path. Exam mode references an exam and its question set, with no learning-path enrollment required. The schema pins each attempt to one question-set version and snapshots answer text for historical review. Scores store the number correct and total question count. The option index prevents multiple correct options; publishing logic must still ensure each question has at least two options and one correct option.

Exam availability is one of `available`, `unavailable`, `retiring`, or `retired`; question-set status is `draft`, `reviewed`, `published`, or `archived`; question-set source is `synthetic`, `agent`, or `curated`. `synthetic` remains a recognized legacy source value for existing databases; no seeder creates synthetic question content. The SQL reference is `migrations/sql/0003_practice_test_tables.sql`; the Alembic upgrade and downgrade are in `migrations/versions/0003_practice_test_tables.py`.

Revision `0028_learner_mistakes` adds the learner-owned `learner_mistakes` review queue. Topic quiz submissions are recorded with their `quiz_attempts`/quiz/question identifiers; practice exam submissions retain their `practice_test_attempts`/question-set/question identifiers. The API deduplicates by learner, source, and source question while appending attempt history. `GET /api/v1/learners/{learner_id}/mistakes` supports `path_id`, `topic_id`, and `source` filters. Retry and reviewed-state mutations verify that the review row belongs to the authenticated learner. Apply the migration with `alembic upgrade head`.

The rest of the schema includes learners, providers, certification_paths, topics, path_topics, blog_posts, blog_post_versions, topic_terms, documentation_links, certification_assets, ai_agents, ai_generation_runs, learner_paths, topic_progress, saved_topics, learner_topic_insights, and learning_activity. It also includes `certification_journeys`, `certification_journey_steps`, `credential_categories`, `credentials`, `credential_pathways`, and `credential_pathway_steps` to preserve the existing provider certification screens. UUIDs are used for anonymous learners and generated records; imported provider/path/topic/journey IDs remain stable text keys. Alembic revision `0001_initial_schema` creates the initial metadata schema; later changes should use reviewed forward migrations.

## Operational notes and limits

Migration `0007_user_authentication` adds `users`, `auth_sessions`, a case-insensitive unique email index, and nullable `learners.user_id`. Signup creates one learner profile tied to the account. Existing learner rows remain unclaimed (`user_id=NULL`) because the backend has no safe account-claim mechanism; they cannot be accessed through the authenticated learner routes until an explicit claim flow is implemented. Progress, active paths, saved topics, quizzes, practice tests, activity, and certificates remain attached through that learner ID. Rate limits are per source IP and are not a substitute for deployment-level abuse controls. PostgreSQL uses bounded pooling, pre-ping, and finite acquisition timeout. Uploads are limited by MIME allowlist and byte count. No sensitive values are logged. The current app uses local PostgreSQL and filesystem storage; deployment and managed storage can be added later.

Schema is PostgreSQL-specific (UUID, JSONB, timestamptz). No external DB integration or live Gemini call is required to run the unit tests.
## Learner profiles and follows

Learner profiles and approval-based follows are documented in
[learner-follows.md](docs/learner-follows.md). Apply migration
`0039_learner_follows` before running the updated API. The existing notification
bell includes private follow requests and acceptance messages. My profile lets
learners open their own follower/following lists, and profiles opened from the
leaderboard expose accepted names and profile links to signed-in learners.
Private account details and personal messaging are not provided.

# AI token usage

AI allowances use UTC calendar months and default to 100,000 included tokens per learner. Revision `0029_increase_ai_token_allowance` raises active standard 10,000-token periods to 100,000 without changing usage, purchased balances, custom allowances, or completed periods; it also updates the database default for future periods. Alembic revisions `0015_ai_token_usage` and `0016_ai_payments` create usage periods, wallets, an immutable token transaction ledger, usage events, package catalog, payment orders, replay-protected webhook events, and threshold alerts. Authenticated usage and ledger endpoints are available under `/api/v1/learners/{learner_id}/ai-usage` and `/ledger`; they only expose the signed-in user's learner account. The tutor and quiz-generation routes require authentication and reserve usage before calling Gemini.

Top-up packages are configured in `ai_token_top_up_packages`; package tokens, amount, and currency are always read from that catalog. The top-up checkout uses Razorpay hosted Payment Links and supports INR UPI and debit-card-only checkouts. Configure `PAYMENT_PROVIDER=razorpay`, `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, and the supported currencies/methods in the server environment. Register `POST /api/v1/webhooks/razorpay` for Razorpay `payment_link.paid`, `payment_link.expired`, `payment_link.cancelled`, and `refund.processed` events. A verified `payment_link.paid` webhook must match the quoted amount, currency, and selected payment instrument before the purchase is credited. Checkout creation and browser redirects never grant tokens. No card or UPI credentials are received or stored by Cloudpath.

Upgrade packages become available at 80% included usage. Threshold records are idempotently persisted at 80%, 90%, 95%, and 100%; notification delivery is not configured yet. If Razorpay credentials and webhook secret are absent, checkout returns `PAYMENTS_UNAVAILABLE`.

Course roadmap progression is enforced by `app/services/topic_access.py`: a
learner must pass each earlier topic quiz before beginning or submitting a
later topic. Progress updates cannot create mastery without a graded pass.
Completed topics remain reviewable, including after a failed retake; certificates
do not bypass unearned stops. Lesson and quiz resumes follow the same rule.

## Saved explorer appearance

Migration `0041_learner_appearance` adds account-owned explorer storage. The
authenticated `GET`/`PUT /api/v1/learners/{learner_id}/appearance` endpoints
restore/save appearance settings and bounded PNG artwork. Only the owning
learner can read or write them; responses use `Cache-Control: no-store`.
The original selfie is not stored by this endpoint. Saving does not call
Gemini or consume AI tokens. Run `alembic upgrade head` when updating.

## Spendable XP and reversible coins

Run `python -m alembic upgrade head` through `0045_one_time_starter_xp`. Revision `0043_spendable_xp` archives and resets legacy gold wallets, closes old funded reservations and disables legacy coin packages. Revision `0044_claimable_xp` preserves starter/login balances and adds earned-XP eligibility; historical earned funds, held coins or reservations require source reconciliation before upgrade. A new account gets 100 starter XP once; subsequent logins and refreshes grant nothing. Revision `0045_one_time_starter_xp` corrects duplicate login grants without deducting earned or reserved XP. First verified topic mastery grants 100 XP once. Starter XP is for quizzes and duels; only earned XP from learning and quiz rewards can be claimed. Spending uses login XP first, and released reservations do not create eligibility. Claims spend earned XP, and reverse exchanges restore its eligibility: bronze 10 XP, silver 100 XP, gold 1,000 XP, diamond 10,000 XP. All directions are server-validated, row-locked and UUID-idempotent. Exchanges do not increase earned XP or total wallet value. See [wallet API, reset audit, challenge compatibility and testing](docs/quiz-challenges.md#xp-reversible-coins-rankings-and-learning-rewards).
