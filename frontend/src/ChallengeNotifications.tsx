import { useEffect, useId, useRef, useState } from 'react'
import { Bell, BellRing, CheckCheck, RefreshCw, Swords, Trophy, UserPlus, X } from 'lucide-react'
import { SpringButton } from './adventure/ui'
import { challengeApi, type ChallengeNotification, type NotificationInbox } from './challengeApi'
import { followNotificationTracker, notificationArrivalTracker, notificationTime, projectNotificationReads, startNotificationFeed, visitNotification, type FeedConnection, type ReadReceipt } from './notificationFeed'
import { followNotificationsReceived } from './learnerProfileApi'
import './quiz-challenges.css'

const emptyInbox = (): NotificationInbox => ({ items: [], unread_count: 0, total_count: 0, next_offset: null, read_watermark: null })
type Filter = 'all' | 'unread'
export function NotificationPanel({ items, unread, loading, error, filter, online, connection, markingAll, hasMore, onChoose, onFilter, onClose, onRefresh, onMarkAll, onMore, id }: {
  items: ChallengeNotification[]; unread: number; loading: boolean; error: string; filter: Filter; online: boolean; connection: FeedConnection; markingAll: boolean; hasMore: boolean
  onChoose: (item: ChallengeNotification) => void; onFilter: (value: Filter) => void; onClose: () => void; onRefresh: () => void; onMarkAll: () => void; onMore: () => void; id: string
}) {
  return <section id={id} className="challenge-notification-panel" role="dialog" aria-label="Notifications">
    <header className="notification-panel-header"><div><h2>Notifications</h2><small className={`notification-connection ${online && connection === 'live' ? 'live' : ''}`}>{!online ? 'Offline' : connection === 'live' ? 'Live updates' : connection === 'connecting' ? 'Connecting…' : 'Reconnecting…'}</small></div><div><button className="icon-button" onClick={onRefresh} disabled={!online || loading} aria-label="Refresh notifications"><RefreshCw size={16}/></button><button className="icon-button" onClick={onClose} aria-label="Close notifications"><X size={17}/></button></div></header>
    <div className="notification-panel-controls"><div role="group" aria-label="Notification filter"><button className={filter === 'all' ? 'selected' : ''} aria-pressed={filter === 'all'} onClick={() => onFilter('all')}>All</button><button className={filter === 'unread' ? 'selected' : ''} aria-pressed={filter === 'unread'} onClick={() => onFilter('unread')}>Unread{unread > 0 ? ` (${unread})` : ''}</button></div><button className="notification-mark-all" disabled={!online || unread === 0 || markingAll} onClick={onMarkAll}><CheckCheck size={15}/>{markingAll ? 'Updating…' : 'Mark all as read'}</button></div>
    {!online && <p className="notification-panel-message">Connect to open notifications and receive updates.</p>}
    {error && <p className="notification-panel-error" role="alert">{error}</p>}
    <div className="notification-panel-list">{loading && !items.length ? <p className="notification-panel-message" role="status">Loading notifications…</p> : !items.length ? <div className="notification-empty"><Bell size={25}/><b>{filter === 'unread' ? 'You’re all caught up' : 'No notifications yet'}</b><p>{filter === 'unread' ? 'New challenges, results, and follow requests will appear here.' : 'Challenges, results, and follow requests will appear here.'}</p></div> : items.map(item => <button className={`challenge-notification-item ${item.read_at ? '' : 'unread'}`} key={item.id} disabled={!online} onClick={() => onChoose(item)}>
      <span className={`notification-kind ${item.kind}`} aria-hidden="true">{item.profile_key ? <UserPlus size={18}/> : item.kind === 'results' ? <Trophy size={18}/> : <Swords size={18}/>}</span>
      <span className="notification-item-copy"><b>{item.title}</b><span>{item.course_name}</span><small><time dateTime={item.created_at} title={new Date(item.created_at).toLocaleString()}>{notificationTime(item.created_at)}</time> · {item.profile_key ? 'View profile' : item.challenge_status === 'expired' ? 'Expired challenge' : item.challenge_status === 'declined' ? 'Declined challenge' : item.kind === 'results' ? 'View results' : 'Open challenge'}</small></span>
      {!item.read_at && <span className="notification-unread-dot" aria-label="Unread"/>}
    </button>)}</div>
    {hasMore && <button className="notification-load-more" disabled={loading || !online} onClick={onMore}>{loading ? 'Loading…' : 'Load older notifications'}</button>}
  </section>
}

export default function ChallengeNotifications({ learnerId, online, onOpen, onProfile }: { learnerId: string; online: boolean; onOpen: (challengeId: string, activeDuel: boolean) => void; onProfile: (key: string) => void }) {
  const panelId = useId()
  const owner = useRef(learnerId)
  const root = useRef<HTMLDivElement>(null)
  const bell = useRef<HTMLButtonElement>(null)
  const feed = useRef<ReturnType<typeof startNotificationFeed> | null>(null)
  const channel = useRef<BroadcastChannel | null>(null)
  const raw = useRef<NotificationInbox>(emptyInbox())
  const pendingReads = useRef(new Map<string, ReadReceipt>())
  const pendingAll = useRef<ReadReceipt | null>(null)
  const [snapshot, setSnapshot] = useState<NotificationInbox>(emptyInbox)
  const [open, setOpen] = useState(false)
  const [filter, setFilter] = useState<Filter>('all')
  const [items, setItems] = useState<ChallengeNotification[]>([])
  const [nextOffset, setNextOffset] = useState<number | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [connection, setConnection] = useState<FeedConnection>('connecting')
  const [revision, setRevision] = useState(0)
  const [markingAll, setMarkingAll] = useState(false)
  const [alert, setAlert] = useState<ChallengeNotification | null>(null)
  const pageRequest = useRef(0)
  const project = (value: NotificationInbox) => {
    const result = projectNotificationReads(value, pendingReads.current, pendingAll.current)
    pendingAll.current = result.all
    return result.snapshot
  }
  const refresh = () => { feed.current?.refresh(); setRevision(value => value + 1) }
  const broadcast = () => {
    channel.current?.postMessage({ type: 'changed' })
    try { localStorage.setItem('cloudpath-notification-change', String(Date.now())) } catch { /* Live updates remain available without browser storage. */ }
  }
  useEffect(() => {
    if (owner.current !== learnerId) {
      owner.current = learnerId; raw.current = emptyInbox(); pendingReads.current.clear(); pendingAll.current = null
      setSnapshot(emptyInbox()); setItems([]); setNextOffset(null); setAlert(null); setOpen(false); setError('')
    }
    if (!online) { setLoading(false); return }
    const arrivals = notificationArrivalTracker()
    const followUpdates = followNotificationTracker()
    const active = startNotificationFeed({
      snapshot: value => {
        raw.current = value
        setSnapshot(project(value)); setError(''); setLoading(false); setRevision(current => current + 1)
        const incoming = arrivals(value.items)
        if (incoming.length) setAlert(incoming[0])
        followNotificationsReceived(followUpdates(value.items))
      },
      connection: value => { setConnection(value); if (value === 'live') setError('') },
      error: () => { setLoading(false); setError('Live updates are reconnecting. You can refresh notifications.'); },
      expired: () => window.dispatchEvent(new Event('cloudpath:unauthorized')),
    })
    feed.current = active
    const changed = () => { active.refresh(); broadcast() }
    const focused = () => { if (document.visibilityState !== 'hidden') active.refresh() }
    const storage = (event: StorageEvent) => { if (event.key === 'cloudpath-notification-change') active.refresh() }
    if (typeof BroadcastChannel !== 'undefined') {
      const bus = new BroadcastChannel('cloudpath-challenge-notifications')
      channel.current = bus; bus.onmessage = () => active.refresh()
    }
    window.addEventListener('cloudpath:challenge-updated', changed)
    window.addEventListener('focus', focused); document.addEventListener('visibilitychange', focused)
    window.addEventListener('storage', storage)
    return () => {
      active.stop(); feed.current = null; channel.current?.close(); channel.current = null
      window.removeEventListener('cloudpath:challenge-updated', changed)
      window.removeEventListener('focus', focused); document.removeEventListener('visibilitychange', focused)
      window.removeEventListener('storage', storage)
    }
  }, [learnerId, online])
  useEffect(() => {
    if (!open || !online) return
    const generation = ++pageRequest.current
    const controller = new AbortController()
    setLoading(true)
    void challengeApi.notifications({ unread_only: filter === 'unread', limit: 20, offset: 0 }, controller.signal).then(value => {
      if (generation !== pageRequest.current || controller.signal.aborted) return
      setItems(project(value).items.filter(item => filter !== 'unread' || !item.read_at)); setNextOffset(value.next_offset)
    }).catch(reason => { if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : 'Could not load notifications.') })
      .finally(() => { if (generation === pageRequest.current && !controller.signal.aborted) setLoading(false) })
    return () => { controller.abort(); pageRequest.current++ }
  }, [open, filter, online, revision])
  useEffect(() => {
    if (!open) return
    const outside = (event: PointerEvent) => { if (event.target instanceof Node && !root.current?.contains(event.target)) setOpen(false) }
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') { setOpen(false); bell.current?.focus() } }
    document.addEventListener('pointerdown', outside); document.addEventListener('keydown', escape)
    return () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', escape) }
  }, [open])
  useEffect(() => { if (!alert) return; const timer = window.setTimeout(() => setAlert(null), 8000); return () => window.clearTimeout(timer) }, [alert])
  const choose = async (item: ChallengeNotification) => {
    if (!item.read_at) { pendingReads.current.set(item.id, { read_at: new Date().toISOString(), confirmed: false }); setSnapshot(project(raw.current)) }
    const ok = await visitNotification(item, id => { setOpen(false); setAlert(null); if (item.profile_key) { onProfile(id); followNotificationsReceived([item.profile_key]) } else onOpen(id, item.active_duel === true) }, async id => {
      const receipt = await challengeApi.readNotification(id)
      pendingReads.current.set(id, { read_at: receipt.read_at, confirmed: true })
    })
    if (!ok) { pendingReads.current.delete(item.id); setSnapshot(project(raw.current)); setError('Notification opened, but its read status could not be saved. Open the notification again to retry.') }
    else { setSnapshot(project(raw.current)); broadcast() }
    refresh()
  }
  const markAll = async () => {
    if (markingAll || !online) return
    setMarkingAll(true); setError('')
    pendingAll.current = { read_at: new Date().toISOString(), confirmed: false }; setSnapshot(project(raw.current))
    const markedAt = pendingAll.current.read_at
    const previous = items
    setItems(current => filter === 'unread' ? [] : current.map(item => ({ ...item, read_at: item.read_at ?? markedAt })))
    try { const receipt = await challengeApi.readAllNotifications(); pendingAll.current = { read_at: receipt.read_at, confirmed: true }; broadcast() }
    catch (reason) { pendingAll.current = null; setItems(previous); setError(reason instanceof Error ? reason.message : 'Could not update notifications.') }
    finally { setSnapshot(project(raw.current)); setMarkingAll(false); refresh() }
  }
  const more = async () => {
    if (nextOffset == null || loading) return
    const generation = pageRequest.current
    setLoading(true)
    try {
      const value = await challengeApi.notifications({ unread_only: filter === 'unread', limit: 20, offset: nextOffset })
      if (generation !== pageRequest.current) return
      const rows = project(value).items.filter(item => filter !== 'unread' || !item.read_at)
      setItems(current => [...current, ...rows.filter(item => !current.some(existing => existing.id === item.id))]); setNextOffset(value.next_offset)
    } catch (reason) { if (generation === pageRequest.current) setError(reason instanceof Error ? reason.message : 'Could not load older notifications.') }
    finally { if (generation === pageRequest.current) setLoading(false) }
  }
  return <div className="challenge-notifications" ref={root}>
    <SpringButton ref={bell} className={`challenge-bell ${snapshot.unread_count ? 'has-unread' : ''}`} aria-label={`Notifications${snapshot.unread_count ? ` · ${snapshot.unread_count} unread` : ''}`} aria-haspopup="dialog" aria-expanded={open} aria-controls={panelId} title="Notifications" onClick={() => { if (!open) refresh(); setOpen(value => !value) }}>{snapshot.unread_count ? <BellRing size={20}/> : <Bell size={20}/>} {snapshot.unread_count > 0 && <span className="challenge-notification-count" aria-hidden="true">{snapshot.unread_count > 99 ? '99+' : snapshot.unread_count}</span>}</SpringButton>
    {open && <NotificationPanel id={panelId} items={items} unread={snapshot.unread_count} loading={loading} error={error} filter={filter} online={online} connection={connection} markingAll={markingAll} hasMore={nextOffset != null} onChoose={item => void choose(item)} onFilter={value => { if (value !== filter) { setItems([]); setFilter(value) } }} onClose={() => setOpen(false)} onRefresh={refresh} onMarkAll={() => void markAll()} onMore={() => void more()}/>}
    {alert && <aside className="challenge-live-alert" role="status" aria-live="polite"><span className={`notification-kind ${alert.kind}`}>{alert.profile_key ? <UserPlus size={20}/> : alert.kind === 'results' ? <Trophy size={20}/> : <Swords size={20}/>}</span><div><b>{alert.title}</b><span>{alert.course_name}</span><button disabled={!online} onClick={() => void choose(alert)}>{alert.profile_key ? 'View profile' : alert.kind === 'results' ? 'View results' : 'View challenge'}</button></div><button className="icon-button" aria-label="Dismiss notification" onClick={() => setAlert(null)}><X size={16}/></button></aside>}
  </div>
}
