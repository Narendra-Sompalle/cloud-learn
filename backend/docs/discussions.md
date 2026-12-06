# Learner Q&A Discussions

Discussions is a shared, authenticated question-and-answer area. Learners can ask a question, provide context/code, add up to ten tags and an optional published course, and receive answers from other learners. It is separate from topic quizzes, practice exams, challenges and coin accounting. Posting, answering and voting do not award or spend coins. There are no private messages, calls, profile pages, anonymous posts or attachments.

## Learner experience

**Discussions** in the learner sidebar opens search and a question list with Trending, Newest, Unanswered and Most helpful sorts. Search matches title/description literally and case-insensitively. Course, tag and My questions filters combine with search. Trending prioritizes posts from the last seven days, then helpful votes, answer count and newest creation time. Results use stable pagination (20 by default, up to 50).

**Ask a question** requires a 5–200 character title and a 10–10,000 character description. Markdown supports code blocks, lists, headings and HTTP(S) links through the existing safe React renderer; raw HTML is displayed as text. Tags are normalized to lowercase, deduplicated and limited to ten entries of 1–30 letters/numbers/+, ., # or hyphens. Existing tags are suggested while typing. Course association is optional and restricted to published catalog courses; it does not restrict visibility to enrolled learners. All signed-in learners can help answer. No quiz content or private attempt information is automatically copied into a post.

Question details show the complete question and paginated answers (Most helpful or Newest). Learners can post answers, edit their own questions/answers, remove their own posts, and cast or remove one helpful vote per post. Self-votes are rejected. A question author can also answer their own question. Authors are shown by display name and initial only; an email-like display name falls back to “Learner.” Author IDs, email, account information and private profile links are not returned. Public post UUIDs identify questions and answers for API operations.

`/discussions` and `/discussions/{question_id}` are reloadable frontend routes. Question content still requires authentication, including after following a saved link. Queries and drafts are not cached for offline use. Screens include loading, no results, no answers, offline, request errors/retry and successful writes. Answer drafts remain intact during background refreshes. The visible list/thread refreshes on focus and every 30 seconds; this is asynchronous Q&A, not live chat. Refreshing or leaving the page discards unsubmitted local drafts.

## Permissions, limits and moderation

Every route authenticates on the backend. Mutations respect the existing public-write feature flag and cookie-origin protection. The backend assigns authorship from the session and rejects additional request fields. Writes lock the learner and relevant parent question/answer; unique vote keys and idempotent PUT vote state prevent duplicate votes. Limits are ten new questions, fifty new answers, and ten reports per learner per rolling 24 hours. Deleted posts still count against posting limits.

Removal is soft deletion. Deleted questions disappear from search, tag suggestions and direct views; their answers cannot be viewed, voted on or modified through a removed parent. Removed answers do not count toward the question's answer total. Reports reuse private `SupportTicket` records with category `discussion_abuse`, one report per learner/post. Neither reports nor reporter details are exposed in community content.

**Admin → Discussion reports** lists open reports. An administrator can keep the content and resolve a report, or remove the reported question/answer and resolve it. Removing a question also hides its answer thread. Administrators may remove posts but cannot rewrite another author's words. Admin endpoints independently enforce administrator authorization. Moderation has no external-message integrations or automatic email notifications.

## Persistence and API

Apply Alembic revision **0038_learner_discussions**, after `0037_challenge_winner_rewards`, with `python -m alembic upgrade head`. It adds questions, answers, normalized tags, question votes and answer votes. Answers belong to a single question, vote composite primary keys are unique per learner/target, and author references become null if an account is removed. No existing quiz, attempt, reward or certificate records are changed.

All endpoints are under `/api/v1/discussions` and return no-store responses:

- `GET /`, `POST /`: list/filter questions and create a question.
- `GET /courses`, `GET /tags?search=...`: published course choices and visible tag suggestions.
- `GET|PATCH|DELETE /{question_id}`: read, edit own, or remove own/admin.
- `PUT /{question_id}/vote` with `{ "voted": true|false }`; `POST /{question_id}/report` with `{ "reason": "..." }`.
- `GET|POST /{question_id}/answers`: paginated answers or create an answer.
- `PATCH|DELETE /{question_id}/answers/{answer_id}`: edit own or remove own/admin.
- The same `/vote` and `/report` suffixes are available for answers.
- Admin-only `GET /moderation/reports` and `POST /moderation/reports/{ticket_id}/resolve` with `{ "remove_content": true|false }`.

Validation includes title/body/tag bounds, published course selection, author permissions, answer-to-question association, deletion visibility and bounded pagination. Scores and vote totals are calculated from persisted rows, not accepted from clients.

Tests: `backend/tests/test_discussions.py` and `frontend/tests/discussions.test.mjs`. Coverage includes authentication, cookie origin checks, author privacy, ownership, admin permissions, safe Markdown, filters/sorts/pagination, single-vote toggles, soft deletion, reports and posting limits. Browser validation covers question creation and reloadable links, replies/edit/delete, votes, filters, reports, admin removal and responsive layouts.

Learners can toggle helpful question votes directly from question cards in the list, without opening the thread. Vote state/counts update from the backend response; failed requests leave the displayed count unchanged. The same control is available in question details. Clicking a vote control on one's own question shows “This is your question. You can't vote for it.” and sends no vote request. Own-answer controls show the equivalent answer message. Offline and in-flight vote controls are disabled, and the backend independently rejects every self-vote with HTTP 422.
