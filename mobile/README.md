# Cloudpath Mobile

This is a separate Expo + React Native app in `mobile/`. It uses the existing FastAPI backend and database. The existing web frontend and backend source have not been changed for this app.

## Run locally

Requirements: Node.js supported by the installed Expo SDK, npm, and either an Android emulator/device or macOS with Xcode for the iOS simulator.

```sh
cd mobile
npm install
cp .env.example .env
# Set EXPO_PUBLIC_API_BASE_URL to the backend origin reachable from the device.
npm start
```

Then press `a` in Expo CLI for Android or `i` for iOS. For a physical device, use a LAN-reachable or public HTTPS backend URL; the phone's `localhost` points to the phone. For an Android emulator and a local backend, `http://10.0.2.2:8000` reaches the host, but the backend currently marks non-localhost cookie sessions Secure. For local cookie-auth testing use `adb reverse tcp:8000 tcp:8000` and `http://localhost:8000`, or use a configured HTTPS development host. Do not disable production cookie security to make tests pass.

Do not put server secrets in `EXPO_PUBLIC_*` values. The app currently uses the backend's existing HttpOnly session cookie; verify this behavior on the actual target devices before relying on authenticated workflows.

## Automated checks

```sh
npm test
npm run typecheck
npx expo export --platform android --platform ios
```

`npm test` covers API request/response behavior, catalog empty/search/provider/level/error states, and retaining successful profile data when one backend section fails. Bundle export confirms Metro can produce Android and iOS JavaScript bundles. These checks do not replace device testing, backend integration testing, or feature parity acceptance. Follow [TESTING.md](./TESTING.md) for the manual runbook and current limitations.

## Native builds

`eas.json` has preview and production profiles. Android/iOS identifiers are provisional. A distributable APK/AAB or signed iOS build requires EAS account access and signing credentials; iOS distribution additionally requires Apple signing. No store-ready binaries have been produced or installed as part of the current verification.

## Structure

```text
app/         Expo Router screens
components/  Native UI components
contexts/    Auth/session context
services/    Calls to the existing API
types/       Mobile API response types
__tests__/   API and selected screen tests
```

Use [WEB_UI_REFERENCE.md](./WEB_UI_REFERENCE.md) as the audited web screen/design reference and [MOBILE_ROADMAP.md](./MOBILE_ROADMAP.md) for the section-by-section native implementation plan.

## Browser preview and session cookies

Restart Expo after changing `.env` or `metro.config.js`. The mobile development browser preview now proxies `/api/`, `/health/` and `/media/` to `EXPO_PUBLIC_API_BASE_URL`; the browser receives and sends the existing HttpOnly cookie on its own origin. This avoids the `login 200 → auth/me 401` failure caused by cross-site cookie restrictions. Open the URL printed by Expo, reload, and sign in again. The original web frontend is independent of this preview.

Native Android/iOS requests go directly to the API. Set `EXPO_PUBLIC_WEB_ORIGIN` to the existing web origin permitted by the backend. The backend requires this Origin on cookie-authenticated writes; mobile does not change the backend policy. Local API loopback defaults to the backend's existing `http://localhost:5173` development origin. Production needs the correct explicit HTTPS web origin.

This update adds `react-native-svg` for the web's original logo and robot artwork. Expo Go includes this module. An existing custom development client needs to be rebuilt with `npx expo run:android` or `npx expo run:ios` before loading the new JavaScript.

## Implementation and acceptance plan

See [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md) for the web-to-mobile implementation order, source references and acceptance gates. The signed-in app now shares XP, streak, profile and notification state; account changes clear personal screen state. New account, challenge, assessment and course completion flows are covered by fixture tests. Follow [TESTING.md](TESTING.md) for the required same-account Android/iOS checks; full web parity and release readiness are not yet claimed.

Phone navigation uses five bottom tabs. Signed-in secondary tools have a single home: Practice Tests and Challenges as illustrated cards under Practice, and wallet/connections/support under Profile. The header keeps notifications; the public guest menu remains available. Lessons use short reading steps and topic quizzes use one question at a time, while preserving Cloud Learning branding and backend grading. See TESTING.md for the real-backend isolated browser runner and the remaining native acceptance gates.

## Practice menu — 2026-11-26

Practice opens `/practice`, with two native illustrated cards: **Practice Tests** (`/practice-tests`) and **Challenges** (`/challenges`). Each section has a Back to Practice action. Practice Tests and Challenges both open focused full-screen layouts with a shared compact blue header. The bottom tabs return when you leave these focused sections.

Challenges contains **Online** (live duel, both players join now) and **Offline** (asynchronous turns, the opponent can answer later). Offline is the turn-based game mode and still requires internet to send/synchronize answers. Existing `mode=live` and `mode=quiz` links and backend endpoints are preserved. Tap a learner or Random opponent, choose a shared course in the popup, then start the match. Both modes retain ten seconds per question.

The illustrations are local React Native SVGs. Entry and floating animations respect Reduce Motion. No changes to the existing web application or backend are required for this menu.

The signed-in header places the fire/count beside notifications. Tap it for an animated study-streak popup with the backend's current streak, seven-day activity calendar, Study goal shortcut and refresh action. The learning home no longer repeats the streak/calendar or the “What will you learn next?” row; use the Courses tab for discovery. Missing activity shows an unavailable state, and failed refreshes retain clearly labelled saved data.

The learning roadmap uses compact prerequisite cards and Start/Continue/Review actions. The current stop gently pulses; a newly unlocked stop briefly celebrates after server progress refreshes. Return from lessons/quizzes reuses the existing path. The path has a compact course header and one progress line. The large summary card, duplicate headings, metadata chips, description, level badge, bonus stop, related credentials and course-milestone panels are removed from this screen. Motion respects Reduce Motion and screen/app visibility.

Lessons now follow the web reader in `frontend/src/App.tsx`: one continuous published article, Study help, documentation links and a floating Cloud Learning bot. The native chat sheet has Simple English, Real example and How billing works prompts, streamed follow-ups, minimize/reopen with draft/history retention, quota/error states and cancellation. It shares the existing authenticated AI transport with saved-answer explanations.

Published `<video>`/`<source>` media appears inside the article using [Expo Video](https://docs.expo.dev/versions/v58.0.0/sdk/video/). Embedded `data:video` imports are supported, including videos appended after the HTML document. Native playback prepares embedded bytes in a temporary cache file and releases it afterward. Videos start on a tap, have native controls/fullscreen and pause for the bot, backgrounding or leaving the lesson. Hosted iframe media has an explicit Open video action; it is not silently removed. Actual codec support still depends on the device.

Existing native development builds must be rebuilt once for the added `expo-video` module (`npx expo run:android`, `npx expo run:ios` on macOS, or the existing EAS development profile). Restart the browser preview after dependency installation. See TESTING.md for isolated playback/AI checks and installed-device acceptance.

The opponent picker uses a compact blue Select Opponent header, on-demand search, slim Online/Offline tabs and 64px minimum player rows. It hides the brand header and bottom tabs to give the player list the screen space. History/invitations stays in a small list toolbar, and Random opponent stays fixed above the bottom safe area. Names truncate visually while the full name remains in the accessible button label. Available XP comes from the API; opponent levels are not invented.

Practice Tests uses on-demand search, provider filters when needed, and compact exam rows. Selecting an exam opens Tests/History tabs; selecting a test opens one question at a time with fixed Previous/Next controls, View questions and flags. Submission still requires confirmation and backend grading. Results preserve published explanations, AI explanation and saved-answer review; History reloads the learner-owned saved attempt.

## Leaderboard and rounded mobile sections — 2026-11-26

Leaderboard has three sections: **Today**, **Total**, and **Course wise**. Today uses daily earnings in the device timezone. Total follows the existing backend overall ranking: **available XP**, explicitly labelled in the list and own-rank panel. Course wise uses all-time earned XP for the selected studying/completed course; the picker uses the existing enrollment endpoint rather than exposing inaccessible catalog courses. The backend controls scores, dense/tied ranks, permissions and pagination. Public guests can view Today; Total and Course wise require sign-in.

Leaderboard, Practice Tests and Challenges now share rounded blue headers, rounded cards and segmented tabs. A brief fade/slide accompanies fresh rankings, course/test changes and opponent list updates; Reduce Motion disables these transitions. Lists stay compact and scroll normally. The rank panel, test navigation and Random opponent action remain fixed at the bottom where applicable.

Practice answers now use proper 22px checkbox/radio indicators with wrapping labels. Submit is available in the question header throughout the test. The top Back action offers **Submit and exit**, which saves the graded attempt and opens History; **Keep practising** retains answers and flags. View questions opens a bounded bottom sheet, and choosing a question closes it and resets the question scroll. The per-question Flag control stays visible in the toolbar.

## Community — 2026-11-26

Community uses fully tappable discussion previews with separate Helpful vote buttons, answer/helpful counts, author avatars when returned by the API, and a floating **New post** action. Signed-in search, exact tag filters, Popular/Latest sorting and pagination use the existing discussion endpoints. Public browsing uses the backend's limited public preview.

New post and Write an answer open animated, keyboard-aware composers with fixed posting actions. Closing a composer keeps its draft while that screen remains mounted; failed requests keep the text for retry. Tags accept commas, spaces and leading `#`, become lowercase unique chips, and follow the existing backend limits. Entry motion respects Reduce Motion. Dates sit beside the title in the top-right corner, using Today, Yesterday, days, months and years in the reader’s timezone; open cards refresh at midnight and on resume. Compact tag chips and closer author rows reduce unused space. Every author name/avatar is anchored to the bottom-right edge, including short posts without tags. Tag chips show plain names without a hashtag prefix and sit beside the message icon/answer count in the footer. Tags wrap within their own space on narrow phones while the author stays at the bottom-right. Detail tag chips can filter the feed; tapping a feed card (including its tags, author or answer count) opens that discussion. Search uses a rounded blue focus border. Posts, replies, Helpful votes, ownership and answer counts remain backend-owned. The backend disallows self-votes, which are disabled and explained in the UI. Native keyboard, accessibility and device acceptance remain pending; edit/delete/report parity remains open.

## App motion — 2026-11-26

The mobile app shares press/release springs, selected-tab/answer feedback, short screen and card entrances, animated learning/assessment progress, current-lesson highlights, AI thinking dots, and server-confirmed completion celebrations. Profile metrics and course cards enter with bounded stagger delays. Dialogs, sheets and native stack transitions follow the same Reduce Motion preference.

Motion does not delay navigation, submit actions, timed questions or API requests. No client-side XP or results are manufactured. Decorative animations pause when their route loses focus or the app backgrounds. Native preference/foreground listeners are shared, and animation interaction handles do not block list work. Reduce Motion keeps content and actions available with static feedback. The existing web and backend implementation are unchanged.

Run `node integration/browser.cjs http://localhost:8091 --motion` against the isolated fixture described in TESTING.md to check real touch motion, route transitions, settings draft stability, mascot/current-lesson motion, reduced motion and screen widths. The runner records PNG frames and a manifest in the system temporary directory for an animation preview. Run `backend/.venv/bin/python mobile/integration/render-motion-preview.py` from repository root to assemble `/tmp/mobile-motion-preview.gif`. Native install/performance/assistive-technology acceptance remains a release gate.
