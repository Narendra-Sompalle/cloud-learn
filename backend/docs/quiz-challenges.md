# Live quiz challenges

Active Users is an authenticated, one-to-one live practice challenge. Presence is refreshed throughout the authenticated application, including connected background tabs and other devices. Active Users requires a heartbeat within the last 60 seconds; Quiz Challenges marks learners offline after two minutes without a heartbeat. Learners with at least 5 spendable XP can appear in the roster and challenge another learner; no 50 XP stake is required. The roster shows only each learner’s name and active status. Question-by-question XP changes are applied independently. It has no public profiles, calls, friend lists, or feeds. Existing topic-quiz attempts, mock exams, course progress, and certification scoring are unchanged.

## Learner flow

1. Open **Challenges** and choose **Quiz Challenges** or **Active Users**. Both tabs recommend learners in shared in-progress or completed courses. Select a learner to choose from shared courses in a popup, or filter by course first to skip that popup. Recommendations refresh every 10 seconds; Active Users removes stale learners locally as well as on the server.
2. Choose a learner with at least 5 spendable XP and send a challenge. Active Users blocks duplicate pending matches between the same learner pair and course, in either direction. The invitation expires after 30 seconds if not accepted; acceptance at or after the deadline is rejected. Sending rechecks the opponent’s one-minute presence window. If the challenger falls below 5 spendable XP before acceptance, the invitation expires.
3. The recipient may receive several invitations and chooses one. They can accept only one match at a time. Other invitations remain pending and expire at their own deadlines. While a match is active, the learner is unavailable for further challenges.
4. Acceptance starts the five-question match immediately. Each question has a shared 10-second window. A submitted answer is shown to the opponent, while text still being entered remains private. If both answer, the next question starts immediately; otherwise it starts when the timer ends. Disconnecting or closing the page counts as no answer when the timer ends.
5. XP is applied separately for each learner and question: a correct answer earns 5 XP, a wrong answer loses 5 XP, and an unanswered question loses 5 XP only when the opponent also did not answer. XP never falls below zero. Learners who reach zero can finish the match but cannot challenge until they earn more XP.
6. At match completion, both learners see their scores, outcome, saved answers, correct answers, and explanations. Both receive a results-ready notification.

Duplicate display names have distinct, non-personal course labels. The course selector does not show an own-label message. Search results include a label only when names collide; there are no profile links or personal disambiguation details. No matches shows “No learners in this course match your search.”

Notifications are persisted in-app and shown in a bell across authenticated learner screens, with unread counts and direct links to challenges. A cookie-authenticated event stream delivers new invitations, results, and read-state changes while the workspace is open, checked approximately every two seconds. New unread arrivals show an in-app alert with a direct challenge/result action. The inbox has All/Unread filters, relative times, older-page loading, and Mark all as read. Opening a notification navigates immediately; a failed read-status update never prevents opening its challenge. Read receipts and server observation timestamps prevent stale fetches from reverting the badge. Tabs synchronize read changes without storing notification content locally. Existing unexpired pending invitations receive a notification during migration. There are no email, SMS, browser-push, chat, or external messaging integrations.

Selected draft questions persist server-side. Unsubmitted answer selections remain in memory; navigating away or reloading discards those selections, and the learner can restart the same private draft from history.

## Quiz invitations and recent history

Every new Quiz Challenges invitation expires 48 hours after sending, regardless of recipient presence. Online/offline changes do not extend its deadline. Duplicate invitations are allowed within the existing rate limits and available XP; each reserves its own 50 XP. Declining or expiring an invitation releases only its own reservation, once. Acceptance rechecks both accounts, shared published course access, blocking and XP, and then uses the existing gameplay window. Quiz recommendations include online and offline learners. Active Users recommendations include only learners seen within 60 seconds, and its invitations retain the 30-second window.

Challenge history appears below the learner catalog and initially shows the latest three entries in the chosen All/Sent/Received filter. **See more challenges** expands the existing paginated history, including older pending invitations. Notifications continue linking directly to those invitations.

Migration `0048_challenge_catalog` narrows duplicate constraints to live duels, adds per-challenger request-ID uniqueness, and indexes deadlines for the background sweep. Run `alembic upgrade head` before starting the updated API. Healthy notification streams reconnect without a browser timer delay and maintain authenticated application presence while background-tab JavaScript timers are throttled. No disconnect handler clears another tab or device’s presence.

The same catalog endpoint is available under `/api/v1/active-duels/recommendations`; `POST /api/v1/active-duels/presence` refreshes all eligible courses when no `course_id` is supplied. Selection tokens remain bound to the challenger, opponent, selected course and mode, and sending rechecks eligibility.

## Source, scoring, and deadlines

New challenges use only published `ExamQuestionSet`/`ExamQuestion`/`ExamQuestionOption` practice content for the selected course. Banks are associated through a published course-bank link, course credential/catalog-key or exam-code/name mapping within the same provider, or questions explicitly tagged to that course’s topics. An unmapped bank is restricted to those topic IDs; a shared provider alone never makes its questions eligible. Prefer the newest eligible set that can supply five questions. Course selection and learner search remain available when no eligible bank exists; sending explains that five published practice questions are required.

Eligibility helpers are shared with the existing practice-test routes; existing quiz/exam attempts and scoring flows are unchanged. Multiple choice, multiple selection, Yes/No statements, dropdowns, matching, supported hotspots, and answerable authored HTML use the existing practice renderer. Questions without usable answer keys or answer controls are excluded. Five questions are sampled once at invitation creation and saved server-side with complete question content, answer areas, choices, explanations, and answer keys. Neither participant receives keys or explanations before results unlock. Both receive the same option order.

Earlier topic-quiz challenges keep their original source snapshots and remain reviewable/finishable; their questions are never mixed into new practice challenges.

Earlier invitations sent before the challenger answered also let the challenger answer their saved questions while the invitation is pending. The recipient must still accept before seeing or answering questions. The original questions and deadline remain unchanged; submitted answers and scores stay private until the existing result-unlock conditions are met.

Creation, delivery after the challenger submits, and acceptance recheck both course enrollments, course publication, practice-bank membership in the selected course, and blocking. Acceptance also rechecks that the source bank and selected questions remain published and eligible. An unavailable invitation can still be declined. Accepted matches use their original snapshots, even if the live source is edited or deleted later. Deleting a source clears its optional reference and preserves saved results; a pending invitation with unavailable content cannot be accepted.

The server scores each response against the saved answer key. Correctness and XP settlement are independent of the match winner. A correct answer earns 5 XP, a submitted wrong answer loses up to 5 XP, and an unanswered question costs 5 XP only when both learners leave it unanswered. All XP deductions clamp at zero. No answer key or correctness result is returned during the match; only submitted opponent answers are visible. Question deadlines and expiration are checked on reads and actions. An application lifespan worker also sweeps due challenges every 10 seconds and releases reserved XP without either learner opening the app. It drains overdue batches after downtime and uses the same participant/challenge/wallet lock order as acceptance. Multiple workers can safely process the same due invitations.

## Privacy and abuse controls

- Every endpoint requires a signed-in learner account, including search, practice-bank availability, and history. A signed-in account with an owned learner profile may use challenges even if it also has an admin role, consistent with existing learner screens. Orphan learner records and accounts without an eligible course enrollment are not searchable.
- Name search requires an eligible selected course and returns only display name, a course label when needed for duplicate names, and an opaque selection token. It never returns learner IDs, emails, account details, or profile URLs. Self, unenrolled, orphan, blocked, and full-inbox recipients are excluded. Completed enrollments remain searchable within the selected course. Email-shaped names and email-shaped searches are not searchable. History and block-list responses likewise omit learner IDs.
- Selection tokens are random, stored only as SHA-256 hashes, bound to the searching learner and course, and expire after ten minutes. A token does not bypass eligibility: invitation creation independently rechecks both participants and the selected course/practice bank. The same in-progress/completed enrollment rule applies when delivering drafts and accepting invitations; completing a course does not invalidate an active challenge. Removing an enrollment or unpublishing content still prevents delivery. Direct recipient-ID creation is rejected.
- Participants are derived from authentication and persisted challenge state. Nonparticipants receive the same 404 as an unknown challenge. Sent/received history is always filtered to the authenticated learner.
- Search is limited to 60 attempts per learner per minute using a database-backed counter. Creation is limited to 10 invitations per rolling 24 hours, five outgoing drafts/pending invitations, and 20 pending incoming invitations per recipient.
- A unique partial database index prevents duplicate active challenges between the same canonical learner pair and course for active practice challenges, in either direction. The pair/course and pair/quiz uniqueness predicates apply only to Active Users; Quiz Challenges permits independent invitations between the same pair and course. Creating a challenge locks the learner pair in a fixed order. Accept, decline, expiration, and submit transitions lock the challenge row. Submission is scored against the stored key and rejects unknown questions/options, duplicate question entries, client scores, and repeated submissions.
- Blocking is available for challenge participants and affects both search directions and future invitations. Blocking declines private drafts and pending invitations between the pair; already accepted challenges remain finishable. Only the blocker's own blocked-request list is returned.
- Reports create learner-owned `SupportTicket` records with category `challenge_abuse`. The ticket includes the challenge ID and reason; support can resolve the participants from the challenge without exposing their learner IDs in ticket text. Duplicate reports from the same participant for the same challenge are rejected; reports are limited to ten per learner per rolling 24 hours. Reports are not exposed to the opponent.
- API responses and challenge drafts are not added to service-worker caches or offline lesson storage. Challenge actions require connectivity.

## Endpoints

All paths are under `/api/v1/quiz-challenges` and use the existing cookie-authenticated API client and write-origin checks.

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/recommendations?course_id=<optional>&name=<optional>` | Recommended shared-course learners, presence, per-course selection tokens and eligibility |
| GET | `/courses` | Own eligible courses and own non-personal course labels |
| GET | `/search?course_id=<course>&name=<name>` | Eligible learners matching a name within the selected course |
| GET | `/practice-bank?course_id=<course>` | Availability and eligible practice-question count; fixed length of five |
| GET | `/quizzes?course_id=<course>` | Legacy topic-quiz listing; unused by new challenge creation |
| GET | `?direction=all\|sent\|received&limit=50&offset=0` | Private paginated history |
| POST | `` | Send a 48-hour invitation `{course_id, recipient_token, question_count: 5, request_id?: UUID}`; retries with the same request ID return the original invitation |
| GET | `/{challenge_id}` | Participant detail; answer-free until unlock |
| POST | `/{challenge_id}/decision` | `{decision: "accept"\|"decline"}` |
| POST | `/{challenge_id}/submit` | `{answers: [{question_id, response}]}`; draft submission sends the invitation; sequential challenges require complete answers |
| GET | `/notifications?unread_only=false&limit=50&offset=0` | Own paginated inbox, global unread count, read watermark, and observation timestamp |
| GET | `/notifications/stream` | Private live notification/read-state events, heartbeats, and session expiry |
| POST | `/notifications/read-all` | Mark only the current learner’s existing unread items read |
| POST | `/notifications/{notification_id}/read` | Mark an owned notification read, idempotently |
| POST | `/{challenge_id}/questions/{question_id}/explain` | Stream an inline AI explanation (SSE meta/delta/done/error) of an unlocked owned result; server builds context and enforces token balance |
| GET | `/blocks` | Own blocked challenge requests |
| PUT / DELETE | `/{challenge_id}/block` | Block or unblock a prior challenge participant |
| POST | `/{challenge_id}/report` | Report with `{reason}` through support |

## Persistence and validation

Migration `0030_private_quiz_challenges` follows `0029_increase_ai_token_allowance` and adds `quiz_challenges`, `quiz_challenge_blocks`, and `quiz_challenge_search_limits`. Participant selections, immutable submission timestamps, and scores are stored in the challenge row so a single row lock can protect conflicting operations. Answer snapshots are server-private until result unlock.

Migration `0031_course_challenge_search` adds course references and names to challenges, private course labels on enrollments, and hashed expiring search selections. It backfills legacy challenge courses only when one eligible shared course is unambiguous. Historical results remain available; accepted legacy challenges remain finishable. Pending legacy invitations without a resolved course must be declined and recreated. Enrollment labels are generated by the ORM for new enrollments and uniquely constrained per course. Migration `0032_practice_quiz_challenges` adds the optional practice question-set reference and a partial unique active pair/course index. It preserves all existing invitation/result data. Migration `0033_sequential_challenges` adds the private draft state, challenger-first and sent-at fields, a partial unique index including drafts, and learner-owned challenge notifications. It preserves earlier invitation flows and backfills notifications for unexpired pending invitations. Its downgrade refuses to discard unfinished private drafts. Standard deployment uses `alembic upgrade head`.

Backend functional tests cover draft invisibility, sequential delivery, completeness, notification ownership/idempotency, private live delivery, pagination, bulk read, session revocation, stale-response protection, reconnect/fallback, deadline reset, AI result-lock checks, token charging/refunds, and cookie-authenticated dual-role learner access, practice-bank scoping, fixed five-question selection, structured/HTML scoring, legacy topic-challenge completion, permissions, course-scoped name search, duplicate-name labels, token ownership/course/expiry, enrollment changes between search and invitation or acceptance, search privacy and throttling, source eligibility, fixed snapshots, state changes, ties, omissions, duplicates, expiration, blocking, reporting, creation limits, and the database active-pair uniqueness index. Frontend tests cover suggestion debouncing, cancellation and stale-result rejection, accessible keyboard-oriented suggestions, notification entry, inline AI gating, the course-first entry point, disabled search before course selection, duplicate-name and empty results, minimal rendered data, course-scoped request payloads, full practice answer-area/HTML rendering, task labels for dropdowns, separate choice controls, inline prompts without duplication, progressive SSE delivery/error handling, offline state, rules, readable answer review, and authenticated submission payloads. PostgreSQL concurrency tests use a disposable schema and check competing creates, accept/decline, and submissions:

```sh
.venv/bin/python -m pytest tests/test_quiz_challenges.py tests/test_challenge_flow.py tests/test_challenge_notifications.py -q
# Set CLOUDPATH_TEST_DATABASE_URL to a PostgreSQL database where test schemas may be created.
.venv/bin/python -m pytest tests/test_quiz_challenge_concurrency.py -q
```

## Inline AI review

Each unlocked review question has **Ask AI to explain** inside its own card. The answer streams there as Markdown while the provider generates it. The existing credentialed SSE client handles incremental deltas and completion/error events. Requests are aborted when the review unmounts, and partial text remains visible when a stream fails. The backend disables proxy buffering and response caching for this endpoint. The server derives the complete question, answer areas, learner’s saved answer, correct answer, and published explanation from the owned immutable snapshot; it accepts no client question/answer payload and omits the opponent’s answers from the AI context.

Existing `AIUsagePeriod`, included allowance, purchased wallet, reservation, and settlement services enforce the requesting learner’s balance. Empty balances are rejected before contacting the provider. A request must also have enough tokens for its input context. Output is limited to the remaining reserved budget, provider usage is settled to the ledger as `challenge_explanation`, and failures or interrupted streams refund reservations. Provider enablement and public-write settings still apply. Explanations are kept in the current screen only and are not stored offline.

## Main implementation files

- Backend: `app/services/quiz_challenges.py`, `app/services/challenge_ai.py`, `app/services/challenge_notifications.py`, `app/services/challenge_practice.py`, `app/api/routes/quiz_challenges.py`, `app/models/quiz_challenges.py`.
- Frontend: `QuizChallenges.tsx`, `challengeQuestion.ts`, `ChallengeLearnerSearch.tsx`, `challengeSuggestions.ts`, `ChallengeNotifications.tsx`, `notificationFeed.ts`, `ChallengeAIExplanation.tsx`, `challengeApi.ts`, `App.tsx`, and `quiz-challenges.css`.
- Schema: `migrations/versions/0033_sequential_challenges.py`; regression coverage in `tests/test_challenge_flow.py`, existing challenge/concurrency tests, and `frontend/tests/quizChallenges.test.mjs`.

Challenge form styling is scoped to `.challenge-form-label`, preserving the shared practice renderer’s checkbox/radio/table layouts. Dropdown tasks display their own labels alongside responsive, full-width selects. Presentation removes a trailing imported Hot Area marker and separates inline notes while preserving saved question IDs, answers, and scoring.

Live notifications reconnect automatically with bounded backoff. A five-second HTTP fallback runs while disconnected; opening the bell and returning to the tab refresh immediately. Fetch/connection timeouts and stream heartbeat monitoring prevent a hung request from leaving the bell stale. Streams rotate about once per minute and recheck the authenticated session on every poll, closing on logout, expiry, or ownership loss. Each poll uses a short independent database session in the worker pool; no database connection is held while sleeping. Delivery remains in-app while signed in, with no external push service or new migration. Backend tests use independent authenticated clients; notification UI/feed tests are in `frontend/tests/notifications.test.mjs`.

Completed-course practice reuses existing enrollment statuses and requires no database migration. Creating or completing a challenge does not reset course completion or remove its certificate.

## XP wallet, rankings and learning rewards

Migration `0058_xp_only_wallet` removes bronze, silver, gold and diamond balances and the XP exchange API. Any remaining denomination holdings are returned to the learner as the same amount of claimable XP; lifetime earned XP and levels do not change. XP is the only learner currency. Legacy purchase records remain stored for audit, while new coin purchases and exchanges are disabled.

Each new account receives **100 starter XP once**, when its first successful email or social sign-in creates its session. Passing a published topic quiz grants **100 XP once per learner, course and topic**. Every eligible three-topic adventure checkpoint grants **20 XP once**. Starter XP can fund quizzes and duels; earned XP comes from learning and rewards. Spending does not reduce lifetime learning XP or levels.

`GET /api/v1/coins/wallet` continues to provide the XP wallet, challenge reservation, level and private rewards. The `/coins` path is retained for API compatibility; it no longer exposes coin denominations or exchange rates. The themed header opens the XP wallet. Learners can review XP history and voucher rewards. Levels and voucher entitlements are based on lifetime earned XP.

### Five-question duels

Live duels use **XP** for existing challenge accounting: 5 XP per question and no up-front stake. A correct answer earns 5 XP, a wrong answer loses up to 5 XP, and an unanswered question loses 5 XP only when both learners do not answer. Declined and unaccepted invitations do not change XP.

Result summaries distinguish net change, earned/lost XP and released reservations. Historical challenge records remain auditable; current challenge stakes use XP. Settlement remains row-locked and idempotent. Enrollment, blocking, request limits, five-question eligibility and funds are checked on the server.

### Leaderboard and rewards

The leaderboard ranks learners by XP. Overall ranks available XP, and reservations reduce available XP. Daily sums version 2 earned learning XP across courses within the browser timezone's local calendar day. Course-wise ranks lifetime earned XP for an enrolled published course. Login grants are excluded from daily/course earnings totals. Each view shows the learner's own position even outside the visible page, and equal values share a rank.

`GET /api/v1/coins/leaderboard` accepts optional `course_id`, `period=daily|overall` and IANA `timezone`. Daily boundaries are local midnight inclusive to the next midnight exclusive, including daylight-saving transitions. The `tzdata` dependency supports aliases such as `Asia/Calcutta`. Course permissions and short-lived opaque opponent tokens remain unchanged. Global rows expose ranking score and display name, never private reserves, transaction history, email, internal learner identifiers or vouchers. Demo learners remain clearly labeled and cannot receive real challenges or login rewards.

Earned-XP levels retain the existing Bronze-through-Champion thresholds. Every 10,000 earned learning XP unlocks one permanent surprise-gift entitlement. Administrators assign private vouchers through the existing reward endpoints; only the recipient's wallet exposes the code. Login bonuses and conversion do not unlock gifts. No external messages or purchases are sent by this workflow. AI token billing remains separate.

### Validation

Coverage includes authenticated login and refresh behavior, mastery reward deduplication after spending, all exchange directions, conservation, reservation protection, ownership/origin/write gates, replayed UUIDs, ranking neutrality, local-day reporting, quiz/challenge/chest compatibility and mobile wallet presentation. PostgreSQL tests use disposable schemas to verify concurrent claims cannot overdraw and concurrent login/retry requests cannot duplicate value. See `tests/test_currency_exchange.py`, `tests/test_currency_concurrency.py`, `tests/test_coin_concurrency.py` and the wallet frontend tests.
