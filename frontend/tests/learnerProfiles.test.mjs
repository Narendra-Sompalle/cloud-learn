import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'

const vite = await createServer({ configFile: new URL('../vite.config.ts', import.meta.url).pathname, server: { middlewareMode: true, hmr: false }, appType: 'custom' })
after(async () => vite.close())
const { LearnerProfileCard, OwnConnectionStats, OwnConnectionRows } = await vite.ssrLoadModule('/src/LearnerProfile.tsx')
const { LeaderboardTable } = await vite.ssrLoadModule('/src/Coins.tsx')
const { NotificationPanel } = await vite.ssrLoadModule('/src/ChallengeNotifications.tsx')
const { visitNotification } = await vite.ssrLoadModule('/src/notificationFeed.ts')
const { learnerProfileApi } = await vite.ssrLoadModule('/src/learnerProfileApi.ts')
const noop = () => {}
const profile = { profile_key: 'a'.repeat(32), display_name: 'Sam', is_me: false, coins: 130, level: 'Bronze', followers_count: 2, following_count: 3, relationship: 'none', incoming_request: false, can_follow: true, can_view_profile: true, can_view_connections: true, follows_you: false }
const render = (component, props) => renderToStaticMarkup(React.createElement(component, props))
const card = changes => render(LearnerProfileCard, { profile: { ...profile, ...changes }, online: true, busy: false, message: '', error: '', onFollow: noop, onRemove: noop, onRespond: noop })

test('limited learner profile shows coins and counts with no contact or follower-list links', () => {
  const html = card({})
  for (const value of ['Sam', '130', 'Bronze', 'Followers', 'Following', 'Wallet value (XP)', '>Follow<']) assert.ok(html.includes(value), value)
  assert.doesNotMatch(html, /href=|mailto:|Message|Send message|@|test-owner/)
})

test('pending, accepted and incoming requests have distinct actions', () => {
  assert.match(card({ relationship: 'pending' }), /Request sent[\s\S]*Cancel request/)
  assert.match(card({ relationship: 'accepted' }), /Following[\s\S]*Unfollow/)
  assert.doesNotMatch(card({ relationship: 'accepted' }), />Follow</)
  const incoming = card({ incoming_request: true })
  assert.match(incoming, /wants to follow you/)
  assert.match(incoming, /Accept request/); assert.match(incoming, /Decline request/)
  assert.doesNotMatch(card({ is_me: true }), />Follow</)
})

test('coins and follower counts are visible before acceptance, except on blocked profiles', () => {
  const preview = card({ relationship: 'none', follows_you: false })
  assert.match(preview, /Wallet value \(XP\)/); assert.match(preview, /130/)
  assert.match(preview, /Followers/); assert.match(preview, /Following/)
  assert.doesNotMatch(preview, /after a follow request is accepted/)
  const blocked = card({ can_view_profile: false, can_view_connections: false, coins: null, level: null, can_follow: false })
  assert.doesNotMatch(blocked, /Wallet value \(XP\)|Bronze/)
  const connected = card({ can_view_profile: true, follows_you: true, relationship: 'none' })
  assert.match(connected, /Follows you/); assert.match(connected, /Follow back/)
  assert.match(connected, /Wallet value \(XP\)/)
})

test('own profile counts open accessible private connection tabs', () => {
  const html = render(OwnConnectionStats, { profile, view: 'followers', onChange: noop, id: 'own' })
  assert.match(html, /role="tablist" aria-label="Your connections"/)
  assert.match(html, /id="own-followers-tab"[^>]*role="tab"[^>]*aria-selected="true"/)
  assert.match(html, /id="own-following-tab"[^>]*role="tab"[^>]*aria-selected="false"/)
  assert.match(html, /aria-controls="own-connections"/)
  assert.match(html, /Wallet value \(XP\)/)
  const visitor = render(OwnConnectionStats, { profile: { ...profile, relationship: 'none' }, view: 'following', onChange: noop, id: 'visitor', label: 'Sam’s connections' })
  assert.match(visitor, /Sam’s connections/)
  assert.match(visitor, /role="tab"/)
  assert.match(visitor, /Wallet value \(XP\)/); assert.match(visitor, /130/)
  assert.doesNotMatch(visitor, /Your connections/)
})

test('connection rows link people to profiles and show unfollow only when following', () => {
  const items = [{ profile_key: 'a'.repeat(32), display_name: 'Sam', relationship: 'accepted', follows_you: true }, { profile_key: 'b'.repeat(32), display_name: 'Taylor', relationship: 'none', follows_you: true }]
  const html = render(OwnConnectionRows, { items, busyKey: '', onOpen: noop, onUnfollow: noop })
  assert.match(html, /aria-label="View Sam profile"/)
  assert.match(html, /aria-label="View Taylor profile"/)
  assert.match(html, /aria-label="Unfollow Sam"/)
  assert.doesNotMatch(html, /Unfollow Taylor|mailto:|Send message/)
  const busy = render(OwnConnectionRows, { items, busyKey: items[0].profile_key, onOpen: noop, onUnfollow: noop })
  assert.match(busy, /disabled=""[^>]*aria-label="Unfollow Sam"[^>]*>Unfollowing/)
})

test('unavailable follows and offline actions are disabled', () => {
  assert.match(card({ can_follow: false }), /disabled=""[^>]*>[\s\S]*Follow/)
  const html = render(LearnerProfileCard, { profile, online: false, busy: false, error: 'Connect to continue.', message: '', onFollow: noop, onRemove: noop, onRespond: noop })
  assert.match(html, /disabled=""/); assert.match(html, /role="alert"/)
})

test('leaderboard exposes profile controls for real learners only', () => {
  const rows = [{ display_name: 'Sam', profile_key: profile.profile_key, rank: 1, earned: 130, score: 130, level: 'Bronze', is_me: false }, { display_name: 'Demo learner', profile_key: 'b'.repeat(32), is_demo: true, rank: 2, earned: 100, level: 'Bronze', is_me: false }]
  const html = render(LeaderboardTable, { rows, onChallenge: noop, onProfile: noop, showChallenge: false })
  assert.match(html, /aria-label="View Sam profile"/)
  assert.doesNotMatch(html, /aria-label="View Demo learner profile"|Message|Challenge<\/th>/)
})

test('follow notifications open the requester profile and retain read receipts', async () => {
  const item = { id: 'notice', challenge_id: null, profile_key: profile.profile_key, kind: 'follow_request', title: 'Sam requested to follow you', opponent_name: 'Sam', course_name: '', challenge_status: '', created_at: '2026-11-13T12:00:00Z', read_at: null }
  const html = render(NotificationPanel, { id: 'bell', items: [item], unread: 1, loading: false, error: '', filter: 'all', online: true, connection: 'live', markingAll: false, hasMore: false, onChoose: noop, onFilter: noop, onClose: noop, onRefresh: noop, onMarkAll: noop, onMore: noop })
  assert.match(html, /Sam requested to follow you/); assert.match(html, /View profile/)
  assert.doesNotMatch(html, /Open challenge/)
  const calls = []
  assert.equal(await visitNotification(item, key => calls.push(key), async id => calls.push(id)), true)
  assert.deepEqual(calls, [profile.profile_key, 'notice'])
})

test('profile client uses authenticated API routes and sends only acceptance choice', async () => {
  const original = globalThis.fetch, calls = []
  globalThis.fetch = async (url, options) => { calls.push({ url, options }); return new Response(JSON.stringify(profile), { status: 200, headers: { 'Content-Type': 'application/json' } }) }
  try {
    await learnerProfileApi.get(profile.profile_key)
    await learnerProfileApi.follow(profile.profile_key)
    await learnerProfileApi.respond(profile.profile_key, true)
    await learnerProfileApi.unfollow(profile.profile_key)
    await learnerProfileApi.connections('followers')
    await learnerProfileApi.connections('following', 20)
    await learnerProfileApi.profileConnections(profile.profile_key, 'followers', 20)
    await learnerProfileApi.updateName('Updated Learner')
    assert.ok(calls.every(({ options }) => options.credentials === 'include' && options.cache === 'no-store'))
    assert.match(calls[0].url, /learner-profiles\/a{32}$/)
    assert.equal(calls[1].options.method, 'POST')
    assert.deepEqual(JSON.parse(calls[2].options.body), { accept: true })
    assert.equal(calls[3].options.method, 'DELETE')
    assert.match(calls[4].url, /learner-profiles\/me\/followers\?offset=0$/)
    assert.match(calls[5].url, /learner-profiles\/me\/following\?offset=20$/)
    assert.match(calls[6].url, /learner-profiles\/a{32}\/followers\?offset=20$/)
    assert.match(calls[7].url, /learner-profiles\/me$/)
    assert.equal(calls[7].options.method, 'PATCH')
    assert.deepEqual(JSON.parse(calls[7].options.body), { display_name: 'Updated Learner' })
  } finally { globalThis.fetch = original }
})
