# Learner profiles and follow requests

Signed-in learners can open a real learner's profile from any leaderboard tab.
Profiles opened from the leaderboard show display name, initials, request
controls, earned-XP level, available XP (wallet balance minus
reservations), and clickable Followers/Following tabs before acceptance. Signed-in
learners can browse the accepted names in either list and open their profiles.
XP visibility does not require a follow request or acceptance. The profile
shows the visited learner's available balance; the header shows the viewer's
own balance. Accounts without a wallet display the standard welcome balance,
without crediting XP as a side effect of viewing a profile. Demo
leaderboard entries remain noninteractive. Profiles require authentication and
use an independent random public reference rather than learner/account IDs.
No email, transaction history, certificates, course history or messaging is
exposed. Own lists are also available in My profile. Names and public profile
references are the only identifying fields in lists; private account data,
pending requests and any administrative role are never shared.

## Learner flow

My profile has one identity header with the current display name, private email
and earned-XP level, plus aligned XP/Followers/Following cards.
Connections and pending requests are grouped beside each other on desktop and
stack on phones. Learning paths, certificates, completed courses and saved lessons
remain below, with level rewards and vouchers under the XP wallet.

**Edit name** updates the authenticated learner's display name through
`PATCH /api/v1/learner-profiles/me` with `{ "display_name": "New Name" }`.
Names are 1–80 characters; repeated spaces are normalized, Unicode is supported,
and email addresses/control characters are rejected. Other fields are forbidden.
The actor comes from the session, so an edit cannot target another account or
modify XP, follower counts, email, permissions or public profile references.
The current page/sidebar update immediately and future sessions load the saved
name. Existing issued certificates keep their immutable issued names. No schema
migration is needed because the learner display-name field already exists.

1. Open a learner from the leaderboard and choose **Follow**.
2. A pending request appears in the recipient's existing notification bell and
   in **My profile → Follow requests**. The sender sees **Request sent** and can
   cancel it.
3. The recipient opens the sender's preview and accepts or declines.
4. Acceptance creates a one-way relationship: sender following +1, recipient
   followers +1. The sender receives an acceptance notification. It does not
   automatically follow the recipient back. The recipient sees **Follows you**
   and can optionally follow back. When both learners already have pending
   requests to each other, accepting either approves both in one transaction.
   Following back an accepted follower is approved immediately. Missing reverse
   follows are never created automatically; a learner must choose to follow.
5. **Unfollow** removes the relationship and updates both counts. Coin balances
   remain visible to authenticated, unblocked learners. Follower/following counts remain clickable tabs
   showing accepted learners' names, profile links and an Unfollow action for
   people the viewer follows. Viewing another learner's list does not grant
   control over that learner's relationships.
   A cancelled request cannot later
   be accepted. Old notifications can still open the profile but show its current
   request state, not stale accept buttons.

Clicking your own name on the leaderboard opens **My profile** directly; opening
your own `/learners/{profile_key}` link also redirects to **My profile**.
Other profiles are reloadable at `/learners/{profile_key}`. Profile screens refresh on
focus and every 30 seconds while mounted; actions update immediately. All actions
require connectivity. Profile and follow data are not saved for offline reading.

## API and safeguards

`/api/v1/learner-profiles` provides `GET /me`, `GET /requests` (paginated, recipient
only), `GET /me/followers`, `GET /me/following`, `GET /{key}`,
`GET /{key}/followers`, `GET /{key}/following`,
`POST /{key}/follow`, `DELETE /{key}/follow`, and
`POST /{key}/respond` with `{ "accept": true|false }`. All responses are `no-store`.
List endpoints are paginated. The `/me/` endpoints derive their owner only from
the current session; visiting lists on another profile uses its public reference
and still requires authentication. There are no personal-message endpoints. Lists
include only accepted, non-demo learners with accounts and expose display name,
public profile reference and the viewer's relationship state. Counts use the
same eligibility rules as lists. Blocked profile owners cannot be browsed, and
blocked members are omitted from other profiles' lists and counts. Own lists
retain existing blocked follows so the owner can manage them. Pending, declined and cancelled requests are
excluded. The following list updates with the count after Unfollow succeeds;
failed updates preserve the relationship. Loading, retry, empty and offline
states are supported, along with keyboard tab navigation.
Cookie-origin protection and the existing public-writes feature gate apply.

The backend derives the actor from the authenticated account, validates the
target, rejects self/demo/deleted targets, and respects existing challenge
blocks for new requests and acceptance. Existing challenge blocks remain
challenge controls; adding a block hides shared profile details but does not
remove existing accepted follows. Accounts with administrative access can still
participate through their learner identity; profile endpoints never disclose
their administrative role or account details.
Requests are limited to 20 new requests per rolling 24 hours, with a 24-hour
cooldown for resending after decline, cancellation, or unfollow. Pending and
accepted duplicate requests are idempotent. There is one directional relationship
row per pair. Both learner rows are locked in deterministic order for mutations,
so simultaneous requests, responses, and cancellation cannot double-count.

Follow notifications use a separate table but join the existing private inbox,
SSE polling, pagination, unread counters, mark-read and mark-all-read operations.
Challenge notification routes and behavior remain compatible. Only the recipient
can read a notification. Requests and notifications commit together; acceptance
notifications are created only on the pending-to-accepted transition. New follow
notifications invalidate the relevant open profile and My profile counts, even
if the notification has already been read in another tab. This refresh does not
depend on clicking the notification or waiting for the 30-second profile poll.
The pending controls disappear once the backend returns `accepted`, replaced by
Following/Unfollow. Automatic follow-back shows a following confirmation rather
than a request-sent message.

## Persistence and validation

Migration `0039_learner_follows` adds opaque learner profile references,
`learner_follows`, and `learner_follow_notifications`. Existing accounts receive
new references without changing their internal IDs or data.
Private own-list access reuses these tables and needs no additional migration.
For existing crossed requests left pending under the old separate-approval rule,
run `python -m scripts.approve_reciprocal_follows --apply`. It approves only
pending requests whose reverse follow is already accepted, under participant
locks, and skips blocked, demo or unavailable accounts. It is idempotent,
retains unrelated pending requests, and never changes XP. No schema migration
is needed for this behavior update.

Tests: `test_learner_follows.py`, `test_follow_concurrency.py` (isolated PostgreSQL
schema), notification and leaderboard regressions, and frontend
`learnerProfiles.test.mjs`. The feature does not award or spend XP.
