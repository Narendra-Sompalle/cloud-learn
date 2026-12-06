# Learner profile flows

Learner-scoped endpoints require the signed-in owner's `cloudpath_session` HttpOnly cookie. Browser requests must set `credentials: "include"`. Errors use the existing API envelope `{ "error": { "code": "request_error", "message": "..." } }`; validation errors include field details.

## Study goal and plan

`GET|PUT /api/v1/learners/{learner_id}/study-goal`

PUT body:

```json
{"weekly_minutes":300,"timezone":"Asia/Kolkata","reminders_enabled":false,"reminder_time":null,"reminder_channel":null}
```

GET returns these same fields. A learner without a saved row gets safe defaults: 300 minutes, UTC, reminders off. Timezone must be an IANA timezone. Reminder settings are saved only; no reminder delivery occurs.

`GET|PUT /api/v1/learners/{learner_id}/study-plan`

PUT body:

```json
{"path_id":"aws-foundations","target_date":"2027-02-01","weekly_minutes":300,"available_days":[0,2,4]}
```

The response includes `id`, the saved request fields, `items`, and timestamps. Each item is derived from the published path's actual topics and includes `topic_id`, `title`, scheduled `date`, catalog `estimated_minutes`, and learner progress `status`. The API rejects a target date too soon to schedule all linked topics on the selected weekdays.

## Resume

`GET|PUT /api/v1/learners/{learner_id}/resume`

PUT stores path/topic and activity position. For quizzes, provide `quiz_id`, optional `attempt_id`, `question_index` (zero-based; defaults to 0), and saved answers:

```json
{"path_id":"aws-foundations","topic_id":"networking","activity_type":"quiz","quiz_id":"00000000-0000-0000-0000-000000000001","question_index":1,"saved_answers":[{"question_id":"00000000-0000-0000-0000-000000000002","selected_option_id":"00000000-0000-0000-0000-000000000003"}]}
```

The response includes `path_id`, `topic_id`, `activity_type`, and for quizzes `quiz_id`, generated/persisted `attempt_id`, zero-based `question_index`, `saved_answers`, and state. A missing resume record returns `null`. On quiz submission, the answer rows persist in existing `quiz_attempts` and `quiz_attempt_answers`; the resume record is marked submitted.

The quiz submission endpoint remains `POST /api/v1/quizzes/{quiz_id}/attempts`; include the returned resume `attempt_id` to bind the saved resume session to the persisted submitted attempt. Delivery responses omit correctness and explanations. Submission answer reviews include `question_id`, `correct`, `explanation`, and per-choice `choice_feedback` (null where no authored feedback exists).

## Completion feedback and public certificate cards

`POST /api/v1/learners/{learner_id}/feedback` accepts only course or exam targets:

```json
{"target_type":"course","target_id":"aws-foundations","rating":5,"comment":"Helpful course"}
```

Course feedback requires an issued certificate for that path. Exam feedback uses the earned certificate ID as `target_id` and verifies its owner and passed attempt. A learner can update their own rating/comment by submitting again for the same target. The final-exam submit response already includes the persisted certificate summary when passed.

`POST /api/v1/learners/{learner_id}/progress-shares` accepts a certificate and explicit fields:

```json
{"certificate_id":"00000000-0000-0000-0000-000000000004","fields":{"certificate_number":true,"course_title":true,"provider_name":true,"learner_display_name":true,"score":true,"issued_at":true,"expires_at":true},"expires_at":null}
```

It returns `{ "id": "...", "url": "https://.../api/v1/public/progress-shares/{opaque_token}", "page_url": "https://.../api/v1/public/progress-shares/{opaque_token}/card", "expires_at": null }`. The token is high-entropy; only its hash is stored. Public GET at `url` returns only enabled fields from the certificate snapshot, never the learner ID. `page_url` renders an escaped, responsive HTML certificate card with social title/description metadata and the same field selection. Public responses do not disclose account details or unrelated courses. DELETE `/api/v1/learners/{learner_id}/progress-shares/{share_id}` revokes the share. Expired or revoked tokens, missing certificates, and revoked certificates return 404 for both public representations. HTML responses disable caching so revoked links are not served from the browser's ordinary response cache. Social platforms may retain their own previews.

Passing the last required topic quiz now issues a certificate automatically, without requiring a separate final exam. The backend verifies saved mastery and a passing quiz attempt for every required topic, then snapshots the aggregate score of the most recent passing attempt per required topic. Optional topics do not block completion. Issuance persists the PDF and marks enrollment `completed`. The quiz submission returns `certificate` when completion is reached. `POST /api/v1/learners/{learner_id}/paths/{path_id}/completion` provides an authenticated, idempotent recovery path for earlier completed coursework. Progress flags alone cannot issue a certificate.

Migration `0034_topic_completion_certs` makes final-exam references nullable for the new `completion_source=topic_quizzes`, while preserving existing `final_exam` records. A partial unique index prevents duplicate topic-completion certificates per learner/course, and issuance locks the enrollment. Existing final-exam routes still work. Replayed successful final-exam retakes return the existing certificate. Rereading and subsequent failed retakes retain course completion and earned certificates. Instagram sharing uses a generated certificate PNG or the device share menu; SoloLearn posting requires the learner to paste the copied link or upload the image.

## Certificate artwork and social previews

The private `GET /api/v1/learners/{learner_id}/certificates/{certificate_id}/image.png?include_name=true` endpoint and PDF `/download` endpoint require the owner's cookie. Both use one SVG layout with the certificate's persisted snapshots. PNG output is 1200 × 860; PDF uses the same landscape design. Downloads regenerate this template for existing records, preserving certificate identity, score, and dates. Native file sharing and client downloads use the PNG bytes from this endpoint rather than a separate canvas template.

`GET /api/v1/public/progress-shares/{opaque_token}/image.png` renders the same layout from only the approved snapshot fields. The public card includes `og:image`, dimensions, canonical page URL, and Twitter image metadata; no authenticated endpoint is used by social crawlers. Token expiration/revocation and certificate revocation apply to JSON, HTML, and PNG. No cache is allowed; third-party social caches remain outside Cloudpath's control.

Set `PUBLIC_CERTIFICATE_BASE_URL` to the externally reachable HTTPS API origin (optionally including a deployment path prefix). If empty, request origin is used. A localhost/private deployment supports local downloads and image-file sharing, but social crawlers cannot retrieve its links. LinkedIn's URL sharing flow cannot attach a local image file; local use therefore downloads the certificate PNG and opens LinkedIn in a separate browser tab with instructions to attach it manually. Actual posting remains a learner action. No OAuth integration is configured.

CairoSVG is a Python dependency for PDF/PNG conversion. Linux deployments need Cairo and DejaVu fonts (`libcairo2`, `fonts-dejavu-core` on Debian/Ubuntu); the Dockerfile installs them. No additional database migration is required.

## Help and support

- `GET /api/v1/help/articles?query=...&limit=20&offset=0` searches published blog articles only.
- `GET|POST /api/v1/learners/{learner_id}/support-tickets`
- `GET /api/v1/learners/{learner_id}/support-tickets/{ticket_id}`

Ticket POST example: `{"category":"course","subject":"Course access","message":"I cannot open a lesson."}`. Tickets and replies have persistent storage; ticket responses include actual non-internal replies and actual status. Internal replies are never returned to learners. This backend does not provide a staff ticketing UI/API; an existing support process can write replies/status to these tables.

## Migration

Run `alembic upgrade head` to apply `0018_learner_profile_flows`. It preserves existing rows, adds study goal/plan and resume tables, course/exam feedback, progress-share tokens, support tickets/replies, and nullable authored quiz question/choice explanations. No notification provider configuration is needed because reminders are preferences only.
