# Cloudpath learning MVP

A learning frontend for cloud certification paths, lessons, quizzes, learner progress, and certification journeys. During local development, Vite proxies API requests to `VITE_API_BASE_URL` (default: `http://localhost:8000`) to avoid browser CORS issues. The API docs are available at `{BASE_URL}/docs`.

## Run locally

```sh
npm install
npm run dev
```

Open the local URL printed by Vite. To create and preview a production build, run `npm run build` and then `npm run preview`.

## Adventure interface

The learner portal uses Tailwind CSS and Framer Motion with a light slate theme,
indigo gradients, frosted panels, spring interactions, and the SVG Nimbus mascot.
The supplied `cloudpath_modern_animated_ui_demo.tsx` was visual reference; its
sample learners, questions, and balances are not used as portal data.

The modular implementation lives in `src/adventure/`:

| Component | Responsibility |
| --- | --- |
| `PageIntro` | Shared header, typography, actions, and decorative artwork across page indexes |
| `AdventureProfile` | Learner overview, certificate shelf, milestones, wallet/AI, and study-tool tabs |
| `AdventureShell` | Course switching, responsive navigation, live counters, notifications |
| `AdventureDashboard` | Active track, weekly study goal, quests, track leaderboard |
| `AdventurePath` | SVG skill map, lesson access states, reward chests |
| `AdventureQuiz` | Focused quiz dialog, keyboard controls, results and explanations |
| `AdventureState` | Shared spendable XP, coin holdings, mastery XP, level and streak |
| `ui` | Spring buttons, glass panels, progress bars, mascot, dialogs, confetti |

All index screens use `PageIntro`; `pages.css` applies the shared cards, forms, tables, responsive rules, and accent theme to the remaining learner and admin screens. The profile keeps identity and connection controls above keyboard-accessible tabs. Wallet, AI, and study-tool panels mount when selected.

The existing lesson, practice exam, duel, community and profile workflows remain
connected to their authenticated APIs. The community question editor now opens
in a native modal dialog; voting animates confirmed vote counts. Native dialogs
contain keyboard focus, close with Escape when no write is in progress, and
restore focus. Reduced-motion preferences disable ambient movement and confetti.

Mastery progress records 100 XP per mastered topic. Spendable wallet XP is
server-owned: each new account gets 100 starter XP once and each first topic pass
grants 100 XP. Refreshing or retaking cannot restore already spent XP. Learning
levels use earned XP and are unaffected by coin exchanges. Numeric keys select options, arrow keys change the
selection, and Enter continues or
submits. Correctness and explanations unlock after the whole quiz is graded by
the server. Repeated final submissions are blocked while a request is pending.

The header currency indicator opens the XP & coins wallet directly, including balance details,
claims, reversible exchanges and transaction history. The notification bell and unread
badge follow the saved accent theme.

Each three-topic checkpoint offers 20 bonus XP through
`GET /api/v1/coins/adventure/{path_id}` and
`POST /api/v1/coins/adventure/{path_id}/{topic_id}/claim`. The backend requires
enrollment and passing graded attempts for all preceding topics. It uses the
existing wallet row lock and unique ledger key to issue each bonus only once.
Manually changing topic progress cannot unlock a chest. Restart the backend to
register these endpoints; apply the XP wallet migrations described below.

Duel history and accepted challenge status use the existing 15-second refresh;
results unlock after both learners finish. This UI does not add a synchronized
countdown or change challenge deadlines. New challenge stakes use XP.

Targeted checks:

```sh
node --test tests/adventure.test.mjs tests/discussions.test.mjs tests/quizChallenges.test.mjs tests/courseCompletion.test.mjs tests/sectionReward.test.mjs
# From backend/:
python -m pytest tests/test_adventure_rewards.py tests/test_section_coins.py tests/test_coins.py
```

Run `npm test` for the frontend regression suite, including notification startup and cleanup with browser-style timer receiver checks. For changes to React effects, also check the signed-in workspace in a browser: server-rendered component tests do not execute those effects. Check that the notification inbox remains usable when its live stream disconnects.

## API integration

The shared HTTP client in `src/api.ts` implements the documented API contract for catalog and learning content, learner progress, quizzes and AI quiz runs, credential directories, content management, assets, and health checks. The learner catalog uses one `GET /api/v1/catalog` request to load providers, published paths, topics, and path assets together. The Certification paths screen loads journey and provider data from the API. Content management and asset operations are exposed for an editorial UI; this app does not currently include those screens.

The Mock test screen loads exam names from `GET /api/v1/exams`. For AI-900, it fetches the selected exam's published bank from `GET /api/v1/exams/{exam_id}/question-bank?limit=100&offset=0`, follows `pagination.total`, `limit`, and `offset`, and uses each item's option ID for submitted answers. When the existing practice-attempt endpoint returns IDs that match the bank, the normal submission flow is used. If the bank loads but the backend cannot create a compatible attempt, the UI shows the published questions in review-only mode and disables submission instead of hiding the questions or inventing a result. Other exams and course final exams continue using the existing attempt and submission endpoints.

### Realistic practice question formats

The practice UI renders bank-provided single-choice and multiple-select questions using the backend's `label`, `choice_label`, `position`, and `id` fields. It includes numbered question navigation, previous/next controls, mark-for-review flags, and allows submission with unanswered questions after confirmation when a backend attempt exists.

Return each attempt question with `id`, `prompt`, `concept`, `difficulty`, `options` (`[{ "id", "text" }]`), and `question_type`: `single_choice`, `multiple_select`, `hotspot`, or `drag_drop`. Include `select_count` for multiple-select questions. Hotspots may use `statements` (`[{ "id", "text", "options" }]`) or an `image_url` with percentage-based `hotspots` (`[{ "id", "label", "x", "y", "width", "height" }]`). Matching questions use `matching_items` and `match_targets`. Shared scenario context uses `case_study` with `title` and `content`.

Submitted answers retain `question_id` and use `selected_option_id` for single choice, `selected_option_ids` for multiple select, or `response` for hotspot/matching answers. Hotspot statement responses map statement IDs to option IDs; image hotspot responses use `{ "hotspot": "hotspot-id" }`; matching responses map target IDs to item IDs. Accept partial answer sets for skipped questions. Keep correct answers and explanations out of the attempt response; return them only after submission.

## Account and learner data

- Sign up and sign in use `/api/v1/auth/signup` and `/api/v1/auth/login`. The backend's HttpOnly `cloudpath_session` cookie is sent with credentialed requests; credentials are never written to browser storage.
- On startup the frontend calls `/api/v1/auth/me`. Its `learner_id` scopes dashboard, progress, saved topics, activity, quiz attempts, practice tests, final exams, and certificates. A 401 returns the app to the signed-out screen.
- Learner progress and account data are stored by the backend. Theme and certification-roadmap display preferences are saved in browser storage; they are not used to authenticate a learner.
- Lesson text and topic quiz questions in the local catalog remain sample content.
- Documentation links are samples and should be verified against current certification objectives.
- **Certification paths** shows suggested, role-based certification sequences for Azure, AWS, and Google Cloud. Optional foundations are labeled; verify each provider’s official requirements before booking an exam.
- AI quiz generation is available through the API client, but is not yet exposed as a user flow.

## Learner profile and completion features

The Profile page contains weekly study goals, exam-date study plans, Help Center search, and support tickets. Resume learning appears on the matching learning path and uses the authenticated learner's saved position. After the learner passes the final exam and receives a certificate, the completion screen immediately asks for course or exam feedback and offers a shareable certificate link with native social sharing where supported. Requests use the credentialed API client and HttpOnly session cookie. Reminder values are saved preferences only; the backend does not send reminders. Feedback submits `target_type: "course"` with the path ID or `target_type: "exam"` with the earned certificate ID, and the backend must verify completion. Quiz answer explanations and choice feedback are shown only after quiz submission, using the backend answer review. For quiz resume, the response should include `path_id`, `topic_id`, `activity_type`, `quiz_id`, `attempt_id`, a zero-based `question_index`, and saved selected option IDs when available. The frontend does not synthesize study-time totals, recap content, or ticket replies.

Learners can save lessons from a lesson using **Save for offline**. Copies are stored in browser IndexedDB per signed-in learner and preserve safe published lesson formatting, text, summary, example, key terms, and images already embedded in the lesson. Interactive elements are stripped; quizzes, exam questions, AI output, account data, and linked media are excluded. A production service worker caches only the app shell and static bundles; API responses are not cached. On the next online sign-in, saved copies refresh from the published catalog. A failed refresh keeps the previous copy and marks it possibly out of date. Signing out retains published lesson copies on the device and clears authenticated account state. The sign-in screen offers **Read saved lessons** for the last learner whose library was used on this browser; when offline, that local library opens automatically. This view contains published lesson copies only. Another signed-in learner sees only their own saved copies. Learners can explicitly remove copies from the saved lesson list; clearing browser site storage also removes them. The saved lesson list opens locally while offline; authentication and any network-backed action still require a connection.

The learner navigation includes **Mistake review**. Incorrect topic-quiz answers and practice-exam answers are persisted separately with their original quiz or question-set and attempt identifiers. Repeated misses update one review item per learner, source, and question while preserving a history. Choice questions and supported structured practice questions can be retried against the answer key snapshot from the original source. A correct retry marks the item mastered; a later wrong source attempt returns it to needs review. Review items retain the last available question snapshot if published content is later removed.

## AI token usage integration

The frontend expects the backend to expose authenticated learner-scoped AI usage endpoints:

- `GET /api/v1/learners/{learner_id}/ai-usage` returns the current included allowance, token balances, usage percentage, current warning threshold, AI availability, and purchasable top-up packages.
- `GET /api/v1/learners/{learner_id}/ai-usage/ledger?limit=10&offset=0` returns recent per-request token usage for the profile catalog.
- `POST /api/v1/learners/{learner_id}/ai-usage/top-ups/checkout` with `{ "package_id": "...", "payment_method": "upi" | "debit_card" }` creates a payment checkout and returns `{ "checkout_url": "https://..." }`. The frontend offers this checkout when included usage reaches 80%. Purchased tokens must not be credited until the payment provider confirms payment.

The usage summary response must include `period_start`, `period_end`, `included_token_limit`, `included_tokens_used`, `included_tokens_remaining`, `purchased_tokens_remaining`, `total_tokens_remaining`, `included_usage_percent`, `ai_enabled`, `active_alert_threshold` (`80`, `90`, `95`, `100`, or `null`), `block_reason`, and `available_top_ups`. Each top-up package includes `package_id`, `name`, `tokens`, `amount_minor`, and ISO `currency`. Ledger items include `id`, `created_at`, `feature`, `model`, `input_tokens`, `output_tokens`, `total_tokens`, and `charged_to` (`included` or `purchased`). The backend should set `ai_enabled` to `false` for token exhaustion only when `total_tokens_remaining` is zero; if another service-side condition disables AI while tokens remain, return that condition in `block_reason`.

The top-of-page ticker refreshes every 30 seconds; the profile displays the usage catalog and recent ledger. AI lesson chat is disabled until the backend confirms `ai_enabled: true`. This is only a usability guard: the backend must independently authorize every AI request, calculate and record actual provider token usage, enforce the included and purchased balances atomically, and return a clear limit error when no balance remains.

For local development, Vite proxies `/api` and `/health` to the backend so browser requests are same-origin. A tutor request returning HTTP 500 is a backend AI-provider/configuration error, not a browser CORS or token-balance error; inspect the backend logs for the underlying provider exception.

## Local learner dashboard API

**Quiz Challenges** offers published courses the learner is currently taking or has completed, then suggests eligible learners from either enrollment status by name while typing. Completed courses are labeled **Completed** and remain available after certification. Duplicate names use non-personal course labels. The challenger opens five private practice questions and submits directly to send the invitation, without a confirmation popup. Both participants may submit with skipped or partly answered questions; each such question counts as incorrect. Answers lock after submission. The opponent accepts and answers the same five questions; both then receive result notifications. The workspace bell receives private live notifications, shows new-arrival alerts and an unread badge, and opens challenges immediately. Its inbox includes All/Unread filters, older history, and Mark all as read, with automatic reconnect, HTTP fallback, tab-focus refresh, and cross-tab read synchronization. Notifications are in-app only. Completed reviews offer inline **Ask AI to explain** with streamed Markdown, cancellation on leaving the review, and partial-response error handling, using the requesting learner’s existing token balance, reservation/settlement, and failure refunds. Earlier challenge results and existing quiz/exam workflows remain supported. See [backend documentation](../backend/docs/quiz-challenges.md) for endpoints, limits, privacy, and migrations.

**XP & coins** provides persisted, independent bronze/silver/gold/diamond holdings. Claiming a coin spends XP; returning it restores the same value. Login/starter XP funds quizzes and duels but cannot be converted. Only XP earned from concepts, quiz winnings and rewards unlocks claims. The wallet shows both sources, and claim/Max controls use unreserved earned XP only. Rates: 10 earned XP = 1 bronze, 10 bronze = 1 silver, 10 silver = 1 gold, 10 gold = 1 diamond. The wallet includes themed SVG icons, claim/return buttons, all-direction exchanges, rules, private gifts and history. Requests use UUID replay protection; the server owns all amounts and balances. Apply backend migrations through `0044_claimable_xp`, with `0043_spendable_xp` archiving/resetting legacy gold and `0044_claimable_xp` adding claim eligibility while preserving starter/login balances. See [currency and challenge accounting](../backend/docs/quiz-challenges.md). AI token purchases are unchanged.

Mock tests retain learner-owned attempt history through `GET /api/v1/learners/{learner_id}/practice-tests?exam_id=...` (paginated) and `GET /api/v1/learners/{learner_id}/practice-tests/{attempt_id}`. Each test row shows **Completed** once any attempt passes, its latest score, **View results**, and **Retake exam**. Retakes create independent attempts; the history list opens each attempt's original question, answer, and explanation snapshots. Results remain available across reloads and sign-ins. Tests use the backend pass percentage; new attempts freeze that threshold and the requested subtest offset in their existing answer snapshots. Earlier attempts infer the subtest from their question bank order and use the configured pass percentage. No new database migration is required.

Question review renders AI explanations inline using the same Markdown component as lesson chat. Exam review requests include all question parts, available choices, readable learner and correct answers, and published explanations, with a larger bounded generation budget. If the provider reaches its output limit, the inline view reports that the explanation is incomplete. AI output itself remains session-only.

Development startup unregisters Cloudpath's production service worker and removes only its app-shell caches, then reloads once if that worker controlled the page. This prevents old production shells from remaining active on the Vite origin. Saved lessons in IndexedDB are retained. Production continues to support offline lessons and checks for service-worker updates without the browser's HTTP script cache.

The exam's **Submit exam** action sits next to **Review Questions**. Manual submission opens a confirmation dialog with complete and incomplete question counts, **Continue exam**, and **Confirm submit**. Timer expiry still submits automatically; unanswered mock-test questions count as incorrect. Course final exams retain their requirement to answer every question. Duplicate submissions are blocked while a request is running.

The saved-lesson screen owns its reader stylesheet so it remains styled when opened directly or offline. Rich lesson frames fill the reader width and resize to the lesson content. Saved-list loading is distinct from the empty state, and IndexedDB writes must commit before saving reports success. Failed or aborted writes retain their error state.

During development, Vite proxies `/api`, `/health`, and `/media` to the local backend. Set `VITE_API_PROXY_TARGET` to override that destination. The root Dockerfile serves the frontend and API from one origin, so leave `VITE_API_BASE_URL` empty for that deployment. Use a separate API origin only if the proxy, cookies, and credentialed CORS are configured for it. See the [deployment guide](../DEPLOYMENT.md). The Overview dashboard calls `GET /api/v1/learners/{learner_id}/dashboard` with the browser's timezone offset, a four-day goal, and an activity limit of ten. Topic progress changes use `PUT /api/v1/learners/{learner_id}/progress/{path_id}/{topic_id}`.

The dashboard adapts the backend's `active_path_id`, `up_next`, and `revisit` records to the local sample lesson catalog. For lesson navigation, backend path and topic IDs (or topic slugs) must match local catalog IDs; backend topics that cannot be mapped remain visible as dashboard data but cannot open a local lesson. Weekly activity uses the API's Sunday-first `weekly_streak.days` order and counts, and recent `occurred_at` timestamps are formatted in the browser's local timezone. The client also exposes the activity summary and inclusive local-date activity range endpoints for future history views. API errors are read from the `{ error: { code, message, details } }` response envelope.

Passing the last required topic quiz automatically generates a course-completion certificate, saves its PDF, and marks the enrollment completed. There is no additional final exam required for course completion. The topic quiz result becomes a completion screen with the certificate, PDF download, Profile access, and social sharing; it does not wrap around to the first lesson. Earlier completed courses can recover their certificate through the backend-validated completion endpoint. The backend requires saved mastery and passing quiz results for every required topic; manually setting progress alone is insufficient. Optional topics do not block completion. Existing final-exam certificates and exam workflows remain supported. Completed courses stay visible in Learning and Profile with **Completed** and **Read course again**; rereading and later failed retakes do not reset an earned certificate.

The profile and completion previews, PDF download, and social PNG all use the backend's single certificate artwork renderer. Existing certificates download the updated branded PDF from their original immutable details; no reissue is needed. PDF downloads use an authenticated blob request and a download action, keeping the Cloudpath tab in place. PNG downloads and native file sharing fetch the selected certificate by learner/certificate ID, honoring the name visibility setting. Native sharing supplies the image file, not just a URL, and does not claim a post was published.

Platform buttons now open an in-app posting guide before opening an external site. The guide previews the selected certificate, displays its PNG filename, and provides download, image-copy, caption-copy, and platform upload steps. **Open LinkedIn** (or another platform) is a separate user action that opens a new tab; it does not attach the file. LinkedIn instructions use **Start a post → Photo → Upload from computer**, then the learner selects the downloaded PNG and finishes the post. Image copying uses the browser Clipboard API where permitted; editors that do not accept pasted images must use file upload. Copy failures retain a download fallback. No LinkedIn API or account connection is used. A created public HTTPS share link includes a crawler-readable PNG preview of the same certificate. Local/private links are not sent to a link-sharing composer. The guide explicitly explains that opening a website does not upload a local image. The device share menu can still send the PNG when file sharing is supported. The platform guides use manual attachment; SoloLearn options depend on its editor and account capabilities. There is no OAuth posting integration or automatic upload through a web sharing URL. Sharing links remain revocable, and hidden names are omitted from image pixels as well as public HTML. `PUBLIC_CERTIFICATE_BASE_URL` on the backend configures the externally reachable HTTPS API origin for public links and Open Graph images. Localhost cannot be accessed by LinkedIn's servers. Migration `0034_topic_completion_certs` remains the latest schema; this artwork fix adds no migration.

Each first passed topic quiz awards **100 spendable and earned XP once**, validated and deduplicated by the backend. The response uses `xp_awarded`. Failed or repeated passes do not award again; refresh cannot recreate converted XP. Historical verified mastery is imported once with original earning dates. Server connectivity recovery and labeled, non-challengeable demo learners remain supported.

New section rewards open a full-screen celebration with confetti, the completed topic and the exact server-awarded coin amount before continuing. Continue opens the next lesson, or the certificate after course completion; learners can also review a section quiz result. Failed quizzes and repeat passes with no new award skip the celebration. Animations respect reduced-motion preferences. Coin crediting remains atomic and deduplicated on the backend.

Quiz Challenge opponent selection keeps the name field editable after choosing someone. Typing a different name immediately clears the old selection; the clear button starts a new search. Same-course matches appear beneath the field in compact initial/name rows with query highlighting and keyboard support. Selecting another person replaces the challenge recipient. Draft and active challenges display concise coin/deadline metadata instead of the explanatory rule panels.

The Leaderboard has three tabs: **Overall value** (available XP plus the XP value of held coins), **Daily earnings** (earned learning XP today in the browser timezone) and **Course-wise earnings** (lifetime earned XP for the selected course). Conversion preserves Overall value and does not affect earned rankings. Login bonuses are excluded from earned rankings, learning levels and gift milestones. Local dates support aliases such as Asia/Calcutta through backend tzdata. Tabs retain keyboard navigation, refresh, pagination, course permissions and challenge actions.

New challenge reservations and rewards use XP: 50 reserved per participant and 10 per question under the existing settlement rules. Results separate net XP change, earned/lost XP and released reservations. Archived gold results are labeled legacy coins and cannot mint replacement XP.

**Discussions** adds authenticated community Q&A with search, Trending/Newest/Unanswered/Most helpful sorts, course/tag/My questions filters, and reloadable `/discussions/{id}` question links. Learners can post title/description/tags, answer, vote once per post, and edit/delete their own content. Safe Markdown reuses the existing renderer. Reports go to **Admin → Discussion reports** for keep/remove-and-resolve moderation. No coins are awarded, quiz banks are not copied into posts, and forum content is not cached offline. Apply backend migration `0038_learner_discussions`. See [Discussions documentation](../backend/docs/discussions.md); frontend tests: `node --test tests/discussions.test.mjs`.

**Learner profiles and follow requests**: real learner names in all leaderboard
views open an authenticated `/learners/{profile_key}` preview. Your own name opens
My profile directly. Follow sends an approval
request through the existing live notification bell. Recipients can inspect the
requester, accept or decline. Profiles opened from the leaderboard show the
visited learner's wallet value in XP, earned-XP level, clickable
follower/following counts and accepted names before acceptance. The header
balance continues to belong to the signed-in viewer. Senders can cancel or
unfollow; no follow-back is required, and unfollow does not hide the coin summary.
Blocked profiles remain restricted. My profile shows
clickable Followers and Following tabs with accepted learners' names, profile
links, an Unfollow action, and pending requests. Other learners' accepted lists
are also browseable; list actions apply only to the viewer's own follows. No personal
messages or private account details are exposed. Apply migration
`0039_learner_follows`. See [follow documentation](../backend/docs/learner-follows.md);
frontend tests: `node --test tests/learnerProfiles.test.mjs`.

Crossed follow requests are approved together when either is accepted, and
following back an accepted follower needs no second approval. Live follow
notifications refresh profile controls and counts even for notifications read
elsewhere. Accepted requests display Following/Unfollow instead of Request
sent/Cancel request; automatically accepted follow-backs also use a following
confirmation message. The backend operator command in the follow documentation
normalizes existing pending/accepted pairs under this rule.

**Profile layout and name editing**: My profile combines identity, an Edit name
form, earned-XP level and Appearance controls in one header. Wallet value,
Followers and Following use aligned cards; connections and follow requests sit
in a responsive grid. Name saves update the sidebar immediately and persist
through the authenticated profile API. Learning and achievement cards are grouped
below; **Coins and rewards** expands XP claim/exchange/gift controls. The course
catalog uses aligned responsive cards and a grouped search/provider/level filter
bar. Name-edit validation, ownership and persistence tests are in
`backend/tests/test_profile_name.py`; no new migration is required.


## Cartoon course hub

The supplied `cloudpath_interactive_2_5d_cartoon_gamified_learning_platform (10).html`
is now integrated into the React portal. Home shows the published API catalog in
a responsive two-column grid; entering a course opens its scenic winding road.
Topic access, mastery, reward chests, quiz grading, duels and certificates continue
to use the existing authenticated backend. Uploaded lesson documents keep their
original title, artwork and body; the compact page controls remain outside them.

- `HomeCourses` renders the live course catalog and persisted mastery.
- `cartoonEngine.js` contains the supplied canvas artwork/photo-to-vector engine;
  its TypeScript boundary is declared in `cartoonEngine.d.ts`.
- `CartoonState`, `CartoonStudio` and `CartoonPreview` provide selfie uploads,
  editable traits, vector/AI artwork switching and the live explorer preview.
- `RoadControls` and `RoadCharacter` provide runner/bike modes, four scenic
  presets, custom background upload and a road tour. Animation uses
  `requestAnimationFrame`; only the visible viewport is allocated to the road
  canvas. Reduced-motion preferences render a static character.
- **Use this explorer** saves the selected artwork, processed portrait, traits,
  and travel style to the learner's account. These restore after reload and
  logout/login, including on another browser. The studio retries a failed load
  when reopened and allows an explicit photo replacement if loading still fails.
  Failed saves retain the replacement in the open studio for retry. Original reference
  photographs and custom road backgrounds remain in component memory.

Account appearance uses authenticated `GET`/`PUT` requests to
`/api/v1/learners/{learner_id}/appearance` with private, uncached responses.
Apply backend migration `0041_learner_appearance` before running this frontend.

Gemini generation calls `POST /api/v1/ai/cartoon-sprite`. Configure the backend's
existing `GOOGLE_API_KEY` and, if needed, `GEMINI_AVATAR_MODEL_ID` (default
`gemini-2.5-flash-image`). The endpoint requires authentication, validates image
inputs and appearance fields, and uses the existing learner AI token balance.
Gemini returning HTTP 200 does not guarantee an image: responses with
`IMAGE_OTHER`, `NO_IMAGE` or a prompt block return an actionable error and release
the reservation. Safe backend logs record the finish/block reason and provider
request ID without photo data, prompts or credentials. Declined photo requests
are never silently retried without the photo or through another model.

**Generate AI sprite** uses the freshly uploaded photo, or the saved portrait
after login. **Generate from appearance** explicitly sends only the editable
appearance settings and does not send a photo; this remains available when a
photo-based generation fails. A photo upload prepares the local explorer; it
does not itself guarantee that Gemini will accept the reference image.

Failed generation releases its token reservation. The frontend never receives
an API key; photo-to-vector conversion and manual customization work without a
Gemini key. A reference photo is sent to Gemini only when the learner selects
**Generate AI sprite**. Model request format follows the
[Google image-generation documentation](https://ai.google.dev/gemini-api/docs/image-generation).

The shared portal template lives in `adventure/template.css`, imported after
the course hub integration. It carries the HTML reference's white cards,
indigo navigation, readable slate text, compact page headers, and amber profile
cover across learner pages, dialogs, sign in, and administration. Appearance
settings retain saved accent choices. Authored lesson documents remain isolated
inside their existing preview frames.

The course road uses a fixed visual asphalt width, lightweight tiled texture,
roadside scenery and responsive stop labels. `topicAccess.ts` shares the
topic-by-topic unlock rule between the map and lesson/quiz entry. Passing a
quiz unlocks the next stop; failed retakes retain previously earned mastery.
An existing certificate does not bypass an unearned topic's prerequisites.
The backend validates the same order for progress, quiz submissions and resumes;
reward chests also retain their server-validated quiz requirements.

The journey uses the course page's normal scroll. The road surface has no
internal scroll container or height cap. The explorer renders only the visible
part of the road, redraws on page scroll when reduced motion is enabled, and
uses page scrolling for tours and finding the next lesson.
