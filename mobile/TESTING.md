# Mobile test runbook

## Continuous lesson, study bot and videos — 2026-11-26

Web reference: the `Lesson`/`LessonChat` components in `frontend/src/App.tsx` and `adventure/reading.css`. Mobile now renders one continuous native article instead of generated step pages. Published headings, code, tables and links stay together; fallback summary/example/terms are used when no article is published. The floating web robot opens a native chat sheet with matching topic prompts and existing backend context, conversation IDs, streaming, quotas, retry/partial/error states, and minimize/reopen behavior. Reading/bookmarks remain separate from server quiz mastery.

Embedded and URL-based videos render at their document position, including importer-appended `<video>` tags after `</html>`. Native base64 video bytes use a temporary cache file, created only after Play and removed on release. Playback uses Expo Video's controls/fullscreen. Opening the bot, backgrounding or leaving pauses playback. External hosted embeds expose Open video; arbitrary hosted websites are not rendered as native video files. Unsupported sources/formats and playback errors have visible fallback/retry states.

Use the following separate terminals (first from repository root; the other commands from `mobile/`):

```sh
backend/.venv/bin/python mobile/integration/backend.py --stub-ai --lesson-fixture
```

```sh
EXPO_PUBLIC_API_BASE_URL=http://127.0.0.1:8019 npx expo start --web --port 8091 --offline
```

```sh
node integration/browser.cjs http://localhost:8091 --lesson
```

The guarded runner records a tiny original WebM canvas clip locally and adds it only to the in-memory fixture through a test-only route. It proves actual decoding/playback (`currentTime`, intrinsic width and playing state), not just the presence of a video box. The AI provider is a deterministic local stub; ownership, usage and streaming routes are real. No normal database, provider credits or web/backend implementation are changed.

**181 tests / 33 suites**, TypeScript and Android/iOS JavaScript exports pass. **29 isolated browser checks pass** with no API or console errors: continuous HTML/code/table content, responsive reader/chat at 320/390/768px, bookmark persistence, scroll progress, video decoding, bot pause, streamed prompts/follow-ups and token accounting, minimize/reopen, Escape, quiz navigation and account isolation. Raw report: `/tmp/mobile-lesson-integration-report.json`. Previews: `/tmp/mobile-lesson-reader-390.png`, `/tmp/mobile-lesson-video-390.png`, `/tmp/mobile-lesson-bot-390.png`.

The added native module requires a new development build: run `npx expo run:android` or the existing EAS development build; for local iOS builds run `npx expo run:ios` on macOS. Browser preview needs an Expo restart after installing dependencies. Android/iOS statuses remain In Progress: test actual course MP4/WebM codecs, embedded-file preparation/cleanup, captions/audio/fullscreen, interruptions and pause behavior, keyboard/safe areas, screen readers, Reduce Motion, session persistence and a configured live AI provider on installed builds. These are not established by exports or the browser test clip.

## Full-page roadmap layout — 2026-11-26

The path's scroll content and roadmap grow to fill the available height above bottom navigation. Stops share the spare vertical space while cards retain their content height. The road remains scrollable when the lessons do not fit; the page uses 16px side/bottom spacing.

After this spacing-only update, TypeScript and the four roadmap tests pass. **26 focused isolated-backend browser checks** pass, adding full-height checks at 320/390/768px widths, a 390×1024 tall viewport, and last-lesson scrolling above navigation at 320×568. Existing lock, real quiz/unlock, review and Reduce Motion checks also pass. Preview: `/tmp/mobile-learning-road-full-page-390.png`. Native installed-device acceptance remains pending.

## Latest learning-path cleanup — 2026-11-26

At the user's request, the path now shows only the back/course header, one progress line and the animated lesson roadmap. The large course summary card, repeated titles, metadata chips, description, level badge, bonus stop, related credentials and course-milestone/certificate/final-exam panel are removed. The path no longer requests or claims adventure bonuses. This supersedes the earlier notes below about retaining these panels; backend services and other screens remain unchanged.

Verification after this cleanup: **171 tests in 31 suites**, TypeScript, and **21 focused real-backend browser checks** pass. The latter reran `node integration/browser.cjs http://localhost:8091 --learning-road` against a fresh isolated database, checking absent panels plus responsive layout, access, reading/quiz navigation, real unlock and Reduce Motion. Updated screenshot: `/tmp/mobile-learning-road-overview-390.png`; report: `/tmp/mobile-learning-road-integration-report.json`. Android/iOS installed-device acceptance remains pending; earlier native exports predate this final layout-only cleanup.

## Compact learning roadmap — 2026-11-26

Lesson stops use Start, Continue and Review. Locked cards show one prerequisite, derived from the existing required-topic order and server mastery. Only the next available stop pulses. A newly available stop has a brief halo/card entrance and a four-second announcement after refreshed server progress; it does not celebrate on initial load or replay after review. Reduce Motion keeps the announcement and actions static. The decorative trophy/tagline footer is removed; backend bonus rewards and course-certificate actions remain.

Lesson/quiz return actions dismiss to the existing path, preserving its prior progress snapshot while fresh progress loads. This makes the unlock transition visible without granting access or awarding XP in the client. A first load waits for progress before showing lesson actions.

Against a fresh disposable backend (`mobile/integration/backend.py`, no special flags), start the preview against port 8019 as below and run from `mobile/`:

```sh
node integration/browser.cjs http://localhost:8091 --learning-road
```

**20 real-backend browser checks pass**: compact cards at 320/390/768px, retained rewards, single current-stop pulse, Reduce Motion, home → path → lesson → path, reading without unlocking, a real quiz submission, confirmed unlock celebration, completed-lesson review and no repeated celebration. The report `/tmp/mobile-learning-road-integration-report.json` has no API failures. Screenshots: `/tmp/mobile-learning-road-stops-390.png` and `/tmp/mobile-learning-road-unlocked-390.png`.

**172 tests in 31 suites** and TypeScript pass. Android/iOS JavaScript exports check compilation; installed-device animation performance, back gestures, safe areas, large text and screen-reader acceptance remain pending. On each device, verify a successful quiz unlocks the next stop, an unsuccessful attempt keeps it locked, bonus collection remains server-owned, and animations stop under Reduce Motion/backgrounding.

## Header study streak — 2026-11-26

The fire/count beside notifications opens the weekly calendar. Home no longer repeats the fire, calendar or “What will you learn next?” row. Counts, dates and activity flags come from the existing learner dashboard with the device timezone offset. Study goal opens Profile → study settings. Missing data is unavailable rather than zero; a failed refresh labels the last saved snapshot.

Run these in separate terminals from repository root and `mobile/`, respectively:

```sh
backend/.venv/bin/python mobile/integration/backend.py --streak-fixture --community-fixture
```

```sh
EXPO_PUBLIC_API_BASE_URL=http://127.0.0.1:8019 npx expo start --web --port 8091 --offline
node integration/browser.cjs http://localhost:8091 --streak
```

The fixture adds two activity days for disposable learner A and none for B in an in-memory database. The browser runner refuses writes without the isolated marker. **21 browser checks pass**, covering header/popup fit at 320/390/768px, seven server dates and correct activity flags, dismissal, Study goal, notifications, practice/community headers, guests and account switching. Report: `/tmp/mobile-streak-integration-report.json`; previews: `/tmp/mobile-streak-popup-390.png` and `/tmp/mobile-streak-header-390.png`. The expected no-avatar fallback 404 remains in the report.

**169 tests in 31 suites**, TypeScript and Android/iOS JavaScript exports pass; the final row removal also passes the 11 relevant tests. Installed-device safe areas, large text, screen readers, OS back dismissal, Reduce Motion and foreground/date rollover remain manual acceptance gates. On each OS, compare the same account's activity with web, open/close the popup, follow Study goal, and sign out then into a different account. Native platforms remain In Progress.

## Verification completed in this workspace

- `npm test`: **passed**, 19 suites / 67 tests. Covers API URL/credentials, auth input normalization and server error handling, post-login session verification, network-error recovery, mismatched learner sessions, structured API errors, native Origin headers, provider-record joins, enrolled-course visibility, registration password confirmation, quiz payload shape, optional catalog data, catalog empty/search/provider/level/error-retry states, and profile partial-load behavior.
- `npm run typecheck`: **passed** (`tsc --noEmit`).
- `npx expo export --platform android --platform ios`: **passed**; Metro produced Android and iOS JavaScript bundles.

Unit/UI tests and bundle exports do not execute a native binary. Real HTTP/browser integration against the unchanged backend routes and an isolated in-memory database is documented below; this does not establish Android/iOS cookie persistence, sharing, payment, or every route. Do not mark a feature fully tested based on bundle export.

## Prepare a manual test session

1. Start the existing backend with a test database and seed published paths, topics, quizzes, practice exams, discussions, help articles, and a test learner. Use the backend's normal test/development configuration; do not use production learner/payment data.
2. Set `EXPO_PUBLIC_API_BASE_URL` in `mobile/.env` to the backend origin reachable from the test device. This checkout currently points at `http://127.0.0.1:8000`. For the Android emulator, run `adb reverse tcp:8000 tcp:8000` so device loopback reaches the host backend. For the iOS simulator, host loopback works when the backend runs on that same computer. For a physical device, use a reachable HTTPS development host; `127.0.0.1` refers to the phone itself. Confirm `/health/live` and `/api/v1/public/catalog` from that device/network.
3. Run `npm start`, launch Android and iOS separately, and record OS/device, app commit, backend version, test account role, and any failed steps. Verify the Android emulator and at least one real iOS/Android device before release.

## Suggested acceptance pass

### App launch and discovery

- Launch with working internet; confirm catalog content and path cards appear.
- Search for a matching and non-matching path; filter by provider and level; clear filters/search and verify results restore.
- Test no published paths, missing optional image/provider/description fields, slow response, offline launch, API 5xx, and retry/refresh.
- Open a path. Check topics and credential links, back navigation, no topics, long titles, and malformed/missing content from a controlled fixture.

### Account and session

- Sign up with valid data and terms accepted; verify same account can sign into web.
- Try blank fields, whitespace, malformed email, wrong password, duplicate email, and unaccepted terms; confirm useful errors and no duplicate request.
- Sign in, force-close/reopen, and verify session restore. Sign out and ensure protected screens/data are no longer accessible.
- After sign-in, verify `/api/v1/auth/me` resolves to the same user and learner ID returned by login. If it does not, the app should keep the learner signed out and show a session error; do not interpret it as a successful login.
- Turn off networking during session restore, then restore it and tap **Retry account**. The app should distinguish a network failure from an expired session and reload personal progress once reachable.
- Revoke/expire the session server-side while the app is open, then retry a protected action. Confirm the app returns to signed-out state without exposing protected data.
- Verify on Android and iOS separately. Native HTTP cookie persistence is an integration risk until this pass succeeds.

### Learning and assessments

- Select an active path, start an unlocked topic, save it, read content, follow an external documentation link, complete the quiz, and verify server-reported progress/XP on web.
- Check quiz unanswered submission, single/multiple answer selection, answer changes, network loss during submit, server rejection, duplicate tap, and navigating away/back.
- Try locked topics and verify server authorization/progression remains authoritative.
- For practice exams, test choices, multiple select, statements, dropdowns, matching/workflow, hotspots and authored HTML fields; question navigation, flags, unanswered confirmation, submit, saved history/review, and server error/retry behavior. Incomplete answer areas must block starting a subtest.

### Profile, sharing, and community

- Change the weekly target and password, add/remove an external certification, create/revoke a share link, export/share profile PDF, and verify shared state on web. Confirm external credentials are clearly treated as self-reported.
- Browse/search community discussions signed out. Signed in, create a question, open it, post an answer, and vote. Test empty/oversized text, duplicate taps, offline/5xx errors, and expired session.
- Search help, create a support ticket, post a reply, and verify validation and ownership behavior.

### Platform-specific checks

- On both platforms check small and large screens, keyboard open/close, safe areas/notches, scrolling, screen-reader labels, text scaling, dark/light system appearance if supported, and app background/resume.
- Check deep links, external links, Android back gesture, iOS navigation gestures, share sheet cancellation, and file/share permission denial.
- Check accessibility: focus order, button labels, contrast, touch target size, and error announcements.

## Release gate and known scope gaps

This app has a working native foundation and selected learner workflows, but it is **not complete feature parity** with the web application. The current implementation does not cover every web feature, including admin workflows, store-compliant subscriptions/payments, OAuth deep-link completion, push notifications, persistent native attempt drafts, full question/diagram device acceptance, live AI provider/device acceptance and AI top-ups, advanced avatar/travel customization, remaining wallet/exchange and leaderboard interactions, and offline lesson storage. Password reset/email verification are also absent from the current backend audit. Check `../mobile-app-docs/FEATURE_PARITY.md` before describing scope.

Before release, add automated tests for each implemented route's loading/empty/error/success/validation/session-expiry states, exercise real backend integration, run Android and iOS device tests, decide app-store billing behavior with the product owner, and produce signed preview builds. Full parity and all-edge-case coverage must remain unclaimed until each relevant row in the feature tracker has passing platform evidence.

## Cookie failure regression check

If login returns 200 and `/api/v1/auth/me` returns 401, restart the mobile Expo server so `metro.config.js` is loaded, reload the preview URL printed by Expo, and sign in again. In the browser network panel, API requests should use the preview's origin (for example `http://localhost:8086/api/v1/auth/login`), rather than a different `127.0.0.1:8000` origin. Login must set the HttpOnly `cloudpath_session` cookie with `/api/v1` path; the following `/auth/me` must send it and return the same account. Do not copy the cookie into localStorage or disable browser cookie protections.

Verified in this workspace: the preview proxy returns JSON for backend API requests. A stale Expo process previously returned HTML with status 200 for login; JSON/content-type checks now explain this configuration error. The normal preview was restarted on port 8081. A real authenticated browser round trip against the isolated integration backend passed; real Android/iOS sign-in remains pending. Public home and registration have been visually inspected at a 390px browser viewport. Native device screenshots and authenticated course-road/profile visual acceptance remain pending.

## Navigation and option placement

- Signed in, check the five bottom tabs: Learn, Practice, Community, Leaderboard and Profile. The header has one notification button and no duplicate signed-in menu/profile/wallet controls.
- Learn → My learning shows the next lesson and weekly activity. Courses has one catalog with all/in-progress/completed filters and enrollment badges; certification roadmaps branch from this view. Provider/level filters are hidden when there is no meaningful choice, while applied filters remain clearable.
- Practice switches between practice tests and challenges. Before the last question, Next is the main test action; on the last question it becomes Submit practice test. View questions above the question expands the question grid; flags and answers remain intact.
- Profile shows Overview, Achievements and Settings. Overview opens wallet, connections and support. Settings persists the weekly goal and changes password. Edit name is in the identity card. Sign out is in the profile footer and opens a confirmation with Stay signed in. Verify old `profile?tab=wallet` links still open `/wallet`.
- Signed out, the public menu retains Learn, Leaderboard, Discuss and Certifications.

## Signed-in workflow verification (2026-11-25)

- Automated coverage now includes account isolation and late responses, failed logout, stale auth restore, private API session expiry, request timeout, wallet server-only reveals, challenge create confirmation/idempotency keys/decision/structured submit, native question forms, practice history and result recovery, final exam eligibility rejection and server certificate issuance.
- Profile, wallet, challenges and practice screens were visually inspected at 390px with isolated fixture responses. Document width stayed at 390px. These were not real account integrations; no fixture was added to application data paths.
- The published AZ-900 bank returned 202 questions: 97 single choice, 10 multiple select, 52 statement sets, 35 dropdowns and 8 matching questions. All passed a read-only native answer-control structural check. No exam attempt or grade was created by this check.
- Reproduce that structural check after downloading question-bank pages: `npm run audit:bank -- page-0.json page-100.json page-200.json`. It checks data shapes, not native visuals, grading or all edge cases.

### Required Android and iOS account checks

1. Sign in as learner A; compare header XP/streak, profile, wallet, course progress and notifications with the web app.
2. Sign out and sign in as learner B. No A data may remain, including delayed responses, certificates, drafts, wallet entries and names. Repeat offline and during slow requests.
3. Edit name, change study target, accept/decline a follow request, reveal an eligible test voucher, and verify canonical values on web. Test rejection/offline/duplicate taps and expiry.
4. With two test learners, create/answer/accept/decline/expire a quiz challenge and live duel. Verify timing, background/resume, interrupted responses, duplicate attempts, block/report and server XP settlement on both accounts.
5. Complete a practice subtest of each published format, flag and change answers, submit once, reopen history, and compare score/review on web. Lose the connection after submit to verify completed-result recovery.
6. Try the final exam before eligibility (must fail), complete required topics, start and submit it, and verify the backend-issued certificate in Profile > Achievements and on web. Test a failed score and reattempt.
7. Revoke the session while the app is active and while backgrounded. The next protected 401 or foreground session check must clear personal screens. A network error must remain retryable and must not falsely claim logout/revocation.
8. Exercise actual Android/iOS image loading, question touch targets, diagrams, SVG, PDFs/sharing, keyboard, text scaling, back navigation, app termination and process restoration. Native persistence, appearance editing, native AI streaming/offline, subscriptions and remaining admin workflows are still release gates.

## Real backend browser integration

These tests run the existing FastAPI routes with disposable in-memory SQLite test data. They do not mock HTTP responses, use the normal account database, or prove production PostgreSQL/device behavior. The runner refuses test writes unless the test-only isolation marker is present.

Run in three separate terminals from repository root:

```sh
backend/.venv/bin/python mobile/integration/backend.py --stub-ai
```

```sh
cd mobile
EXPO_PUBLIC_API_BASE_URL=http://127.0.0.1:8019 npx expo start --web --port 8091 --offline
```

```sh
cd mobile
npm run test:browser-integration -- http://localhost:8091
```

The runner uses a fresh headless Chrome profile. Set `MOBILE_TEST_CHROME` to a Chrome/Chromium executable if the default local Playwright Chromium path is unavailable. Reports and screenshots are written to the system temporary directory. Test account credentials exist only in the disposable fixture. Stop both test servers after testing; normal mobile `.env` continues to target the existing backend.

Checks cover login plus `/auth/me`, HttpOnly cookie/reload, name/goal persistence, authenticated resource reads, active path, saved topics, server-graded practice including an actual 20-question UI attempt, wallet, logout, and switching learners with cross-account access denied. The updated reader/navigation checks additionally exercise lesson-to-quiz mastery and reopening a mastered lesson. Platform feature rows remain open until Android/iOS acceptance.

## Native learning experience

- Verify five bottom tabs at phone width and all additional sections in the header menu.
- Open a lesson: progress steps, intact code/examples, save action, previous/continue, and the final practice action. Long source content must remain available across pages.
- Complete the topic quiz one question at a time. Verify server score, explanations, refreshed learner data, and the continue action.
- Reopen a mastered lesson and confirm it stays mastered on web/backend. Reading must never reset mastery.

## Layout regression evidence

- 53 real HTTP/browser integration checks passed with the isolated backend fixture, including Learn → My learning/Courses, additional phone-menu destinations, 320/390/768px document widths, topic quiz mastery persistence, visible fixed practice actions, a 20/20 practice result, wallet rendering and cross-account isolation.
- Screenshots are generated in the system temporary directory as `mobile-real-backend-learn.png`, `mobile-real-backend-lesson.png`, `mobile-real-backend-practice.png` and `mobile-real-backend-wallet.png`.
- Verify new/active/completed learners separately. My learning should have one main next action; Courses retains discovery and enrolled/completed lists. A failed progress request must show a retryable notice rather than invented zero progress.
- Test large system text, screen-reader labels, RTL/localization, safe areas and thumb reach on real Android/iOS devices. Browser width checks do not establish those platform results.

## Wide-preview and animation regression pass

The latest isolated run passed 73 checks. It reviews Learn, path, community, leaderboard, certifications, profile and practice at 390px and 1440px. It additionally verifies circular path nodes, non-overlapping natural-height lesson cards, all three profile tabs within the canvas, active mascot motion and stopped motion under Reduce Motion. Screenshots use the `mobile-review-` prefix, with `mobile-review-wide-browser.png` showing the entire desktop browser viewport.

Manually compare hierarchy, spacing, touch areas, action placement, card density and scrolling in those captures. Test normal and large system fonts, safe areas, screen readers, native tab/back gestures and background/resume separately on Android/iOS. Browser screenshots contain disposable fixture accounts and courses, rather than live learner data.

## Current simplification pass

The latest runner passes 90 checks against unchanged API routes and an isolated database. It covers twelve pages at 390px/1440px, removal of repeated header options, reachable relocated tools, progress/completion filters, the old wallet link redirect, three profile tabs and a single primary test action. Unit/UI coverage is 19 suites / 67 tests; Android/iOS bundle exports pass.

This browser review supplements the same-account Android/iOS acceptance pass above. It does not replace native cookie, device, accessibility, billing or full feature-parity verification.

## AI tutor and answer-review acceptance

Automated checks: `npm run typecheck` and `npm test` pass (25 suites / 84 tests). Android and iOS JavaScript exports pass. These are not signed device builds.

The isolated runner uses `--stub-ai` for deterministic provider text while executing the existing authentication, topic access, token accounting and SSE routes. Omit that flag to test the disabled-provider state; the fixture always clears real provider credentials. No application API response is mocked and no real model calls are made.

1. Sign in, open an unlocked lesson and choose Open study bot or an inline Study help prompt. Confirm a streamed answer, remaining allowance from the backend, a follow-up, Stop response, and retained history/draft after minimizing.
2. Submit the topic quiz. AI explanation must be below the saved answer and explanation, after grading. Compare the saved result with the web account.
3. Submit a practice test. Use View questions and Previous/Next result. Open AI explanation and select the related lesson if no unique mapping exists.
4. With completed/expired quiz challenges, verify question review and its dedicated AI endpoint for both participants. Verify another learner is refused. This endpoint still needs an integration acceptance pass.
5. Test disabled AI, exhausted allowance, expired session, slow/interrupted streams, background/resume and navigation during generation. Published lessons/explanations must remain usable.
6. Repeat on installed Android and iOS builds with a configured backend/provider. Check keyboard visibility, streaming transport and cookie persistence. Browser/provider-fixture success does not establish those results.

Additional captures: `mobile-review-ai-tutor.png`, `mobile-review-profile-390.png`, `mobile-real-backend-practice.png` in the temporary directory.

Previous isolated browser pass: **97 checks passed**. Coverage includes login + `/auth/me`, profile name/goal writes, 12 pages at 390/1440px, motion preferences, lesson AI stream and usage debit (local provider stub), graded topic explanation, View questions preserving the selected answer, 20/20 practice grading, saved review navigation, result back navigation, cancelling/confirming sign-out, and cross-account isolation. Avatar 404s without an uploaded image use the initials fallback; the deliberate cross-account private-progress request returns 404. No native device result or live model-quality result is implied.

## Current learning, profile and reward acceptance — 2026-11-25

**84 tests in 25 suites, TypeScript, both native JavaScript exports and 107 isolated real-backend browser checks passed.**

1. On Learn, press Continue learning. The URL/screen must be the course roadmap. The first lesson should be visible without scrolling through a large introductory card. Select its unlocked topic, then use lesson back to return to that roadmap.
2. Check Profile → Overview for actual XP, streak, mastered lessons, certificate count, weekly target, recent activity and level. Missing data must display an unavailable state rather than invented zero values. Check Achievements and Settings; expand the certificate/password forms, edit the name/goal, and verify values on web.
3. Compare the level, next threshold and remaining XP with the same backend wallet. After a passing quiz crosses a reward boundary, verify the earned card appears. Scratch enough of its cover or use Reveal voucher; only a successful backend response may display a code. Reopen the wallet and verify that it persists. Try expired, unavailable, failed and repeated reveals.
4. Pass the required topic quizzes for a bonus checkpoint. Collect once on the roadmap. Check the backend wallet and retry the claim: no additional XP may be awarded. Check locked checkpoints as a new learner.
5. Verify the brief mascot/confetti celebration and smooth XP changes. Enable Reduce Motion: results/earned XP remain visible and decorative motion stops. Background and reopen the app during a celebration.
6. Repeat gesture, keyboard, screen-reader, back navigation, cookie/session and animation performance checks on installed Android and iOS apps before release. Bundle exports and mouse-driven browser gestures do not establish native acceptance.

The disposable fixture starts learner A just before a backend level boundary and stocks a clearly marked, non-redeemable test voucher. Completing a real published fixture quiz triggers the unchanged grading/level/reward routes. This is test setup only, never application data or a normal-account grant.

Captures: `mobile-review-learn-390.png`, `mobile-review-path-390.png`, `mobile-review-profile-390.png`, `mobile-review-profile-achievements-390.png`, `mobile-review-profile-settings-390.png`, `mobile-review-scratch-card.png` in the temporary directory.

## Challenges section refinement — 2026-11-26

The new flow is Course → Opponent → Versus preview → Start → Questions → Result/review. Non-live mode saves the first turn before sending an invitation. Live mode waits for acceptance/readiness and uses actual server deadlines. The dedicated two-account isolated backend/browser runner passes **35 checks**, including completion and settlement of both five-question modes. Native JavaScript exports pass. See [CHALLENGES.md](./CHALLENGES.md) for reproduction, backend contract gaps and installed-device acceptance.

On Android and iOS, verify empty/search/offline lists, XP rejection, expired player tokens, repeated Start, invitations in both directions, readiness, question expiry, double submission, background/resume, lost responses, back/leave confirmation, review, safe areas, keyboard and screen-reader labels. Pending live questions must stay hidden even if the backend includes them early. Live review must not reveal published correct answers or AI explanation controls.

## People-first matching and question timing — 2026-11-26

**100 tests in 26 suites, TypeScript, Android/iOS JavaScript exports and 41 isolated two-account browser/backend checks pass.**

- Opening either challenge mode shows people directly. Tap a person or Random opponent: a shared-course popup must appear, including a single-course case. Cancel must create nothing. Choose a secondary shared course and verify the actual question bank/header belongs to that course, using its own selection token.
- Verify 10 → 9 → … per question, a fresh ten seconds after early Next, automatic progression at expiry, locked earlier answers and automatic final submission. Unanswered timeouts must grade incorrect. Verify failed automatic submission, retry and a lost saved-result response.
- Open/leave/reopen a timed non-live turn within the same app session; elapsed time and selections must persist. Background for several questions; returning must catch up elapsed wall time. Switch learner and ensure cached answers are isolated. Browser reload/app termination are not durably supported by this in-memory cache.
- Live mode uses backend deadlines. Non-live timing is currently mobile-enforced; the backend still needs a per-question deadline/answer contract for authoritative cross-client enforcement. Keep this release gap explicit.
- The two-account browser fixture now includes two shared courses with different studying/completed statuses. The test deliberately selects the secondary course, checks its actual questions, lets questions time out, and completes both modes. Screenshots include `mobile-challenge-shared-course-popup.png` and `mobile-challenge-quiz-question.png`.

## Practice menu and challenge modes — 2026-11-26

Practice now opens a visual menu with native illustrated **Practice Tests** and **Challenges** cards. Tests remain at `/practice-tests`; challenges remain at `/challenges`. Each section returns to the Practice menu and retains the selected bottom tab. Challenges has one **Online / Offline** switch: Online is the existing live duel; Offline is the existing asynchronous mode and still needs internet. The duplicate tests/challenges tabs and secondary online-player filter were removed. Person/random → shared-course popup → versus → timed questions remains unchanged. Decorative motion respects Reduce Motion; vectors are bundled locally. Web and backend source are unchanged.

Verified: **105 tests in 26 suites**, TypeScript, Android/iOS JavaScript bundle exports and **53 isolated two-account backend/browser checks** pass. The browser pass checks both menu routes/back actions, mode switching, real exam catalog data, both five-question match completions, timeout grading, XP settlement and review restrictions. Menu captures were inspected at 320px, 390px and a bounded 1440px browser viewport; the preview warning overlay is absent. Expected avatar 404s use initials fallbacks.

Manual acceptance: open Practice, select each card and return; switch Online/Offline; choose a learner/random opponent and a shared course; finish both timed modes, then check history/invitations and results. Repeat on installed Android and iOS with touch, back gestures, large text, screen readers, Reduce Motion, keyboard and background/resume. Native feature rows remain **In Progress** until these device checks pass. Existing non-live server-enforcement and durable timer gaps remain open.

## Compact opponent selection — 2026-11-26

The Challenges picker now fills the screen with a blue Select Opponent header, Back/Search controls, slim Online/Offline tabs, a compact history shortcut, a virtualized player list and a fixed Random opponent footer. Search expands on demand. The brand header and bottom tabs are hidden here and return on leaving the focused screen. Player rows have a 64px minimum height, real avatars/initials, one-line names, shared-course status and backend-earned XP. No opponent levels or relationships are fabricated.

Verified: 106 tests in 26 suites, TypeScript, 60 isolated backend/browser checks and Android/iOS JavaScript exports pass. Optional `--roster-fixture` creates twelve disposable same-course learners in the in-memory test database; phone layout checks confirm at least six complete rows at 320x667 and eight at 390x844. Search, mode changes, shared-course selection, both five-question games, actual grading/XP and review restrictions pass. Android/iOS feature rows remain In Progress pending installed-device validation.

## Compact Practice Tests — 2026-11-26

Practice Tests now shares the focused blue assessment header with Challenges. The catalog uses compact exam rows, on-demand search and provider filters when needed. Selecting an exam opens Tests/History tabs and compact numbered test rows. Active tests have question progress, View questions, flags, leave/submit confirmations and fixed Previous/Next controls. Results have a compact score summary, fixed review navigation, published explanations and the existing AI entry. Legacy single-choice result arrays are normalized so the saved choice stays highlighted. Empty question banks have no start control; history loading/errors remain visible. Existing backend grouping, grading, account ownership and APIs are preserved. Web and backend source are unchanged.

Verified: **111 tests in 26 suites**, TypeScript, **26 isolated practice browser/backend checks**, and Android/iOS JavaScript exports pass. The browser checks actual catalog data at 320/390/1440px, search, Tests/History, cancelled leave preserving selections/flags, question-grid navigation, a real 20-question submission scoring 20/20, highlighted saved choices, explanations, result navigation, reopening History and restored bottom tabs on returning to Practice. The isolated report records no API failures. Android/iOS acceptance remains **In Progress** until installed-device touch, keyboard, back gesture, screen-reader, large-font and background/session checks pass.

Run the existing isolated backend and separate Expo preview as documented above, then from `mobile` run:

```sh
node integration/browser.cjs http://localhost:8091 --practice
```

The runner refuses normal backend data without the isolation marker. Report: `/tmp/mobile-practice-integration-report.json`. Captures: `/tmp/mobile-practice-{catalog-320,catalog-390,catalog-1440,tests,question,result,history}.png`. Synthetic exam names/questions are disposable test data, never production catalog substitutes.

## Three-section leaderboard and rounded Practice UI — 2026-11-26

Leaderboard now has **Today**, **Total**, and **Course wise** tabs in the focused mobile layout. The backend remains authoritative: Today is daily earned XP in the device timezone; Total uses the backend's existing **available-balance XP** metric and is labelled accordingly; Course wise uses all-time earned XP for the selected enrolled/completed course. Course choices come from the existing enrollment endpoint (`/api/v1/quiz-challenges/courses`), avoiding inaccessible catalog paths. Public Today remains available; guest Total/Course wise show sign-in. Stable profile keys de-duplicate pagination while equal names and dense/tied server ranks remain separate. Own rank stays visible in a compact fixed panel, including after a failed next page. Course loading/retry, empty enrollment, stale responses, missing scores and pagination retries have tests.

Leaderboard, Practice Tests and Challenges share rounded headers, rounded rows/cards and segmented tabs. New ranking data, test changes and foreground opponent-list loads use brief fade/slide transitions. Reduce Motion stops transitions; background live-presence refresh does not repeatedly animate the player list. Test/question navigation and Random opponent remain fixed at the bottom. No web application or backend implementation was changed.

Current verification: **121 tests in 27 suites**, TypeScript, **117 isolated browser/backend checks** (31 leaderboard, 26 practice, 60 challenges), and Android/iOS JavaScript bundle exports pass. Phone captures at 320/390px and bounded 1440px browser review show compact cards with usable controls. Browser motion observers verify both a visible ranking transition and still/visible refreshes with Reduce Motion. Practice submits and reviews a real 20/20 attempt. Both five-question challenge modes finish with actual backend grading/XP and keep their timing/review rules. The leaderboard fixture deliberately separates daily earnings, course earnings and available wallet balance, and provides more than 25 people for pagination.

To reproduce Leaderboard, start a **fresh isolated fixture** from repository root:

```sh
backend/.venv/bin/python mobile/integration/backend.py --challenge-fixture --leaderboard-fixture
```

Start the separate Expo preview with the test API as described above, then from `mobile`:

```sh
node integration/browser.cjs http://localhost:8091 --leaderboard
node integration/browser.cjs http://localhost:8091 --practice
node integration/browser.cjs http://localhost:8091 --challenges
```

Leaderboard should run before the assessment scripts alter the disposable ledger, or use a fresh fixture per script. All writes are guarded by the isolation marker. Normal databases/accounts are not used. The leaderboard report records one expected dashboard 401 during the deliberate logout transition; the challenge report records avatar 404s for fixture accounts without photos and uses initials. Practice records no API failures. Reports: `/tmp/mobile-{leaderboard,practice,challenge}-integration-report.json`. Captures: `/tmp/mobile-leaderboard-{today-320,today-390,today-1440,total,course-picker,course-data,guest}.png`, `/tmp/mobile-practice-{catalog-390,tests,question,result,history}.png`, `/tmp/mobile-challenge-compact-opponents-{320,390}.png`.

Installed Android/iOS touch, back gesture, safe-area, large-font/screen-reader, foreground/session and animation-performance acceptance remains pending. Device feature rows remain **In Progress**. Non-live challenge server timing enforcement/durable drafts remain the previously documented backend/storage gap. No full feature parity or release-readiness claim is implied by browser checks or bundle exports.

## Practice controls, early submission and flags — 2026-11-26

Answer options now use 22px checkbox/radio indicators, SVG checks, consistent option spacing and wrapping labels. The current question's Flag control is fixed beside View questions, with explicit checked state. Practice question navigation opens a bottom sheet with answered/current/flagged markers; selecting a question closes the sheet. Layout/content-size scroll resets place the new question at the top. Other assessment screens retain their existing inline navigation presentation by default.

Submit is available in the practice header on every question; the last footer action is Review and submit. Confirmation explains unanswered and flagged questions. The top Back/Android back handler now offers Submit and exit rather than discarding the attempt: a successful grade returns to History, and Keep practising cancels. Failed submission keeps answers/flags for retry. A lost submit response is recovered from the completed backend attempt before retrying; grading is not duplicated. Account/history synchronization runs after canonical grading without blocking result navigation.

Verification: **127 tests in 27 suites**, TypeScript, **42 isolated practice browser/backend checks**, and Android/iOS JavaScript exports pass. The browser completes the original 20/20 flow, verifies 22px multi-select controls and long-label wrapping, opens all fifty question numbers at 320/390px, jumps between flagged questions, checks scroll reset and flag isolation, submits early from question two for an actual 3/50 result, then submits/exits a second early attempt for an actual 1/50 History entry. No API failures are recorded. Unit tests also cover failed-submit preservation, lost-response recovery and result navigation while account refresh is pending.

Reproduce using a fresh isolated fixture:

```sh
backend/.venv/bin/python mobile/integration/backend.py --challenge-fixture --practice-ui-fixture
```

With the separate Expo preview pointed at port 8019 as documented above, run from `mobile`:

```sh
node integration/browser.cjs http://localhost:8091 --practice
```

The extra bank is synthetic fixture data only. Report: `/tmp/mobile-practice-integration-report.json`. Captures include `/tmp/mobile-practice-checkboxes.png`, `/tmp/mobile-practice-question-sheet-{320,390}.png`, `/tmp/mobile-practice-early-submit.png`, `/tmp/mobile-practice-submit-exit.png` and `/tmp/mobile-practice-early-history.png`. On installed Android/iOS, repeat touch/screen-reader selection, large text, sheet scrolling/closing, safe areas, Back behavior, network recovery and submission checks. Native platform rows remain In Progress; exports/browser evidence do not establish installed-device acceptance. Web and backend implementation are unchanged.

## Community feed, New post and replies — 2026-11-26

Start a fresh disposable backend with `backend/.venv/bin/python mobile/integration/backend.py --community-fixture` from the repository root. Use the separate Expo preview on port 8091 configured for that backend on port 8019, as shown above. Then run:

```sh
cd mobile
node integration/browser.cjs http://localhost:8091 --community
```

The runner refuses writes without the community fixture marker. It checks Popular/Latest with Unanswered removed, actual pointer taps on the card padding/title/tags/author/answer count, independent feed vote/unvote persistence, the rounded search focus without a black input outline, and plain tag labels. It also checks compact previews at 320/390/1440px, reduced motion, backend search/tag/sort/pagination, read-only guest browsing, question/answer ownership, Helpful votes, question/reply posting and canonical counts, removable normalized tags, draft preservation, and the fixed small-phone posting action. Reports use `/tmp/mobile-community-integration-report.json`; screenshots use `/tmp/mobile-community-*.png`, including `new-post`, `new-post-320`, `answer-composer`, `feed-390` and `discussion`. Restart the disposable backend before another run so the first test question has its original votes and answer count.

Unit/UI tests also cover invalid tags, failed post/reply retry with retained text, duplicate taps, pagination deduplication, and ignoring an older discussion response after navigation. On installed Android and iOS builds, still check the real keyboard, safe areas, screen-reader order, large text, Modal close/back gestures, Reduce Motion, offline/session expiry, and switching accounts. Drafts are screen-local, not durable after process termination. Community edit/delete/report acceptance remains open.

Latest community verification: **136 tests / 28 suites**, TypeScript, **34 isolated browser/backend checks** with no unexpected API failures, and Android/iOS bundle exports pass. Installed-device acceptance remains pending.


## Community interaction refinement — 2026-11-26

Community now keeps only Popular and Latest. Tag chips display plain names without a hashtag prefix. The whole feed card opens its post, including padding, title, tags, author/avatar and answer count; the separate Helpful button votes without navigating. Feed votes and removing votes refetch canonical backend state, guard duplicate requests and keep failures retryable. Self-voting remains disabled under the unchanged backend rule, with an explanation on owned questions/answers. Detail tags still provide exact feed filters. Search has a rounded blue focus shell and no black inner browser outline.

Verification: **139 tests in 28 suites**, TypeScript, **47 isolated browser/backend checks**, and Android/iOS JavaScript exports pass. Browser checks exercise actual pointer coordinates across five card areas, independent backend vote/unvote, focus appearance, plain chips, both remaining sort tabs, tags/search/pagination, question/reply persistence, ownership, guest gating and Reduce Motion at phone/wide widths. No unexpected API failures were recorded. Installed Android/iOS keyboard, touch, screen-reader and lifecycle acceptance remain pending. The existing web and backend implementation/database are unchanged.


## Community dates and compact spacing — 2026-11-26

Post dates now sit at the top-right beside the title. Community previews, questions and answers use Today, Yesterday, N days ago, N months ago and N years ago in the reader's local calendar. Month-end/leap-year anniversaries are clamped to the last valid day; full timestamps remain available to assistive technology. Dates refresh at local midnight and on foreground resume. Feed cards use a single title/date row, 24px passive tag chips, closer 20px author avatars and smaller vertical gaps, while retaining the vote touch target and full-card opening behavior.

Verification: TypeScript, calendar/month-end/leap-year/midnight/resume tests, **50 isolated browser/backend checks**, and Android/iOS JavaScript exports pass. Browser geometry confirms dates remain at the top-right without overlapping titles at 320/390/1440px. Native installed-device text scaling, accessibility, timezone and background lifecycle acceptance remain pending. Existing web and backend implementation/database are unchanged.


## Community author alignment — 2026-11-26

The preview's content column now stretches with the voting column, and its author row uses an automatic top margin with a small minimum gap. Names/avatars consistently sit at the bottom-right edge, including untagged one-line posts, without fixed card heights or overlapping longer content. The test fixture now includes an untagged short question.

TypeScript, the 12 community UI tests, **53 isolated browser/backend checks**, and Android/iOS bundle exports pass. Geometry checks verify the same 10px bottom/right author inset at 320/390/1440px on tagged and untagged posts. Installed-device acceptance remains pending; web/backend implementation is unchanged.


## Community message and tag footer — 2026-11-26

Tags now sit beside the message icon/answer count in a shared footer. The count aligns under the vote column and chips align under the title. Tags wrap in their own flexible area; the author remains at the bottom-right with no overlap. TypeScript, the 12 community UI tests, **56 isolated browser/backend checks**, and Android/iOS bundle exports pass. Geometry covers 320/390/1440px, tagged/untagged cards, footer alignment, dates and author insets. Installed-device acceptance remains pending; existing web/backend implementation is unchanged.


## Shared app motion — 2026-11-26

Start a fresh isolated backend with `--stub-ai --community-fixture --challenge-fixture` and the separate Expo preview on port 8091. Run practice-control checks separately with `--practice-ui-fixture`; its extra question bank must not be combined with the single-choice challenge runner. With a fresh learner (before running quiz completion checks), run:

```sh
cd mobile
node integration/browser.cjs http://localhost:8091 --motion
```

The runner verifies real mouse-down/card compression and immediate release navigation, settings draft stability, active and hidden-route mascots, current-lesson highlights, live Reduce Motion changes, static touch feedback when reduced, public robot dimensions, and settled community/leaderboard/certification layouts at 320/390/1440px. Unit checks additionally cover background/unmount loop cleanup, callback forwarding, one shared native preference subscription, late-preference-read races, and avoiding entrance replay during typing/streaming.

The runner writes `/tmp/mobile-motion-integration-report.json`, `mobile-motion-*.png`, and a frame manifest. To assemble the captured browser frames into a GIF using the existing backend environment, run from repository root:

```sh
backend/.venv/bin/python mobile/integration/render-motion-preview.py
```

The GIF is `/tmp/mobile-motion-preview.gif`. It records real UI frames, not a native performance benchmark. Validate installed Android/iOS back gestures, OS Reduce Motion, text scaling, screen readers, touch latency, low-power mode, frame rate and background/foreground behavior before release. No API mutation waits for an animation; ten-second challenge deadlines stay backend-owned.


Motion regression results so far: **161 tests in 30 suites**, TypeScript and Android/iOS bundle exports pass. Real-backend browser checks pass for the full learner workflow (109), motion (22), community (56) and practice (42). The full workflow includes the intentional cross-account progress denial; accounts without avatars exercise the existing initial-letter fallback after an avatar 404. These expected responses are retained in the raw reports. AI regression uses the local provider stub with real backend authorization/usage routes, not a live provider.


## Final app-motion verification — 2026-11-26

**161 tests in 30 suites**, TypeScript and final Android/iOS JavaScript exports pass. **285 isolated real-backend browser checks** pass: full learner workflow 109, motion 22, community 56, practice 42, and two-player challenges 56. These cover original navigation/data workflows, real touch compression/release, settings draft stability, route/background/Reduce Motion cleanup, 22px fixed answer controls with animated inner marks, modal/flag/history behavior, ten-second timeouts, both live players' five answers, and canonical grading/XP settlement.

The raw reports retain expected missing-avatar fallback 404s and the deliberate private-progress access denial; no other API failures were recorded. AI checks use a local provider stub through real authorization/usage routes. Browser frame captures were assembled into `/tmp/mobile-motion-preview.gif`. Existing web/backend implementation is unchanged. Android/iOS native frame rate, low-power behavior, screen readers and OS gesture acceptance remain pending and are not marked Tested by these exports.

## Course-card initialization and leaderboard navigation — 2026-11-27

Course cards initialize their existing stylesheet before exporting the component, and their deferred press callbacks capture the card/pressed styles during rendering. The style definitions are unchanged from the pre-theme backup. A clean main-preview load did not reproduce the reported error overlay; the connected preview was reloaded after the initialization change. The read-only browser regression below covers cold load, reload, an actual Metro Fast Refresh update and press/release navigation, while collecting uncaught runtime exceptions.

```sh
node integration/catalog-card.cjs http://localhost:8081 --refresh
```

The optional `--refresh` flag temporarily appends a comment to `PathCard.tsx` and restores it in `finally`; it makes no API writes. All 7 browser checks pass on the main preview, with no JavaScript exceptions or console errors. Report: `/tmp/mobile-catalog-card-8081.json`; working catalog screenshot: `/tmp/mobile-catalog-card-list-8081.png`.

Leaderboard now explicitly keeps primary navigation visible across Today, Total and Course wise. Its own-rank panel no longer applies an additional bottom safe-area inset; the shared navigation owns that inset. The focused course/catalog/leaderboard/navigation suites pass (25 tests), and TypeScript passes. All 31 isolated leaderboard browser checks pass, including layout at 320px, 390px and 1440px, pagination, course changes and public/signed-in behavior. Screenshot: `/tmp/mobile-leaderboard-today-390.png`; report: `/tmp/mobile-leaderboard-integration-report.json`. Installed-device safe-area and gesture acceptance remains pending.
