# Mobile Challenges — 2026-11-26

The mobile challenge screens use the unchanged backend and its existing permissions, tokens, grading, timers and XP settlement. The supplied Sololearn screenshots guide the staged mobile interaction and compact opponent-list spacing; Cloud Learning branding and backend rules remain in use.

## Navigation and behavior

1. Practice opens an illustrated menu for Practice Tests and Challenges. Practice → Challenges shows shared-course players immediately, with Online (live duels) and Offline (asynchronous turns) modes. Offline mode still uses the internet to send and synchronize turns. Recommendations are requested across the current learner's studying/completed courses. There is no course-first screen.
2. Tap a player or Random opponent. Both open **Choose a shared course**, even for one available course. The popup only offers that person's server-provided shared courses and shows the current learner's and opponent's studying/completed statuses.
3. Select a course and press Continue to review the versus screen. Start creates the match using **the selected shared course's own recipient token**. The top-level recommendation token is not substituted for another course. Nothing is created by opening or cancelling the popup.
4. Both modes show a ten-second question countdown. The selected course remains in the question header. Next locks the previous response, and a timed-out question advances automatically. Earlier questions can be reviewed after the turn finishes.
5. In non-live mode, each player takes a timed five-question turn when ready. The first player's invitation is sent after answers are submitted; the final timeout submits saved answers automatically. The mobile clock uses elapsed wall time, including background time, and keeps clock/selections when reopening within the same app session. Failed automatic submission remains retryable with answers locked.
6. Live mode waits for acceptance/readiness and a valid backend deadline before showing questions. The backend owns its ten-second deadlines and progression. Check answer submits only the current question; the next question arrives when both players answer or time expires.
7. Results and XP come from the backend. Quiz review includes published correct answers/explanations and the existing AI entry. Live review preserves the restriction to the learner's own answers, correctness and XP changes.

The opponent picker is focused: a blue Select Opponent header with back/search actions, slim mode tabs, 64px minimum rows in a virtualized list, a compact history shortcut and a fixed Random opponent footer. Brand/header and bottom-tab duplication is removed on this screen. Search is collapsed until requested. Header/back actions, safe areas, keyboard avoidance, fixed answer controls, pending/expired/declined states, retries, online refresh, leave confirmation, blocking and reporting remain available. App foregrounding refetches match state. Full native-device acceptance remains required.

## Verified evidence

- TypeScript and 106 tests in 26 Jest suites pass. The challenge tests cover people-first selection, popup cancel, course-specific tokens, random eligibility, retries, Online/Offline endpoint switching, manual and automatic timer reset/expiry, elapsed background time, session cache isolation, submission, live readiness and late-answer rejection.
- `integration/browser.cjs --challenges` passes 60 checks using two independent cookie sessions against the unchanged FastAPI routes and disposable SQLite data. The first learner uses the actual mobile screens; the second learner uses an independent HTTP session.
- Both five-question modes complete with real backend grading and XP settlement. The browser checks the new Practice menu, both section/back routes, Online/Offline switching, 320/390/1440px menu layouts, compact opponent lists at 320x667 and 390x844, collapsed/expanded search, waiting, acceptance, all live deadlines, all five live answers, final results and review restrictions. Phone captures are visually inspected.
- Android and iOS JavaScript bundle exports pass. Signed/installed Android/iOS session, gesture, accessibility, background and timing checks remain pending.

Run the isolated checks in separate terminals from repository root:

```sh
backend/.venv/bin/python mobile/integration/backend.py --stub-ai --challenge-fixture --roster-fixture
```

```sh
cd mobile
env EXPO_PUBLIC_API_BASE_URL=http://127.0.0.1:8019 npx expo start --web --port 8091 --offline
```

```sh
cd mobile
node integration/browser.cjs http://localhost:8091 --challenges
```

The optional `--roster-fixture` adds twelve disposable same-course learners for density, scrolling and long-name checks. It never touches normal accounts. The runner refuses writes without the test isolation marker and the challenge fixture flag. Captures are `/tmp/mobile-challenge-{practice-hub,practice-hub-320,practice-hub-1440,practice-tests,online-opponents,opponents,shared-course-popup,quiz-matchup,quiz-question,quiz-waiting,quiz-result,quiz-review,live-matchup,live-waiting,live-question,live-result,live-review}.png`. The report is `/tmp/mobile-challenge-integration-report.json`. The only recorded API failures are expected avatar 404s for disposable learners without uploaded photos; initials are shown.

## Backend gaps kept explicit

- Recommendations expose opaque selection keys/tokens and earned XP, but no stable profile/relationship link that can be joined safely to the followers/following APIs. Followers/Following opponent filters need that server contract. Matching people by display name would be unreliable.
- Opponent levels are not returned by the challenge endpoints. The UI displays supplied earned XP, the current learner's actual wallet level where available, and avatar fallbacks. It does not manufacture opponent level badges or live scores before the backend returns a result.
- Live history has no equivalent to the non-live history endpoint. Live invitations/results remain reachable through the existing notification inbox.
- In `backend/app/services/quiz_challenges.py`, `view()` currently treats a pending live sender as a legacy pending sender and includes question data before acceptance. The new mobile readiness gate prevents that data from appearing in the UI; server-side pre-acceptance redaction is still needed. No backend source was changed for this mobile task.

### Non-live timing enforcement boundary

The unchanged non-live backend accepts a batch of answers and provides no per-question start/deadline contract. The new ten-second non-live policy is enforced by the mobile UI, not verified by the backend. Server timestamps and per-question answer acceptance are needed for tamper-resistant enforcement across clients, browser reloads and app process termination. The in-memory mobile turn cache preserves time/answers within one running app session; it is not durable storage or server enforcement. Live deadlines remain server-enforced.

## Compact opponent picker acceptance — 2026-11-26

106 tests in 26 suites, TypeScript, 60 isolated two-account browser checks, and Android/iOS JavaScript exports pass. With twelve additional disposable same-course learners, the automated layout check verifies at least six complete rows at 320x667 and eight at 390x844; the standard phone capture shows nine complete rows. The footer remains fixed, search starts collapsed, and the brand header/bottom tabs are not visible on the focused picker. Actual backend search narrows the roster before the person/random → shared-course flow. Captures: `/tmp/mobile-challenge-compact-opponents-320.png` and `/tmp/mobile-challenge-compact-opponents-390.png`. Installed-device checks remain pending.

## Rounded Practice and challenge presentation — 2026-11-26

The shared assessment header now has optional rounded lower corners. Practice Tests and all challenge headers use it. Opponent rows and Online/Offline tabs are rounded cards/segments on a pale background, while the fixed Random opponent button and compact list density are preserved. Foreground player loads replay a short fade/slide; periodic background presence refreshes do not. Shared transitions respect Reduce Motion. Final acceptance: 121 tests in 27 suites, 60 challenge checks, 26 practice checks, 31 leaderboard checks and both native JavaScript exports pass. Installed-device acceptance remains pending.
