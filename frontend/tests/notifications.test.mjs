import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'

const vite = await createServer({ configFile: new URL('../vite.config.ts', import.meta.url).pathname, server: { middlewareMode: true, hmr: false }, appType: 'custom' })
after(async () => vite.close())
const { NotificationPanel } = await vite.ssrLoadModule('/src/ChallengeNotifications.tsx')
const { startNotificationFeed, projectNotificationReads, visitNotification, notificationArrivalTracker, followNotificationTracker, notificationTime } = await vite.ssrLoadModule('/src/notificationFeed.ts')
const { challengeApi } = await vite.ssrLoadModule('/src/challengeApi.ts')
const tick = () => new Promise(resolve => setImmediate(resolve))
const item = (id, extra = {}) => ({ id, challenge_id: `challenge-${id}`, kind: 'invitation', title: 'Sam challenged you', opponent_name: 'Sam', challenge_status: 'pending', course_name: 'Azure Fundamentals', created_at: '2026-11-12T12:00:00Z', read_at: null, ...extra })
const inbox = (items = [], extra = {}) => ({ items, unread_count: items.filter(value => !value.read_at).length, total_count: items.length, read_watermark: null, next_offset: null, ...extra })
function clock() {
  const timers = new Map(), intervals = new Map()
  let id = 0
  return { timers, intervals, setTimeout(fn, ms) { timers.set(++id, { fn, ms }); return id }, clearTimeout(id) { timers.delete(id) }, setInterval(fn) { intervals.set(++id, fn); return id }, clearInterval(id) { intervals.delete(id) } }
}

test('default feed timers preserve the browser global receiver on startup and cleanup', async () => {
  const time = clock(), originals = {}, calls = []
  let feed
  for (const name of ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval']) {
    originals[name] = globalThis[name]
    globalThis[name] = function (...args) {
      assert.equal(this, globalThis, `${name} must be called on the browser global`)
      calls.push(name)
      return time[name](...args)
    }
  }
  try {
    feed = startNotificationFeed({ snapshot() {}, connection() {}, error(error) { throw error }, expired() {} }, {
      list: async () => inbox(),
      stream: (receive, signal) => {
        receive({ event: 'notifications', data: inbox() })
        return new Promise(resolve => signal.addEventListener('abort', resolve, { once: true }))
      },
    })
    await tick()
    feed.stop()
    await tick()
    for (const name of Object.keys(originals)) assert.ok(calls.includes(name), `${name} was exercised`)
    assert.equal(time.intervals.size, 0)
    assert.equal(time.timers.size, 0)
  } finally {
    feed?.stop()
    Object.assign(globalThis, originals)
  }
})

test('social notification inbox shows unread items, filters, read-all, relative time and challenge actions', () => {
  const noop = () => {}
  const html = renderToStaticMarkup(React.createElement(NotificationPanel, { id: 'inbox', items: [item('one')], unread: 1, loading: false, error: '', filter: 'all', online: true, connection: 'live', markingAll: false, hasMore: true, onChoose: noop, onFilter: noop, onClose: noop, onRefresh: noop, onMarkAll: noop, onMore: noop }))
  for (const text of ['Sam challenged you', 'Azure Fundamentals', 'Live updates', 'Unread (1)', 'Mark all as read', 'Open challenge', 'Load older notifications']) assert.ok(html.includes(text))
  assert.match(html, /aria-label="Unread"/)
  assert.match(html, /dateTime="2026-11-12T12:00:00Z"/i)
  assert.doesNotMatch(html, /challenge-one|href=.*profile/)
})

test('live updates win over an older in-flight initial fetch and stop on cleanup', async () => {
  const time = clock(), snapshots = []
  let resolveList, receive, signal
  const feed = startNotificationFeed({ snapshot: value => snapshots.push(value), connection() {}, error(error) { throw error }, expired() {} }, {
    ...time, list: () => new Promise(resolve => { resolveList = resolve }),
    stream: (callback, abort) => { receive = callback; signal = abort; return new Promise(resolve => abort.addEventListener('abort', resolve, { once: true })) },
  })
  receive({ event: 'notifications', data: inbox([item('new')], { observed_at: '2026-11-12T12:01:00Z' }) })
  resolveList(inbox())
  await tick()
  assert.equal(snapshots.length, 1)
  assert.equal(snapshots[0].unread_count, 1)
  receive({ event: 'notifications', data: inbox([], { observed_at: '2026-11-12T12:00:00Z' }) })
  assert.equal(snapshots.length, 1)
  feed.stop()
  assert.equal(signal.aborted, true)
  assert.equal(time.intervals.size, 0)
  receive({ event: 'notifications', data: inbox([item('other')]) })
  assert.equal(snapshots.length, 1)
})

test('notification stream reconnects and keeps a working HTTP fallback', async () => {
  const time = clock(), snapshots = [], states = [], errors = []
  let attempts = 0, receive
  const feed = startNotificationFeed({ snapshot: value => snapshots.push(value), connection: value => states.push(value), error: reason => errors.push(reason), expired() {} }, {
    ...time, list: async () => inbox([item('fallback')]),
    stream: (callback, signal) => {
      attempts++
      if (attempts === 1) return Promise.reject(new Error('Test disconnect'))
      receive = callback
      return new Promise(resolve => signal.addEventListener('abort', resolve, { once: true }))
    },
  })
  await tick()
  assert.ok(snapshots.some(value => value.items[0]?.id === 'fallback'))
  assert.ok(states.includes('reconnecting'))
  assert.equal(errors.length, 1)
  const retry = [...time.timers.values()][0]
  assert.equal(retry.ms, 1000)
  retry.fn(); await tick()
  receive({ event: 'notifications', data: inbox([item('live')]) })
  assert.equal(states.at(-1), 'live')
  assert.equal(snapshots.at(-1).items[0].id, 'live')
  feed.stop()
})

test('opening a challenge does not wait for or fail with a notification read request', async () => {
  const events = []
  let rejectRead
  const pending = visitNotification(item('one'), id => events.push(['opened', id]), () => new Promise((_, reject) => { rejectRead = reject }))
  assert.deepEqual(events, [['opened', 'challenge-one']])
  rejectRead(new Error('Network unavailable'))
  assert.equal(await pending, false)
  assert.equal(await visitNotification(item('read', { read_at: '2026-11-12T12:01:00Z' }), () => {}, () => { throw new Error('Unexpected write') }), true)
})

test('read receipts keep badge stable for older notifications outside the first page', () => {
  const reads = new Map([['older-unread', { read_at: '2026-11-12T12:01:00Z', confirmed: false }]])
  const raw = inbox([item('recent')], { unread_count: 3, total_count: 80 })
  assert.equal(projectNotificationReads(raw, reads, null).snapshot.unread_count, 2)
  reads.set('older-unread', { read_at: '2026-11-12T12:01:00Z', confirmed: true })
  assert.equal(projectNotificationReads(raw, reads, null).snapshot.unread_count, 2)
  const updated = projectNotificationReads({ ...raw, unread_count: 2, read_watermark: '2026-11-12T12:01:00Z' }, reads, null)
  assert.equal(updated.snapshot.unread_count, 2)
  assert.equal(reads.size, 0)
})

test('mark-all keeps new arrivals unread and reconciles the server acknowledgement', () => {
  const old = item('old'), recent = item('new', { created_at: '2026-11-12T12:02:00Z' })
  const receipt = { read_at: '2026-11-12T12:01:00Z', confirmed: true }
  const pending = projectNotificationReads(inbox([recent, old]), new Map(), receipt)
  assert.equal(pending.snapshot.unread_count, 1)
  assert.equal(pending.snapshot.items[0].read_at, null)
  assert.ok(pending.snapshot.items[1].read_at)
  const acknowledged = projectNotificationReads(inbox([recent, { ...old, read_at: receipt.read_at }], { read_watermark: receipt.read_at }), new Map(), receipt)
  assert.equal(acknowledged.all, null)
  assert.equal(acknowledged.snapshot.unread_count, 1)
})

test('new-notification alerts are deduplicated and do not replay old history', () => {
  const arrive = notificationArrivalTracker()
  assert.deepEqual(arrive([item('existing')]), [])
  const fresh = item('fresh', { created_at: '2026-11-12T12:01:00Z' })
  assert.deepEqual(arrive([fresh, item('existing')]).map(value => value.id), ['fresh'])
  assert.deepEqual(arrive([fresh]), [])
  assert.deepEqual(arrive([item('older', { created_at: '2026-11-11T12:00:00Z' })]), [])
  assert.deepEqual(arrive([item('already-read', { created_at: '2026-11-12T12:02:00Z', read_at: '2026-11-12T12:02:00Z' })]), [])
})

test('notification transport uses an authenticated GET stream and server-side unread pagination', async () => {
  const previous = globalThis.fetch, calls = [], events = []
  globalThis.fetch = async (url, init) => {
    calls.push({ url, init })
    return String(url).includes('/stream')
      ? new Response(`event: notifications\ndata: ${JSON.stringify(inbox([item('one')]))}\n\nevent: done\ndata: {}\n\n`, { headers: { 'Content-Type': 'text/event-stream' } })
      : new Response(JSON.stringify(inbox()), { headers: { 'Content-Type': 'application/json' } })
  }
  try {
    const signal = new AbortController().signal
    await challengeApi.notificationStream(event => events.push(event), signal)
    await challengeApi.notifications({ unread_only: true, limit: 20, offset: 20 })
    assert.equal(calls[0].init.method, 'GET')
    assert.equal(calls[0].init.credentials, 'include')
    assert.equal(calls[0].init.signal, signal)
    assert.equal(calls[0].init.body, undefined)
    assert.equal(events[0].data.unread_count, 1)
    const query = new URL(calls[1].url, 'http://localhost').searchParams
    assert.equal(query.get('unread_only'), 'true')
    assert.equal(query.get('offset'), '20')
    assert.equal(query.has('learner_id'), false)
  } finally { globalThis.fetch = previous }
})

test('notification times use familiar relative labels', () => {
  const now = Date.parse('2026-11-12T12:00:00Z')
  assert.equal(notificationTime('2026-11-12T11:59:50Z', now), 'Just now')
  assert.equal(notificationTime('2026-11-12T11:57:00Z', now), '3 min ago')
  assert.equal(notificationTime('2026-11-12T09:00:00Z', now), '3 hr ago')
  assert.equal(notificationTime('2026-11-11T10:00:00Z', now), 'Yesterday')
})

test('heartbeat watchdog reconnects a quiet stream instead of leaving a stale badge', async () => {
  const time = clock(), states = []
  let receive, signal, attempts = 0
  const feed = startNotificationFeed({ snapshot() {}, connection: value => states.push(value), error() {}, expired() {} }, {
    ...time, list: async () => inbox(), stream: (callback, abort) => {
      receive = callback; signal = abort; attempts++
      return new Promise(resolve => abort.addEventListener('abort', resolve, { once: true }))
    },
  })
  await tick()
  receive({ event: 'notifications', data: inbox() })
  const before = [...time.timers.keys()][0]
  receive({ event: 'heartbeat', data: {} })
  assert.equal(time.timers.has(before), false)
  const timeout = [...time.timers.values()].find(value => value.ms === 25000)
  timeout.fn(); await tick()
  assert.equal(signal.aborted, true)
  assert.equal(states.at(-1), 'reconnecting')
  const retry = [...time.timers.values()].find(value => value.ms === 1000)
  retry.fn(); await tick()
  assert.equal(attempts, 2)
  receive({ event: 'notifications', data: inbox([item('recovered')]) })
  assert.equal(states.at(-1), 'live')
  feed.stop()
})

test('hung fallback requests time out and can be refreshed successfully', async () => {
  const time = clock(), snapshots = [], errors = []
  let attempts = 0, requestSignal
  const feed = startNotificationFeed({ snapshot: value => snapshots.push(value), connection() {}, error: error => errors.push(error), expired() {} }, {
    ...time, list: signal => {
      requestSignal = signal
      if (++attempts > 1) return Promise.resolve(inbox([item('recovered')]))
      return new Promise((_, reject) => signal.addEventListener('abort', () => reject(new Error('Timed out')), { once: true }))
    }, stream: (_, signal) => new Promise(resolve => signal.addEventListener('abort', resolve, { once: true })),
  })
  const requestTimeout = [...time.timers.values()][0]
  requestTimeout.fn(); await tick()
  assert.equal(requestSignal.aborted, true)
  assert.equal(errors.length, 1)
  feed.refresh(); await tick()
  assert.equal(snapshots.at(-1).items[0].id, 'recovered')
  feed.stop()
})


test('follow changes refresh profiles even for already-read acceptance notifications, without read-update loops', () => {
  const track = followNotificationTracker()
  const accepted = item('accepted', { kind: 'follow_accepted', challenge_id: null, profile_key: 'public-sam', read_at: '2026-11-13T12:00:00Z' })
  assert.deepEqual(track([]), [])
  assert.deepEqual(track([accepted]), ['public-sam'])
  assert.deepEqual(track([{ ...accepted, read_at: '2026-11-13T12:01:00Z' }]), [])
  assert.deepEqual(track([item('challenge'), { ...accepted, id: 'accepted-another', profile_key: 'public-alex' }]), ['public-alex'])
  assert.deepEqual(track([accepted]), [])
})
