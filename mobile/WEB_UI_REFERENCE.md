# Web UI reference for the native app

Review date: 2026-11-25. This is a source and responsive-style audit of the existing Vite/React frontend. The current browser UI source is preserved; this document records what native screens need to match. The initial audit used source; the screenshot-driven revision below also uses the user’s current web screenshots and inspected mobile browser previews.

## Visual system

The current learner experience uses a quiet, light interface: pale lavender-gray page background, white cards and header, charcoal text, muted gray-blue secondary text, fine gray borders, and a clear blue action color. The scoped web tokens in `frontend/src/colors.css` are:

| Role | Web token |
| --- | --- |
| Page | `#F3F2F8` |
| Surface | `#FFFFFF` |
| Muted surface | `#EFF2F8` |
| Main text | `#1D1B2F` |
| Secondary text | `#788398` |
| Border | `#E2E4EC` |
| Accent/action | `#2E95DF` |
| Accent hover | `#1D78BD` |
| Accent soft | `#E8EEF8` |
| Success | `#168B78` |
| Warning | `#A36B19` |
| Danger | `#B13D3D` |

The app uses sans-serif/Inter-style typography, compact uppercase eyebrow labels, strong but not oversized headings, rounded white cards, restrained shadows, and small status/progress accents. Motion respects reduced-motion settings on web. Native interactions should use platform conventions while retaining these visual roles, spacing, and hierarchy.

## Web navigation and screen inventory

The learner shell has six primary destinations: Learn, Challenges, Leaderboard, Community, Practice Tests, and Certifications. The header also exposes streak, XP wallet, notifications, profile, settings, and sign-out. Learning paths, lesson, quiz, saved lessons, and profile are nested flows rather than primary destinations. Admin routes have a separate role-gated area.

| Web area | Visible UI and important states | Mobile mapping/status |
| --- | --- | --- |
| Learn dashboard | Welcome/continue learning hero, active course, lesson progress, streak/activity metrics, recommendations, My Courses tabs (in progress/complete), and Explore All Courses filters/cards | `app/index.tsx` and path/lesson routes exist; current catalog has search/provider/level filters. Dashboard/course progress summary still needs parity audit. |
| Course catalog | Provider, level, search filters; cards show provider, title, summary, credentials, estimated time, progress, and continue/open action | Native cards and filters exist. Validate every metadata field and progress state against the authenticated API. |
| Certification journeys | Provider selection, credential directory, roadmap steps, course links and official credential links | Not included in mobile. |
| Learning path | Course hero, estimated study facts, ordered topic list, locked/completed/current states, certificate/completion action | `app/path/[id].tsx`; compare exact prerequisites, optional topics, required progress, and completion behavior. |
| Lesson reader | Lesson content, key terms, examples, official docs, save/offline controls, next topic, AI explain/chat, course context | `app/lesson/...`; native HTML rendering and docs exist; AI tutor and offline parity remain incomplete. |
| Topic quiz | Question-by-question selection, progress, server grading, explanation/answer review, retry and reward/completion flows | `app/quiz/...`; base server grading exists; test all question types and full completion/reward behavior. |
| Practice tests | Exam catalog, question-bank availability, multiple question formats, navigation/flags, submit confirmation, history/review and final course exam | `app/practice.tsx` supports a subset of question formats and basic attempt/result flow. History, flags, advanced formats, and final exam are incomplete. |
| Challenges | Course eligibility, opponent recommendation/search, XP reservation, invitation/history, accept/decline, timed questions, results, reports/blocks, AI explanations | No native challenge screen yet. This is a distinct implementation section with server timing/settlement rules. |
| Active users/duels | Presence, online peers, live duel invite/response, timer, reconnect and final result | Not ported. Backend has separate active-duel endpoints. |
| Leaderboard/rewards | XP ranking, profile navigation, challenge launch, coin balance/wallet, transaction history, reward claims and celebrations | Not ported. Use backend ledgers as the only balance source. |
| Community | Discussion feed, search/sort/filter, question creation/detail, answers, votes, reporting/moderation | `app/community.tsx` and discussion detail cover basic read/create/answer/vote; edit/delete/report/filter/pagination parity remains. |
| Profile | Overview, achievements, wallet, study tools; course progress/certificates, external credentials, study goals, public identity | `app/profile.tsx` covers a subset. Backend refresh and successful partial loads are implemented; profile tabs, public profile/follows, and wallet/achievements remain. |
| Account/settings | Signup/login, session, password, delete account, preferences, appearance | Signup/login/password base exists. OAuth/deep links, deletion, and settings parity remain. |
| Help/support | Searchable help articles, tickets, replies and statuses | Native help/ticket basics exist; compare search/filter and status behavior. |
| Subscriptions | Premium plan display, checkout, subscription status/cancel | Web-only currently. Native payment behavior requires product/store policy decisions; do not add a client-only entitlement. |
| Admin | Content, providers, paths, topics, credentials, question banks, rewards, pricing and certificates | No native admin port. Keep backend role checks authoritative; implementation is a separate scope. |
| Legal/public pages | Landing page, public discussions, terms, privacy/refund information, public certificate/share views | Public catalog and discussion basics exist; remaining pages and deep links need parity mapping. |

## Responsive behavior to preserve as native patterns

Web CSS has layouts for desktop, tablet, and narrow widths. Native should not copy those desktop grids. Use a persistent native tab/navigation surface for the six primary areas, stacked cards and horizontal filter chips on narrow screens, readable lesson/quiz content, safe-area spacing, keyboard-aware forms, and system share/link behaviors. Keep status and error messages close to the section they describe.

## Evidence and completion rule

The audit used `frontend/src/App.tsx`, `frontend/src/adventure/navigation.ts`, the feature components, `frontend/src/colors.css`, and the responsive CSS in `frontend/src/adventure/` and feature-specific stylesheets. The mobile palette has been aligned to the web roles in the currently implemented screens. Feature completion still requires backend data comparison and Android/iOS device acceptance; bundle export alone is not visual or integration acceptance. Track each section in `../mobile-app-docs/FEATURE_PARITY.md` and the implementation sequence in `MOBILE_ROADMAP.md`.

## Screenshot-driven revision, 2026-11-25

The user supplied public home, registration, signed-in catalog, profile, and course road screenshots. The mobile home now follows their content and section order: original web robot SVG geometry and headline for visitors; My Courses and Explore All Courses for learners. The blue brand tile uses the web SVG paths. Catalog covers/provider names are resolved from the existing backend records. The native account card uses the same heading, segmented tabs, field labels, and confirmation field. The course scene now renders a curved SVG road, landscape, stop cards and locks, with progress from the backend. The explorer drawing is a native interpretation; the web canvas avatar customization, full travel animation, scene switching, bonus rewards and other outstanding workflows are still unported.

Phone-width browser previews were captured and visually inspected for home and registration at 390px. Native Android/iOS device acceptance and visual inspection of authenticated profile/road screens remain outstanding. Public home floating motion respects system Reduce Motion. Browser preview is a development check for native layout code, not an Android/iOS device test.

## Signed-in implementation revision

The native signed-in shell now follows all six web destinations and displays shared XP/streak/inbox values. Profile has Overview, Achievements, Wallet and Study tools tabs, real backend avatar loading, name editing and connections. Wallet/rewards/history, notifications, follow requests, quiz/live challenge workflows, structured practice tests/history/review and course completion/final exam screens use existing APIs. Source references and remaining acceptance gates are in IMPLEMENTATION_PLAN.md. Profile/wallet/challenge/practice browser visuals were inspected with isolated fixtures; authenticated native acceptance, full avatar/travel animation, AI/offline, remaining community actions and subscription/admin parity remain pending.

## Native navigation and lessons revision

Phone layouts now use five bottom tabs with a header menu for additional destinations. The public brand/robot and web color tokens remain. The signed-in home has a short greeting and quick actions. The lesson reader presents existing backend content in steps without truncating code/tables, and topic quizzes show one question at a time. Focused lesson/assessment screens hide the primary navigation. This native adaptation follows the short-lesson/practice pattern requested by the user; desktop web layouts remain independent.

## Section placement refinement

The signed-in Learn destination separates My learning (continue action, mastery, weekly activity) from Courses (catalog filters and enrolled/completed lists). Phone header and bottom navigation remain visible while content scrolls. Account tools are grouped in the phone menu. Active practice replaces the general header with question progress and keeps previous/next/submit controls below the scrolling question. Course cards and phone branding have more compact spacing. References: [Sololearn](https://www.sololearn.com/en/how-sololearn-teaches), [Duolingo](https://blog.duolingo.com/core-tabs-redesign/).

## Reviewed page layouts after the wide-preview report

The mobile app now keeps a bounded canvas even when opened in a full desktop browser. Its compact header/menu and bottom tabs are consistent across widths; the original web application keeps its independent desktop layout. The course path no longer stretches a 360-unit drawing to arbitrary browser widths: lesson nodes use actual pixel dimensions, cards use natural layout, and the SVG road follows their measured centers.

Learn, path, community, leaderboard, profile and practice were visually inspected from real-API isolated-database browser captures at 390px and 1440px. The profile inspection found and corrected clipped tabs and a duplicate nested course card. Shared typography now avoids excessively heavy text, and motion respects Reduce Motion. Evidence and remaining native acceptance gates are in IMPLEMENTATION_PLAN.md and TESTING.md.

## Current option placement

The latest mobile simplification supersedes earlier descriptions of repeated menus and four profile tabs. Signed-in primary navigation lives in the bottom tabs. The header owns notifications, Practice owns tests/challenges, and Profile owns account tools. Profile has Overview/Achievements/Settings; legacy wallet links redirect to the standalone wallet. Course progress and completion are shown in one catalog instead of a repeated My Courses panel. Large decorative headings and non-choice filters were removed. See IMPLEMENTATION_PLAN.md for the authoritative placement map.

## Current account and study placement

The mobile shell now uses five bottom tabs; Learn owns My learning/Courses, while Practice owns tests/challenges. Profile uses Overview/Achievements/Settings, with a single visible sign-out beside Edit name. The lesson tutor and graded answer explanations use the existing backend AI routes and token allowance. Native live-provider, advanced avatar/travel, billing, offline and remaining parity acceptance stay open. Consult IMPLEMENTATION_PLAN.md for current placement rather than the earlier audit snapshots above.
