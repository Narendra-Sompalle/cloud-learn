import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { ArrowLeft, Check, ChevronRight, Zap, Palette, PencilLine, RefreshCw, UserCheck, UserPlus, Users } from 'lucide-react'
import { ApiError } from './api'
import { followsChanged, learnerProfileApi, type ConnectionKind, type FollowRequests, type LearnerConnection, type LearnerProfile as Profile, type OwnConnections } from './learnerProfileApi'
import './learner-profile.css'
import { useCartoon } from './adventure/CartoonState'

const initials = (name: string) => name.split(/\s+/).map(part => part[0]).join('').slice(0, 2).toUpperCase()
export function LearnerProfileCard({ profile, online, busy, message, error, onFollow, onRemove, onRespond, children }: {
  profile: Profile; online: boolean; busy: boolean; message: string; error: string
  onFollow: () => void; onRemove: () => void; onRespond: (accept: boolean) => void; children?: ReactNode
}) {
  return <section className="learner-profile-card" aria-label="Learner profile">
    <div className="learner-profile-identity"><span className="learner-public-avatar" aria-hidden="true">{initials(profile.display_name)}</span><div><h1>{profile.display_name}{profile.is_me ? ' (You)' : ''}</h1>{profile.level && <span className="learner-public-level">{profile.level}</span>}{profile.follows_you && <span className="learner-follows-you">Follows you</span>}</div>
      {!profile.is_me && <div className="learner-follow-actions">{profile.relationship === 'accepted' ? <><span><Check size={16}/>Following</span><button className="button subtle-button" disabled={!online || busy} onClick={onRemove}>Unfollow</button></> : profile.relationship === 'pending' ? <><span>Request sent</span><button className="button subtle-button" disabled={!online || busy} onClick={onRemove}>Cancel request</button></> : <button className="button primary" disabled={!online || busy || !profile.can_follow} onClick={onFollow}><UserPlus size={17}/>{busy ? 'Sending…' : profile.follows_you ? 'Follow back' : 'Follow'}</button>}</div>}
    </div>
    {profile.can_view_connections ? children ?? <div className="learner-public-stats">{profile.can_view_profile && <div><Zap className="cp-xp-icon" size={22}/><strong>{(profile.xp ?? 0).toLocaleString()}</strong><span>Wallet value (XP)</span></div>}<div><strong>{(profile.followers_count ?? 0).toLocaleString()}</strong><span>Followers</span></div><div><strong>{(profile.following_count ?? 0).toLocaleString()}</strong><span>Following</span></div></div> : <p className="learner-profile-locked">Profile details are not available.</p>}
    {profile.incoming_request && <div className="learner-incoming-request"><p><b>{profile.display_name}</b> wants to follow you.</p><div><button className="button primary" disabled={!online || busy} onClick={() => onRespond(true)}>Accept request</button><button className="button subtle-button" disabled={!online || busy} onClick={() => onRespond(false)}>Decline request</button></div></div>}
    {message && <p className="learner-follow-success" role="status">{message}</p>}{error && <p className="learner-follow-error" role="alert">{error}</p>}
  </section>
}

export default function LearnerProfileScreen({ profileKey, online, onBack, onOwn, onOpen }: { profileKey: string; online: boolean; onBack: () => void; onOwn: () => void; onOpen: (key: string) => void }) {
  const sectionId = useId()
  const [view, setView] = useState<ConnectionKind>('followers')
  const [listRevision, setListRevision] = useState(0)
  const [profile, setProfile] = useState<Profile | null>(null)
  const [loading, setLoading] = useState(true), [busy, setBusy] = useState(false)
  const [error, setError] = useState(''), [message, setMessage] = useState(''), [revision, setRevision] = useState(0)
  const working = useRef(false)
  useEffect(() => {
    if (!online) { setLoading(false); return }
    const controller = new AbortController()
    setLoading(true); setError('')
    void learnerProfileApi.get(profileKey, controller.signal).then(value => { if (!controller.signal.aborted) { if (value.is_me) onOwn(); else { setProfile(value); if (value.relationship !== 'pending') setMessage(current => current === 'Follow request sent.' ? '' : current) } } }).catch(reason => {
      if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : 'Profile could not be loaded.')
    }).finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [profileKey, online, revision])
  useEffect(() => {
    const refresh = () => { if (!working.current) setRevision(value => value + 1) }
    const notified = (event: Event) => {
      const keys = (event as CustomEvent<{ profileKeys?: string[] }>).detail?.profileKeys
      if (keys?.includes(profileKey)) refresh()
    }
    window.addEventListener('focus', refresh); window.addEventListener('cloudpath:follows-changed', refresh)
    window.addEventListener('cloudpath:follow-notification', notified)
    const timer = window.setInterval(refresh, 30000)
    return () => { window.removeEventListener('focus', refresh); window.removeEventListener('cloudpath:follows-changed', refresh); window.removeEventListener('cloudpath:follow-notification', notified); window.clearInterval(timer) }
  }, [profileKey])
  const act = async (action: () => Promise<Profile>, text: string | ((profile: Profile) => string)) => {
    if (!online || working.current) return
    working.current = true; setBusy(true); setError(''); setMessage('')
    try { const value = await action(); setProfile(value); setMessage(typeof text === 'function' ? text(value) : text); setListRevision(value => value + 1); followsChanged() }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not update follow request.') }
    finally { working.current = false; setBusy(false) }
  }
  return <section className="learner-public-screen"><div className="learner-public-toolbar"><button className="text-link" onClick={onBack}><ArrowLeft size={17}/>Back to leaderboard</button><button className="button subtle-button" disabled={!online || busy || loading} onClick={() => setRevision(value => value + 1)}><RefreshCw size={15}/>Refresh</button></div>
    {!online ? <p role="status">Connect to view learner profiles and manage follow requests.</p> : loading && !profile ? <p role="status">Loading learner profile…</p> : profile ? <LearnerProfileCard profile={profile} online={online} busy={busy} message={message} error={error}
      onFollow={() => void act(() => learnerProfileApi.follow(profileKey), value => value.relationship === 'accepted' ? `You are now following ${value.display_name}.` : 'Follow request sent.')}
      onRemove={() => void act(() => learnerProfileApi.unfollow(profileKey), profile.relationship === 'pending' ? 'Follow request cancelled.' : 'You are no longer following this learner.')}
      onRespond={accept => void act(() => learnerProfileApi.respond(profileKey, accept), accept ? 'Follow request accepted.' : 'Follow request declined.')}>
      <OwnConnectionStats profile={profile} view={view} onChange={setView} id={sectionId} label={`${profile.display_name}’s connections`}/>
      <OwnConnectionsList key={view} kind={view} online={online} refresh={revision + listRevision} onOpen={onOpen} id={sectionId} profileKey={profileKey}/>
    </LearnerProfileCard> : <div role="alert"><p>{error || 'Learner profile not available.'}</p><button className="button subtle-button" onClick={() => setRevision(value => value + 1)}>Try again</button></div>}
  </section>
}

export function OwnFollowSummary({ online, onOpen, name, email, onNameChanged, onSettings, premiumAccess, compact = false }: {
  compact?: boolean; online: boolean; onOpen: (key: string) => void; name: string; email: string;
  onNameChanged: (name: string) => void; onSettings: () => void; premiumAccess?: boolean;
}) {
  const cartoon = useCartoon()
  const sectionId = useId()
  const editButton = useRef<HTMLButtonElement>(null)
  const savingName = useRef(false)
  const profileFetch = useRef(0)
  const [editing, setEditing] = useState(false), [draftName, setDraftName] = useState(''), [nameBusy, setNameBusy] = useState(false)
  const [nameError, setNameError] = useState(''), [nameMessage, setNameMessage] = useState('')
  const [view, setView] = useState<ConnectionKind>('followers')
  const [connectionsOpen, setConnectionsOpen] = useState(!compact)
  const [data, setData] = useState<Profile | null>(null), [requests, setRequests] = useState<FollowRequests>({ items: [], next_offset: null })
  const [error, setError] = useState(''), [loading, setLoading] = useState(true), [revision, setRevision] = useState(0), [offset, setOffset] = useState(0)
  useEffect(() => {
    if (!online) { setLoading(false); return }
    const controller = new AbortController()
    const generation = ++profileFetch.current
    setLoading(true); setError('')
    void Promise.all([learnerProfileApi.get('me', controller.signal), learnerProfileApi.requests(offset, controller.signal)]).then(([profile, incoming]) => {
      if (!controller.signal.aborted && generation === profileFetch.current) { setData(profile); setRequests(incoming) }
    }).catch(reason => { if (!controller.signal.aborted && generation === profileFetch.current) setError(reason instanceof Error ? reason.message : 'Follow requests unavailable.') })
      .finally(() => { if (!controller.signal.aborted && generation === profileFetch.current) setLoading(false) })
    return () => controller.abort()
  }, [online, offset, revision])
  useEffect(() => {
    const update = () => setRevision(value => value + 1)
    window.addEventListener('focus', update); window.addEventListener('cloudpath:follows-changed', update)
    window.addEventListener('cloudpath:follow-notification', update)
    const timer = window.setInterval(update, 30000)
    return () => { window.removeEventListener('focus', update); window.removeEventListener('cloudpath:follows-changed', update); window.removeEventListener('cloudpath:follow-notification', update); window.clearInterval(timer) }
  }, [])
  const cancelEdit = () => { if (savingName.current) return; setEditing(false); setNameError(''); editButton.current?.focus() }
  const saveName = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!online || savingName.current) return
    const next = draftName.trim().replace(/\s+/g, ' ')
    if (!next) { setNameError('Enter a display name.'); return }
    if (next.includes('@')) { setNameError('Use a display name rather than an email address.'); return }
    savingName.current = true; profileFetch.current++; setNameBusy(true); setNameError(''); setNameMessage('')
    try {
      const updated = await learnerProfileApi.updateName(next)
      setData(updated); onNameChanged(updated.display_name); setEditing(false); setNameMessage('Your display name has been updated.')
      window.dispatchEvent(new Event('cloudpath:profile-updated'))
      window.requestAnimationFrame(() => editButton.current?.focus())
    } catch (reason) { setNameError(reason instanceof ApiError ? reason.fieldErrors.display_name || reason.message : reason instanceof Error ? reason.message : 'Could not update your name.') }
    finally { savingName.current = false; setNameBusy(false); setRevision(value => value + 1) }
  }
  const currentName = data?.display_name || name
  return <section className="profile-card learner-own-follow-summary adv-own-profile" aria-label="My profile">
    <div className="adv-own-profile-cover" aria-hidden="true"><span>THE CLOUD LEARNING EXPLORER CLUB</span><i/><i/></div>
    <header className="own-profile-header">
      <div className="own-profile-identity">
        <span className="own-profile-avatar" aria-hidden="true">{cartoon.badge ? <img src={cartoon.badge} alt=""/> : initials(currentName)}</span>
        <div>
          <h1>{currentName}</h1>
          <p>{email}</p>
          <div className="own-profile-labels">
            {data?.level && <span className="own-profile-level">{data.level}</span>}
            {premiumAccess !== undefined && <span className={`account-plan-badge${premiumAccess ? ' is-premium' : ''}`}>
              {premiumAccess ? 'Premium plan' : 'Free plan'}
            </span>}
          </div>
        </div>
      </div>
      <div className="own-profile-tools">
        <button ref={editButton} className="button subtle-button" disabled={!online || nameBusy} onClick={() => { setDraftName(currentName); setNameError(''); setNameMessage(''); setEditing(true) }}>
          <PencilLine size={15}/>Edit name
        </button>
        <button className="button subtle-button" onClick={cartoon.available ? cartoon.openStudio : onSettings}><Palette size={15}/>Appearance</button>
      </div>
    </header>
    {editing && <form className="profile-name-form" onSubmit={event => void saveName(event)}><div><label htmlFor={`${sectionId}-name`}>Display name</label><input id={`${sectionId}-name`} value={draftName} autoFocus maxLength={80} required disabled={nameBusy} aria-invalid={Boolean(nameError)} aria-describedby={`${sectionId}-name-help${nameError ? ` ${sectionId}-name-error` : ''}`} onChange={event => { setDraftName(event.target.value); setNameError('') }} onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); cancelEdit() } }}/><small id={`${sectionId}-name-help`}>This name appears on your profile and leaderboards.</small>{nameError && <p id={`${sectionId}-name-error`} className="learner-follow-error" role="alert">{nameError}</p>}</div><div className="profile-name-actions"><button type="button" className="button subtle-button" disabled={nameBusy} onClick={cancelEdit}>Cancel</button><button type="submit" className="button primary" disabled={!online || nameBusy}>{nameBusy ? 'Saving…' : 'Save name'}</button></div></form>}
    {nameMessage && <p className="learner-follow-success" role="status">{nameMessage}</p>}
    {!online ? <p>Connect to edit your name and view your connections.</p> : <>
    {error && <div role="alert"><p>{error}</p><button className="button subtle-button" onClick={() => setRevision(value => value + 1)}>Try again</button></div>}
    {loading && !data ? <p role="status">Loading your learner profile…</p> : data && <>
    {compact && <div className="adv-identity-stats"><div><Zap className="cp-xp-icon" size={18}/><span><b>{data.xp === null ? '—' : (data.xp ?? 0).toLocaleString()}</b><small>XP</small></span></div>{(['followers','following'] as const).map(kind => <button type="button" id={`${sectionId}-${kind}-open`} key={kind} aria-expanded={connectionsOpen && view === kind} aria-controls={`${sectionId}-community`} onClick={() => { setView(kind); setConnectionsOpen(true) }}><span><b>{((kind === 'followers' ? data.followers_count : data.following_count) ?? 0).toLocaleString()}</b><small>{kind === 'followers' ? 'followers' : 'following'}</small></span><ChevronRight size={14}/></button>)}<button type="button" className="adv-manage-connections" aria-expanded={connectionsOpen} aria-controls={`${sectionId}-community`} onClick={() => setConnectionsOpen(value => !value)}><Users size={16}/>{connectionsOpen ? 'Hide connections' : 'Manage connections'}{requests.items.length > 0 && <i>{requests.items.length}</i>}</button></div>}
    <div id={`${sectionId}-community`} hidden={!connectionsOpen} className="adv-connections-expand">
    <div className="profile-community-grid">
    <OwnConnectionsList key={view} kind={view} online={online} refresh={revision} onOpen={onOpen} id={sectionId}/>
    <aside className="profile-follow-requests"><div className="profile-requests-heading"><h3>Follow requests</h3><span>{requests.items.length}</span></div>{requests.items.length ? requests.items.map(person => <button key={person.profile_key} className="learner-request-row" onClick={() => onOpen(person.profile_key)}><span className="learner-request-avatar" aria-hidden="true">{initials(person.display_name)}</span><b>{person.display_name}</b><span>View request</span></button>) : <div className="profile-requests-empty"><UserPlus size={22} aria-hidden="true"/><p>No pending follow requests.</p></div>}
    {(offset > 0 || requests.next_offset !== null) && <div className="learner-request-pages"><button className="button subtle-button" disabled={!offset} onClick={() => setOffset(value => Math.max(0, value - 20))}>Previous</button><button className="button subtle-button" disabled={requests.next_offset === null} onClick={() => requests.next_offset !== null && setOffset(requests.next_offset)}>Next</button></div>}
    </aside></div></div>
    </>}
  </>}</section>
}

export function OwnConnectionStats({ profile, view, onChange, id, label = 'Your connections' }: { profile: Profile; view: ConnectionKind; onChange: (kind: ConnectionKind) => void; id: string; label?: string }) {
  const kinds: ConnectionKind[] = ['followers', 'following']
  return <div className="learner-public-stats learner-own-stats">{profile.can_view_profile && <div className="learner-coin-stat"><span className="profile-stat-icon" aria-hidden="true"><Zap className="cp-xp-icon" size={22}/></span><span className="profile-stat-copy"><strong>{(profile.xp ?? 0).toLocaleString()}</strong><span>XP</span></span></div>}
    <div className="learner-connection-tabs" role="tablist" aria-label={label}>{kinds.map((kind, index) => <button key={kind} id={`${id}-${kind}-tab`} type="button" role="tab" aria-selected={view === kind} aria-controls={`${id}-connections`} tabIndex={view === kind ? 0 : -1} onClick={() => onChange(kind)} onKeyDown={event => {
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
      event.preventDefault()
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? 1 : (index + 1) % 2
      onChange(kinds[next]); event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus()
    }}><span className="profile-stat-icon" aria-hidden="true">{kind === 'followers' ? <Users size={21}/> : <UserCheck size={21}/>}</span><span className="profile-stat-copy"><strong>{((kind === 'followers' ? profile.followers_count : profile.following_count) ?? 0).toLocaleString()}</strong><span>{kind === 'followers' ? 'Followers' : 'Following'}</span></span><ChevronRight size={15} aria-hidden="true"/></button>)}</div>
  </div>
}

export function OwnConnectionRows({ items, busyKey, onOpen, onUnfollow }: { items: LearnerConnection[]; busyKey: string; onOpen: (key: string) => void; onUnfollow: (person: LearnerConnection) => void }) {
  return <ul className="learner-connections-list">{items.map(person => <li key={person.profile_key}><button className="learner-connection-person" onClick={() => onOpen(person.profile_key)} aria-label={`View ${person.display_name} profile`}><span className="learner-request-avatar" aria-hidden="true">{initials(person.display_name)}</span><span><b>{person.display_name}</b><small>{person.follows_you ? 'Follows you' : 'View profile'}</small></span><ChevronRight size={16} aria-hidden="true"/></button>
    {person.relationship === 'accepted' && <button className="button subtle-button" disabled={Boolean(busyKey)} onClick={() => onUnfollow(person)} aria-label={`Unfollow ${person.display_name}`}>{busyKey === person.profile_key ? 'Unfollowing…' : 'Unfollow'}</button>}
  </li>)}</ul>
}

function OwnConnectionsList({ kind, online, refresh, onOpen, id, profileKey = 'me' }: { kind: ConnectionKind; online: boolean; refresh: number; onOpen: (key: string) => void; id: string; profileKey?: string }) {
  const [data, setData] = useState<OwnConnections | null>(null), [offset, setOffset] = useState(0)
  const [loading, setLoading] = useState(true), [error, setError] = useState(''), [message, setMessage] = useState('')
  const [revision, setRevision] = useState(0), [busyKey, setBusyKey] = useState('')
  const working = useRef(false)
  useEffect(() => {
    if (!online) return
    const controller = new AbortController()
    setLoading(true); setError('')
    const request = profileKey === 'me' ? learnerProfileApi.connections(kind, offset, controller.signal) : learnerProfileApi.profileConnections(profileKey, kind, offset, controller.signal)
    void request.then(value => {
      if (controller.signal.aborted) return
      if (!value.items.length && offset > 0) { setOffset(value => Math.max(0, value - 20)); return }
      setData(value)
    }).catch(reason => { if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : `Could not load ${kind}.`) })
      .finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [kind, profileKey, offset, online, refresh, revision])
  const unfollow = async (person: LearnerConnection) => {
    if (!online || working.current) return
    working.current = true; setBusyKey(person.profile_key); setMessage(''); setError('')
    try {
      await learnerProfileApi.unfollow(person.profile_key)
      setMessage(`You are no longer following ${person.display_name}.`)
      followsChanged()
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not unfollow this learner.') }
    finally { working.current = false; setBusyKey('') }
  }
  return <section id={`${id}-connections`} role="tabpanel" aria-labelledby={`${id}-${kind}-tab`} className="learner-connections-panel" aria-busy={loading} tabIndex={0}>
    <h3>{profileKey === 'me' ? kind === 'followers' ? 'Your followers' : 'People you follow' : kind === 'followers' ? 'Followers' : 'Following'}</h3>
    {message && <p className="learner-follow-success" role="status">{message}</p>}
    {error && <div className="learner-follow-error" role="alert"><p>{error}</p><button className="button subtle-button" onClick={() => setRevision(value => value + 1)}>Try again</button></div>}
    {loading ? <p role="status">Loading {kind}…</p> : !error && data && (data.items.length ? <OwnConnectionRows items={data.items} busyKey={busyKey} onOpen={onOpen} onUnfollow={person => void unfollow(person)}/> : <p>{kind === 'followers' ? 'No followers yet. Accepted follow requests will appear here.' : profileKey === 'me' ? 'You aren’t following anyone yet.' : 'Not following anyone yet.'}</p>)}
    {data && !error && (offset > 0 || data.next_offset !== null) && <div className="learner-request-pages"><button className="button subtle-button" disabled={!offset || loading || Boolean(busyKey)} onClick={() => setOffset(value => Math.max(0, value - 20))}>Previous</button><span>Page {Math.floor(offset / 20) + 1}</span><button className="button subtle-button" disabled={data.next_offset === null || loading || Boolean(busyKey)} onClick={() => data.next_offset !== null && setOffset(data.next_offset)}>Next</button></div>}
  </section>
}
