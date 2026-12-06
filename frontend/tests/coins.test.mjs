import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'

const vite = await createServer({ configFile: new URL('../vite.config.ts', import.meta.url).pathname, server: { middlewareMode: true, hmr: false }, appType: 'custom' })
after(async () => vite.close())
const { CoinWalletDetails, CoinRules, CoinWalletPanel, LeaderboardTable, LeaderboardPosition, LeaderboardSection, LeaderboardTabs, default: CoinLeaderboard } = await vite.ssrLoadModule('/src/Coins.tsx')
const { default: AdminCoinRewards } = await vite.ssrLoadModule('/src/AdminCoinRewards.tsx')
const { coinApi } = await vite.ssrLoadModule('/src/coinApi.ts')
const { CoinBalanceButton } = await vite.ssrLoadModule('/src/CoinBalance.tsx')
const render = (component, props = {}) => renderToStaticMarkup(React.createElement(component, props))
const wallet = { balance: 20500, reserved: 50, available: 20450, earned: 510, refund_debt: 0, level: { name: 'Gold', next: { name: 'Platinum', starts_at: 701 } }, next_reward_at: 10000, rewards: [], packages: [], payments_available: false }

test('wallet keeps XP and all four holdings separate, with claims disabled when unaffordable', () => {
  const html = render(CoinWalletDetails, { wallet: { ...wallet, available: 10, xp: {available: 10, claimable:10, bonus:0}, coins: {bronze: 10, silver: 1, gold: 0, diamond: 0} }, onExchange() {} })
  assert.match(html, /Available XP/)
  for (const tier of ['bronze', 'silver', 'gold', 'diamond']) assert.match(html, new RegExp(`Claim 1 ${tier}`))
  assert.match(html, /aria-label="Claim 1 silver for 100 XP"[^>]*disabled|disabled[^>]*aria-label="Claim 1 silver for 100 XP"/)
  assert.match(html, /Return 1 for 10 XP/)
  assert.equal((html.match(/cp-currency-card is-/g)||[]).length,4)
  assert.doesNotMatch(html, /Buy coins|welcome coins/)
})

test('conversion rules cover all tiers, reversible claims and login rewards', () => {
  const html = render(CoinRules)
  for (const text of ['10 XP','1 bronze','10 bronze','1 silver','10 silver','1 gold','10 gold','1 diamond']) assert.ok(html.includes(text))
  assert.match(html, /One-time 100 XP signup bonus/)
  assert.match(html, /Logging in again/)
  assert.doesNotMatch(html, /100 XP on each successful login/)
  assert.match(html, /works in both directions/)
  assert.match(html, /Claiming a coin spends earned XP/)
  assert.match(html, /Exchanges do not add earned XP/)
})

test('earned gift milestones distinguish pending fulfilment and privately issued voucher details', () => {
  const html = render(CoinWalletDetails, { wallet: { ...wallet, earned: 20000, rewards: [
    { earned_threshold: 10000, status: 'issued', gift_name: 'Surprise gift', voucher_code: 'OWN-VOUCHER', instructions: 'Use before expiry' },
    { earned_threshold: 20000, status: 'eligible', gift_name: null, voucher_code: null },
  ] } })
  assert.match(html, /OWN-VOUCHER/); assert.match(html, /Use before expiry/)
  assert.match(html, /20,000 earned XP/); assert.match(html, /awaiting admin fulfilment/)
  assert.doesNotMatch(html, /cash-out|cashback|Guaranteed/)
})

test('course leaderboard keeps names and rank while hiding opaque selection tokens and private balances', () => {
  const html = render(LeaderboardTable, { rows: [
    { display_name: 'Alex', rank: 1, earned: 50, level: 'Bronze', is_me: true, recipient_token: null, match_label: null },
    { display_name: 'Sam', rank: 1, earned: 50, level: 'Bronze', is_me: false, recipient_token: 'SECRET-RECIPIENT-TOKEN', match_label: null },
    { display_name: 'Blocked learner', rank: 2, earned: 0, level: 'Bronze', is_me: false, recipient_token: null, match_label: null },
  ], onChallenge: () => {} })
  assert.match(html, /Alex \(You\)/); assert.match(html, /Sam/)
  assert.equal((html.match(/#1/g) || []).length, 2)
  assert.match(html, /button[^>]*disabled/); assert.doesNotMatch(html, /SECRET-RECIPIENT-TOKEN|Email|Profile|Wallet balance/)
})

test('offline screens require connectivity and never present stale coin balances as usable', () => {
  assert.match(render(CoinWalletPanel, { online: false }), /Reconnect to claim coins/)
  const html = render(CoinLeaderboard, { online: false, onChallenge: () => {} })
  assert.match(html, /Connect to load the leaderboard/); assert.doesNotMatch(html, /<select/)
  assert.doesNotMatch(html, /Buy coins/)
})

test('admin gift page explains repeated milestones and does not expose any voucher while loading', () => {
  const html = render(AdminCoinRewards)
  assert.match(html, /every 10,000 earned learning XP/)
  assert.match(html, /Login bonuses and exchanges are excluded/)
  assert.match(html, /Loading rewards/); assert.doesNotMatch(html, /PRIVATE-VOUCHER/)
})

test('coin API uses authenticated ownership endpoints and never accepts client coin amounts or scores', async () => {
  const original = globalThis.fetch
  const calls = []
  globalThis.fetch = async (url, init) => { calls.push({ url: String(url), init }); return new Response(JSON.stringify({ checkout_url: 'https://example.test/pay', items: [] }), { headers: { 'Content-Type': 'application/json' } }) }
  try {
    await coinApi.checkout('coins-100', 'upi'); await coinApi.wallet(); await coinApi.leaders('course one', 25)
    assert.deepEqual(JSON.parse(calls[0].init.body), { package_id: 'coins-100', payment_method: 'upi' })
    assert.match(calls[1].url, /\/coins\/wallet$/)
    assert.match(calls[2].url, /course_id=course%20one&offset=25/)
    assert.equal(calls[0].init.credentials, 'include')
  } finally { globalThis.fetch = original }
})

test('compact header displays available coins, distinguishes offline balance and keeps details in the wallet', () => {
  const html = render(CoinBalanceButton, { wallet, online: true, loading: false, error: '', onOpen: () => {} })
  assert.match(html, /XP: 20,450 available/)
  assert.match(html, /Open wallet/)
  assert.doesNotMatch(html, /Buy coins|Surprise gifts|Refresh coins/)
  assert.match(render(CoinBalanceButton, { wallet, online: false, loading: false, error: '', onOpen: () => {} }), /last known balance, offline/)
})

test('demo learners are labeled and cannot start a real challenge', () => {
  const html = render(LeaderboardTable, { rows: [{ display_name: 'Demo learner 01', rank: 1, earned: 1000, level: 'Platinum', is_me: false, is_demo: true, recipient_token: null, match_label: null }], onChallenge: () => {} })
  assert.match(html, /coin-demo-badge/)
  assert.doesNotMatch(html, /<button/)
})

test('daily and overall sections each display the learner position and their own earnings', () => {
  const daily = render(LeaderboardPosition, { period: 'daily', rank: 2, earned: 30 })
  const overall = render(LeaderboardPosition, { period: 'overall', rank: 11, earned: 230 })
  assert.match(daily, /Your daily position/); assert.match(daily, /#2/); assert.match(daily, /XP earned today/); assert.match(daily, /30/)
  assert.match(overall, /Your overall position/); assert.match(overall, /#11/); assert.match(overall, /Total earned XP/); assert.match(overall, /230/)
  const section = render(LeaderboardSection, { period: 'daily', online: false, refresh: 0, onChallenge() {} })
  assert.match(section, /Daily earnings/); assert.match(section, /Connect to load the leaderboard/)
  assert.match(section, /All courses/)
})

test('daily requests send the period and timezone to the backend without client-calculated earnings', async () => {
  const original = globalThis.fetch
  let request
  globalThis.fetch = async url => { request = String(url); return new Response(JSON.stringify({ items: [] })) }
  try {
    await coinApi.leaders('selected-course', 25, 'daily', 'Asia/Kolkata')
    const url = new URL(request, 'http://localhost')
    assert.equal(url.searchParams.get('period'), 'daily')
    assert.equal(url.searchParams.get('timezone'), 'Asia/Kolkata')
    assert.equal(url.searchParams.get('offset'), '25')
    assert.equal(url.searchParams.get('course_id'), 'selected-course')
    assert.equal(url.searchParams.has('earned'), false)
  } finally { globalThis.fetch = original }
})

test('leaderboard and challenge pages no longer show the large wallet panel', async () => {
  const { default: QuizChallenges } = await vite.ssrLoadModule('/src/QuizChallenges.tsx')
  for (const component of [CoinLeaderboard, QuizChallenges]) {
    const html = render(component, { online: false, learnerId: 'owner', onChallenge: () => {} })
    assert.doesNotMatch(html, /Refresh coins|Available coins|Surprise gifts/)
  }
})

test('leaderboard opens on all-course overall rankings and offers three accessible pill tabs', () => {
  const html = render(CoinLeaderboard, { online: false, onChallenge() {} })
  assert.match(html, /role="tablist" aria-label="Leaderboard rankings"/)
  assert.equal((html.match(/role="tab"/g) || []).length, 3)
  assert.match(html, /id="leaderboard-tab-overall"[^>]*aria-selected="true"/)
  assert.match(html, /id="leaderboard-tab-daily"[^>]*aria-selected="false"/)
  assert.match(html, /id="leaderboard-tab-course"[^>]*aria-selected="false"/)
  assert.match(html, /role="tabpanel" aria-labelledby="leaderboard-tab-overall"/)
  assert.match(html, /Ranked by total wallet value in XP/)
  const tabs = render(LeaderboardTabs, { value: 'course', onChange() {} })
  assert.match(tabs, /id="leaderboard-tab-course"[^>]*aria-selected="true"/)
  assert.match(tabs, /Course-wise earnings/)
})

test('overall displays current bucket coins instead of earned history while levels stay earned-based', () => {
  const summary = render(LeaderboardPosition, { period: 'overall', bucket: true, rank: 2, earned: 110 })
  assert.match(summary, /Wallet value \(XP\)/); assert.match(summary, /110/)
  assert.doesNotMatch(summary, /Total earned XP/)
  const html = render(LeaderboardTable, { rows: [
    { display_name: 'Alex', rank: 2, score: 110, earned: 60, level: 'Bronze', is_me: true, recipient_token: null, match_label: null },
  ], earningsLabel: 'Coins in bucket', showChallenge: false, onChallenge() {} })
  assert.match(html, /Coins in bucket/); assert.match(html, /110/); assert.match(html, /Bronze/)
  assert.doesNotMatch(html, />60</)
})

test('global ranking requests omit course filtering and global tables do not offer course-less challenges', async () => {
  const original = globalThis.fetch
  const calls = []
  globalThis.fetch = async url => { calls.push(new URL(String(url), 'http://localhost')); return new Response(JSON.stringify({ items: [] })) }
  try {
    await coinApi.leaders()
    await coinApi.leaders(undefined, 0, 'daily', 'Asia/Calcutta')
    assert.equal(calls[0].searchParams.get('period'), 'overall')
    assert.equal(calls[1].searchParams.get('period'), 'daily')
    assert.equal(calls[1].searchParams.get('timezone'), 'Asia/Calcutta')
    for (const url of calls) assert.equal(url.searchParams.has('course_id'), false)
    const html = render(LeaderboardTable, { rows: [{ display_name: 'Sam', rank: 1, earned: 50, level: 'Bronze', is_me: false, recipient_token: null, match_label: null }], showChallenge: false, onChallenge() {} })
    assert.match(html, /Sam/); assert.doesNotMatch(html, /Challenge|<button/)
  } finally { globalThis.fetch = original }
})


test('exchange API sends the chosen source amount and UUID, never a client balance or owner', async () => {
  const original = globalThis.fetch
  let call
  globalThis.fetch = async (url, init) => { call = {url:String(url), init}; return new Response('{}', {headers:{'Content-Type':'application/json'}}) }
  try {
    const payload = {from_unit:'silver', to_unit:'bronze', amount:1, request_id:'e3fe3550-1dcd-45bd-b27b-f6f55f1a3134'}
    await coinApi.exchange(payload)
    assert.match(call.url, /\/coins\/exchange$/)
    assert.equal(call.init.method, 'POST')
    assert.equal(call.init.credentials, 'include')
    assert.deepEqual(JSON.parse(call.init.body), payload)
  } finally { globalThis.fetch = original }
})


test('login-only XP disables every coin claim while showing quiz funds separately', () => {
  const html=render(CoinWalletDetails,{wallet:{...wallet,available:100,xp:{available:100,claimable:0,bonus:100},coins:{bronze:0,silver:0,gold:0,diamond:0}},onExchange(){}})
  assert.match(html,/Starter XP/)
  assert.match(html,/Claimable earned XP/)
  assert.match(html,/Starter XP cannot be exchanged/)
  const claims=[...html.matchAll(/<button[^>]*aria-label="Claim 1[^>]*>/g)].map(m=>m[0])
  assert.equal(claims.length,4)
  assert.ok(claims.every(button=>/disabled/.test(button)))
})

test('ten earned XP enables only bronze claims even with one hundred login XP available', () => {
  const html=render(CoinWalletDetails,{wallet:{...wallet,available:110,xp:{available:110,claimable:10,bonus:100},coins:{bronze:0,silver:0,gold:0,diamond:0}},onExchange(){}})
  const bronze=html.match(/<button[^>]*aria-label="Claim 1 bronze[^>]*>/)[0]
  const silver=html.match(/<button[^>]*aria-label="Claim 1 silver[^>]*>/)[0]
  assert.doesNotMatch(bronze,/disabled/)
  assert.match(silver,/disabled/)
})
