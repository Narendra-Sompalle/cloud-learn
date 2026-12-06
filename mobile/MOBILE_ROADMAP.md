# Mobile delivery plan

The mobile app is developed in sections against the existing frontend behavior and API. The web app and backend implementation stay in place. A section is complete only when its data comes from the existing backend, mutations are confirmed/refetched from that backend, errors and empty states are handled, and Android/iOS acceptance evidence is recorded in `../mobile-app-docs/FEATURE_PARITY.md`.

## Section order

| Section | Web source reviewed | Current mobile state | Next acceptance gate |
| --- | --- | --- | --- |
| 1. Courses and learning paths | `frontend/src/App.tsx`, `frontend/src/service.ts`, `frontend/src/Catalog*` | Catalog, search, path detail, active path, lessons, topic quizzes exist | Compare all published paths, metadata, credentials, topic order/lock state, and learner progress with web for the same account. Test backend refresh and mutation synchronization. |
| 2. Practice tests | `frontend/src/PracticeTest.tsx`, exam/question-bank routes | Catalog, supported question banks, attempt, submit, results exist | History/review, question navigation/flags, typed response forms and server submit are implemented. Compare real submissions/reviews on web and both native platforms; add native attempt resume and final exam acceptance. |
| 3. Profile and account | `frontend/src/App.tsx`, `frontend/src/LearnerProfile.tsx`, account/service routes | Own profile, progress, certificates, external credentials, goal, password, share/PDF exist | Profile tabs, edit name, connections/follows and account isolation are implemented. Test cross-device refresh, native avatar/files and all account actions against the backend. |
| 4. Challenges and duels | `frontend/src/QuizChallenges.tsx`, `frontend/src/ActiveUsers.tsx`, `frontend/src/challengeApi.ts` | Native quiz/live challenge screens and API flows now exist | Validate invitation/history, eligibility/search, idempotent create, accept/decline, structured answers, server settlement, report/block, live timing and reconnect on Android/iOS. |
| 5. Community and help | `frontend/src/Discussions.tsx`, help/support components | Basic discussions, answers/votes, help tickets exist | Compare CRUD permissions, edit/delete/report, tags/filter/pagination, support status/replies, and signed-out access. |
| 6. Rewards and leaderboard | `frontend/src/Coins.tsx`, leaderboard/reward components | Native leaderboard, wallet, voucher reveal, reward notifications and transaction history exist | Validate ledger and voucher behavior with the same account on web/native; native leaderboard, expiry and duplicate action acceptance. Exchange and remaining web reward interactions are not yet ported. |
| 7. Course completion and certificates | `frontend/src/CourseCompletionScreen.tsx`, `frontend/src/PracticeTest.tsx` | Native final exam and completion claim are implemented; profile views/exports issued certificates | Validate eligibility failures, server grading/issuance, completion claim, PDF/share/revocation and web synchronization on Android/iOS. |
| 8. AI, offline, subscriptions, admin | corresponding frontend modules and API routes | Lesson tutor and graded explanations implemented; native/live-provider acceptance pending. Offline, subscriptions and admin remain open | Each is a separate scope; resolve store billing, streaming, secure file/cache, role, and backend capability constraints before claiming parity. |

## Data synchronization rules

- The FastAPI API and its database remain the source of truth. Do not create a mobile-only database or copy business rules into client-only mutations.
- Authenticated requests use the existing session. Learner IDs are passed only where existing API contracts require them; backend ownership checks remain authoritative.
- After a successful write, update from the response when canonical or refetch the affected backend resource. Do not report success on a failed write. Preserve last-known UI data when refresh fails and show a recoverable error.
- Refresh backend-backed screens on entry/foreground and provide an explicit pull-to-refresh where useful. Do not use optimistic state as the only persisted result.
- Test synchronization in both directions: change a value in mobile and observe it on web; change it on web and refresh mobile. Use the same test account and API environment.
- Never place server credentials in the app. Keep payments, grading, permissions, certificate issuance, challenge settlement, and reward balances authoritative on the backend.

## Current mobile navigation

- Learn owns the next lesson and a single course catalog; Courses links to certification roadmaps.
- Practice opens an illustrated menu for Practice Tests and Challenges. Challenges owns the Online (live) and Offline (turn-based, internet required) mode switch. Active tests expose one main action and expandable question review.
- Community and Leaderboard remain primary destinations. Leaderboard opens a focused Today / Total / Course wise screen with Back to Learn; its primary tabs return when leaving the focused view.
- Profile has Overview, Achievements and Settings. Wallet, connections and support are in Overview; study goals and password are in Settings. Sign-out is in the profile footer and has a cancel/confirm dialog.
- Notifications stay in the header. The signed-in hamburger menu, repeated profile avatar button, global XP/streak row and home shortcut menu have been removed. The public guest menu remains.

Current verification: 25 suites / 84 tests pass; 107 isolated real-backend browser checks pass across learner workflows, with Android/iOS bundle exports. Twelve pages were checked at phone and wide-browser sizes. Device acceptance and remaining feature-parity rows stay open. See IMPLEMENTATION_PLAN.md for the current placement map and TESTING.md for reproduction and release gates.

The learning flow is now Home → Continue learning → roadmap → unlocked topic → lesson. Level/XP progress and rewards are visible on learning/profile/wallet screens. Backend-owned roadmap bonuses and scratch vouchers are implemented and tested through existing API routes in an isolated browser pass. Short native completion celebrations and progress animations respect Reduce Motion. Android/iOS device acceptance remains required.

Practice Tests now uses the shared focused blue assessment header, a compact catalog, on-demand search, Tests/History tabs and fixed assessment/review controls. Both Practice Tests and Challenges hide duplicate brand/bottom navigation while focused; Back returns to the Practice menu. Current practice acceptance: 111 tests, 26 isolated backend/browser checks and Android/iOS JavaScript exports. Installed-device acceptance remains open.
