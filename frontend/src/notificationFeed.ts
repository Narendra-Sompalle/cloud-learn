import { challengeApi, type ChallengeNotification, type NotificationInbox } from './challengeApi'
import type { AiStreamEvent } from './api'

export type FeedConnection = 'connecting' | 'live' | 'reconnecting'
type FeedCallbacks = { snapshot: (value: NotificationInbox) => void; connection: (value: FeedConnection) => void; error: (reason: unknown) => void; expired: () => void }
type FeedDependencies = {
  list: (signal: AbortSignal) => Promise<NotificationInbox>
  stream: (receive: (event: AiStreamEvent) => void, signal: AbortSignal) => Promise<void>
  setTimeout: (callback: () => void, ms: number) => any
  clearTimeout: (timer: any) => void
  setInterval: (callback: () => void, ms: number) => any
  clearInterval: (timer: any) => void
}

export function startNotificationFeed(callbacks: FeedCallbacks, overrides: Partial<FeedDependencies> = {}) {
  const deps: FeedDependencies = { list: signal => challengeApi.notifications({}, signal), stream: challengeApi.notificationStream,
    // Browser timers require Window as their receiver, not this dependency object.
    setTimeout: (callback, ms) => globalThis.setTimeout(callback, ms),
    clearTimeout: timer => globalThis.clearTimeout(timer),
    setInterval: (callback, ms) => globalThis.setInterval(callback, ms),
    clearInterval: timer => globalThis.clearInterval(timer), ...overrides }
  const controller = new AbortController()
  let live = true
  let connected = false
  let epoch = 0
  let loading = false
  let queued = false
  let signature = ''
  let observed = 0
  const publish = (snapshot: NotificationInbox) => {
    const at = Date.parse(snapshot.observed_at ?? '') || 0
    if (at && at < observed) return
    observed = Math.max(observed, at)
    epoch++
    const { observed_at: _observed, ...content } = snapshot
    const next = JSON.stringify(content)
    if (next !== signature) { signature = next; callbacks.snapshot(snapshot) }
  }
  const load = async () => {
    if (!live) return
    if (loading) { queued = true; return }
    loading = true
    const started = epoch
    const attempt = new AbortController()
    const abort = () => attempt.abort()
    controller.signal.addEventListener('abort', abort, { once: true })
    const timeout = deps.setTimeout(abort, 10000)
    try {
      const snapshot = await deps.list(attempt.signal)
      if (live && !attempt.signal.aborted && started === epoch) publish(snapshot)
    } catch (reason) { if (live) callbacks.error(reason) }
    finally {
      deps.clearTimeout(timeout); controller.signal.removeEventListener('abort', abort)
      loading = false
      if (queued && live) { queued = false; void load() }
    }
  }
  const refresh = () => { epoch++; void load() }
  const pause = (ms: number) => new Promise<void>(resolve => {
    const finish = () => { deps.clearTimeout(timer); controller.signal.removeEventListener('abort', finish); resolve() }
    const timer = deps.setTimeout(finish, ms)
    controller.signal.addEventListener('abort', finish, { once: true })
  })
  const connect = async () => {
    let retry = 1000
    while (live) {
      let completed = false
      const attempt = new AbortController()
      const abort = () => attempt.abort()
      controller.signal.addEventListener('abort', abort, { once: true })
      let timeout = deps.setTimeout(abort, 10000)
      try {
        await deps.stream(event => {
          if (!live) return
          deps.clearTimeout(timeout); timeout = deps.setTimeout(abort, 25000)
          if (event.event === 'notifications' && typeof event.data !== 'string') {
            const snapshot = event.data as NotificationInbox
            if (!Array.isArray(snapshot.items) || !Number.isInteger(snapshot.unread_count)) throw new Error('Invalid notification response')
            connected = true; retry = 1000; callbacks.connection('live'); publish(snapshot)
          } else if (event.event === 'session-expired') {
            callbacks.expired(); stop()
          }
        }, attempt.signal)
        completed = !attempt.signal.aborted
      } catch (reason) { if (live) callbacks.error(reason) }
      finally { deps.clearTimeout(timeout); controller.signal.removeEventListener('abort', abort); attempt.abort() }
      if (!live) break
      // Rotate a healthy stream immediately. Background tabs can throttle even
      // a short timeout past the one-minute live-match presence window.
      if (completed && connected) continue
      connected = false; callbacks.connection('reconnecting')
      void load()
      await pause(retry)
      retry = Math.min(15000, retry * 2)
    }
  }
  const fallback = deps.setInterval(() => { if (!connected) void load() }, 5000)
  function stop() { live = false; controller.abort(); deps.clearInterval(fallback) }
  callbacks.connection('connecting')
  void load(); void connect()
  return { refresh, stop }
}

export function notificationArrivalTracker() {
  let initialized = false
  let baseline = 0
  const seen = new Set<string>()
  return (items: ChallengeNotification[]) => {
    const arrivals = initialized ? items.filter(item => !seen.has(item.id) && !item.read_at && Date.parse(item.created_at) >= baseline) : []
    if (!initialized) baseline = Math.max(0, ...items.map(item => Date.parse(item.created_at)))
    items.forEach(item => seen.add(item.id)); initialized = true
    return arrivals
  }
}

export function followNotificationTracker() {
  const seen = new Set<string>()
  return (items: ChallengeNotification[]) => {
    const profiles = new Set<string>()
    for (const item of items) {
      if (!item.profile_key || !['follow_request', 'follow_accepted'].includes(item.kind)) continue
      if (!seen.has(item.id)) profiles.add(item.profile_key)
      seen.add(item.id)
    }
    return [...profiles]
  }
}

export async function visitNotification(item: ChallengeNotification, onOpen: (id: string) => void,
  read: (id: string) => Promise<unknown> = challengeApi.readNotification) {
  onOpen(item.profile_key || item.challenge_id || '')
  if (item.read_at) return true
  try { await read(item.id); return true } catch { return false }
}

export function notificationTime(value: string, now = Date.now()) {
  const seconds = Math.max(0, Math.floor((now - Date.parse(value)) / 1000))
  if (seconds < 60) return 'Just now'
  if (seconds < 3600) return `${Math.floor(seconds / 60)} min ago`
  if (seconds < 86400) return `${Math.floor(seconds / 3600)} hr ago`
  if (seconds < 172800) return 'Yesterday'
  if (seconds < 604800) return `${Math.floor(seconds / 86400)} days ago`
  return new Date(value).toLocaleDateString()
}

export type ReadReceipt = { read_at: string; confirmed: boolean }
export function projectNotificationReads(raw: NotificationInbox, reads: Map<string, ReadReceipt>, all: ReadReceipt | null) {
  const watermark = Date.parse(raw.read_watermark ?? '')
  for (const [id, receipt] of reads) {
    if (raw.items.some(item => item.id === id && item.read_at) || receipt.confirmed && watermark >= Date.parse(receipt.read_at)) reads.delete(id)
  }
  if (all?.confirmed && watermark >= Date.parse(all.read_at)) all = null
  const items = raw.items.map(item => !item.read_at && (reads.has(item.id) || all && Date.parse(item.created_at) <= Date.parse(all.read_at))
    ? { ...item, read_at: reads.get(item.id)?.read_at ?? all!.read_at } : item)
  const unread = all ? items.filter(item => !item.read_at).length : Math.max(0, raw.unread_count - reads.size)
  return { snapshot: { ...raw, items, unread_count: unread }, all }
}
