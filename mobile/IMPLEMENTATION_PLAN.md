# Mobile implementation and acceptance

Mobile product decision: certification journey roadmaps and the credential directory are out of scope. Their standalone screen, navigation entries and Learn → Courses shortcut were removed. Profile's earned certificate and self-reported vendor certification records remain separate account features.

Latest reader scope (2026-11-26): audited the web `Lesson`/`LessonChat` and replaced mobile's generated step pages with a continuous published article and matching study help. Added a native chat sheet/floating SVG bot over the shared authenticated AI conversation lifecycle. Native Expo Video renders published inline/base64 videos, preserves importer-appended media outside HTML wrappers, and pauses with chat/navigation/background. Hosted embeds retain external open actions. 181 tests, TypeScript, Android/iOS exports and 29 isolated browser checks pass; native playback and live-provider acceptance remain pending. Existing native development clients require a rebuild for Expo Video.

Latest path scope (2026-11-26): by user request, the path now contains only a compact course header/back button, progress and lesson roadmap. Removed the large summary, duplicate headings, metadata/description/level badge, bonus stops, related credentials and milestone/certificate/final-exam panel. Adventure loading/claim calls no longer run on the path; backend implementation is unchanged. This supersedes earlier notes about retaining these path panels.

Roadmap refinement (2026-11-26): compact locked stops, specific prerequisite text, Start/Continue/Review, one current-stop pulse and a server-confirmed unlock halo/card entrance. Removed the decorative finish layout. Lesson/quiz dismissal returns to the existing path so refreshed progress can animate access changes. 172 tests and 20 focused real-backend browser checks pass; native acceptance remains open (see TESTING.md).

Study-streak placement update (2026-11-26): one shared fire/count control beside the header bell opens the backend weekly calendar, Study goal and refresh. Duplicate learning-home fire/calendar and “What will you learn next?” row removed; course discovery remains in Courses. See TESTING.md for the 21-check isolated browser run, 169-test suite and Android/iOS export evidence. Installed-device acceptance remains open.

The separate Expo app in `mobile/` uses the existing FastAPI backend and account database. The existing browser frontend and backend implementation remain independent. The audited web source is `frontend/src`; its branding, workflows and API contracts remain the feature reference.

## Current navigation ownership

| Area | One primary home | Content and actions |
| --- | --- | --- |
| Learning | Learn → My learning | Next-lesson preview; Continue learning opens the roadmap; topic selection opens the lesson. Level progress, rewards and weekly activity remain visible. No repeated practice/community/account menu. |
| Course discovery | Learn → Courses | One catalog with enrollment/completion badges and status filters. Provider/level filters appear when they offer a choice. |
| Tests and competition | Practice → Practice tests / Challenges | Exam setup/history and quiz/live challenge flows. One main action per active test question; question navigation is revealed on demand. |
| Community | Community tab | Fully tappable question cards with independent Helpful buttons, Popular/Latest, rounded search, plain tag chips, floating New post, focused discussion and reply composer. Question/answer/helpful state comes from the existing API. |
| Rankings | Leaderboard tab | Server ranking, period and course scope. |
| Account | Profile → Overview / Achievements / Settings | Overview owns wallet, connections and support; Achievements owns certificates; Settings owns goals and password. A compact identity card owns Edit name. The overview shows learning statistics, goals, activity and level progress. Sign-out is in the profile footer and requires confirmation. |
| Notifications | Header bell | A single notification entry on primary screens; no repeated signed-in menu. |

Signed-out visitors retain the public navigation menu and account entry. Existing `profile?tab=wallet` links redirect to `/wallet`; `tab=study` opens Settings. Contextual back, review and course-path links remain where they serve the current workflow.

## Design rules

- Keep one prominent next action per learning step. Secondary tools belong in their section rather than a second copy of the global menu.
- Preserve real features while removing repeated controls. The course progress selector in `domain/course-progress.ts` drives both discovery badges and the learning home.
- Use the shared palette: blue actions, green completion, neutral surfaces/text. Decorative section titles are compact, and non-actionable backend implementation notes stay out of the learner UI.
- Use short entrance transitions and gentle mascot motion. Respect Reduce Motion and stop long-running movement in the background.
- Keep the browser preview within a mobile canvas; let lesson cards grow with their text and measure road geometry from actual layout.
- Keep backend grading, permissions, sessions, rewards and certificate issuance authoritative. Clear private state between accounts, refetch successful writes, and keep failed actions retryable.

## Verification and review

Current evidence: 25 suites / 84 tests, TypeScript and Android/iOS JavaScript exports pass. The isolated real-backend browser runner passed 107 checks covering canonical navigation, legacy wallet routing, progress/completion filters, all three profile tabs, one primary practice action, login/account isolation, lesson mastery, 20/20 practice grading, motion preferences and layout bounds.

Eleven pages are checked at 390px and 1440px: learning, path, community, leaderboard, profile, practice, challenges, wallet, connections, help and notifications. Review screenshots use `mobile-review-{page}-{width}.png` in the system temporary directory. They contain disposable fixture data; no normal database is used by that runner.

## Remaining delivery gates

Follow `TESTING.md` for Android/iOS device acceptance, native session persistence, screen readers/large fonts, keyboard/back/safe-area behavior and same-account web synchronization. Bundle export and browser review do not establish those results.

Full web parity still requires the outstanding rows in `../mobile-app-docs/FEATURE_PARITY.md`, including remaining community actions, appearance/travel customization, AI provider/device acceptance, token top-ups and offline tools, OAuth/deep links, push, native billing/subscriptions, admin workflows and persistent native attempt drafts. Each feature needs its own backend and platform acceptance before it is marked Tested.

## Tutor and assessment interaction update

- Lessons use the existing authenticated `/ai/tutor` stream, with native streaming fetch, published course/topic context, backend quota checks, stop/cancellation and partial-response handling. The app never contains provider secrets.
- Graded topic quizzes and practice review offer AI explanations. Practice review matches a unique related lesson or asks the learner to select one. Completed/expired quiz challenges use the existing question explanation endpoint. No live-assessment answers are requested from AI.
- View questions appears above each assessment. Practice and challenge reviews show one saved question at a time. Previous/Next retain responses and flags; back actions have explicit destinations.
- Keyboard avoidance is included for the lesson tutor. Tutor requests stop on blur, background and unmount. Motion respects the system preference.
- Test-only `integration/backend.py --stub-ai` substitutes only the provider SDK. Existing backend authentication, lesson access, usage debit, streamed routes and persistence execute normally with disposable SQLite data. Live model quality, challenge explanation endpoint integration, and native streaming acceptance remain open.

## Learning, profile and reward refinement

- The roadmap has a compact course summary with its first lesson visible much sooner. The introductory mascot panel and duplicate Continue button are removed from this screen. Home Continue learning opens this roadmap; selecting an unlocked stop opens the lesson; lesson back returns to its roadmap.
- Profile has a compact identity card, a two-column learning snapshot, weekly goal, recent activity, and separate Achievements/Settings. Certification and password forms expand only when requested. The same backend handlers remain in use.
- Levels and remaining XP use the existing wallet response. Actual earned level rewards appear after a graded quiz and in the wallet. Native SVG scratch controls and a tap alternative call the existing reveal endpoint; initial wallet data cannot expose an unrevealed voucher. Expired rewards cannot be revealed.
- Roadmap bonus stops come from `/coins/adventure/{path}`; eligibility, XP awards and repeat-claim protection stay on the backend. Course certificates remain locked until required lessons are mastered.
- A brief native mascot spring and contained confetti celebrate a passing server-graded quiz. XP/mastery bars animate when values change. Reduce Motion preserves the result without moving decoration; background/unmount stops celebration motion.
- 84 tests / 25 suites, TypeScript and Android/iOS JavaScript exports pass. The 107-check isolated backend/browser pass verifies an actual backend level boundary, assigned test voucher, scratch gesture/reveal, checkpoint collection and no duplicate bonus, in addition to the existing learner/account flows. AI provider responses alone use the local provider stub. Real-device gesture, animation performance, screen-reader, cookie and signing acceptance remain open.

## Challenges — 2026-11-26

Challenges now has dedicated course, opponent and matchup stages, compact avatar rows, search, real online filtering and random selection from eligible players. Live and asynchronous matches have focused question screens, fixed actions, waiting/result states and paged reviews. Both modes pass the dedicated 35-check two-session real-backend browser flow and native JavaScript exports. See CHALLENGES.md for backend relationship/level fields, live-history and early-question-redaction gaps. Platform/device rows remain open.

## Matching and timing correction — 2026-11-26

Both modes now list players first. Player/random selection opens a shared-course popup, and the chosen course's token and ID determine creation and questions. Each question shows a ten-second countdown; non-live turns auto-advance/lock responses and auto-submit the last timeout, with session-memory continuity. Live deadlines stay backend-owned. Non-live timing is enforced only in mobile until server per-question timing is added. Current evidence: 100 tests / 26 suites, TypeScript, Android/iOS exports and 41 isolated two-account browser checks, including a secondary-course bank selection and timed-out grading.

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


## Community verification — 2026-11-26

The compact community feed and animated New post/reply composers pass **136 tests in 28 suites**, TypeScript, **34 isolated browser/backend checks**, and Android/iOS JavaScript exports. Browser review covers 320/390/1440px feeds, a 320px composer with visible submit action, tag normalization/removal/filtering, backend sort/search/pagination, actual question/reply/vote persistence, own-content vote restrictions, draft retention and guest sign-in. No unexpected API failures were recorded. Screenshots and the report use the `mobile-community-` prefix in the system temporary directory. Native keyboard, accessibility, installed-device and remaining edit/delete/report acceptance are still pending; no native feature is marked Tested from these results alone. Existing web and backend implementation/database are unchanged.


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

A common motion layer now supplies touch/release feedback to 42 screen/component modules, including navigation, catalog, path, lessons, quizzes, practice, challenges, community, profile, wallet, notifications, connections and help. Native stack transitions and browser route fades share the accessibility preference. Selected tabs/checkmarks pop, learning/assessment bars interpolate, current roadmap nodes breathe, metrics/course cards enter with bounded stagger, profile tabs and AI panels reveal, and confirmation cards scale in. Public and learner mascots use the same lifecycle-aware loop. Graded celebrations continue to use backend results.

Motion has one shared native Reduce Motion listener and one foreground listener. Route focus scopes stop hidden-screen loops. Animations never await before actions or API writes, and use non-blocking interaction handles so decorative motion does not defer list work. Input drafts and streamed text do not retrigger panel entrances. Auth, grading, XP, deadlines and other backend rules remain unchanged.

Installed Android/iOS frame rate, low-power, assistive technology and OS gesture acceptance remain pending; JavaScript exports and browser captures do not mark native acceptance complete.


## Final app-motion verification — 2026-11-26

**161 tests in 30 suites**, TypeScript and final Android/iOS JavaScript exports pass. **285 isolated real-backend browser checks** pass: full learner workflow 109, motion 22, community 56, practice 42, and two-player challenges 56. These cover original navigation/data workflows, real touch compression/release, settings draft stability, route/background/Reduce Motion cleanup, 22px fixed answer controls with animated inner marks, modal/flag/history behavior, ten-second timeouts, both live players' five answers, and canonical grading/XP settlement.

The raw reports retain expected missing-avatar fallback 404s and the deliberate private-progress access denial; no other API failures were recorded. AI checks use a local provider stub through real authorization/usage routes. Browser frame captures were assembled into `/tmp/mobile-motion-preview.gif`. Existing web/backend implementation is unchanged. Android/iOS native frame rate, low-power behavior, screen readers and OS gesture acceptance remain pending and are not marked Tested by these exports.
