import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowRight, BookOpen, Check, Search, Users, X } from 'lucide-react'
import { AdventureDialog } from './adventure/ui'
import { challengeApi, QUIZ_CHALLENGE_STAKE, type ActiveChallengeUsers, type ChallengePerson } from './challengeApi'
import { activeDuelApi } from './activeDuelApi'
import LearnerAvatar from './LearnerAvatar'

export default function ChallengeLearnerCatalog({ courseId, online, activeOnly = false, disabled = false, selected, onSelect, onCourseSelect, onResult, filters }: {
  courseId: string
  online: boolean
  activeOnly?: boolean
  disabled?: boolean
  selected: ChallengePerson | null
  onSelect: (person: ChallengePerson | null) => void
  onCourseSelect: (courseId: string, person: ChallengePerson) => void
  onResult?: (result: ActiveChallengeUsers) => void
  filters?: ReactNode
}) {
  const [query, setQuery] = useState('')
  const [snapshot, setSnapshot] = useState<{ scope: string; value: ActiveChallengeUsers; clockOffset: number } | null>(null)
  const [error, setError] = useState('')
  const [revision, setRevision] = useState(0)
  const [limit, setLimit] = useState(100)
  const [now, setNow] = useState(Date.now)
  const [choosing, setChoosing] = useState<ChallengePerson | null>(null)
  const [chosenCourse, setChosenCourse] = useState('')
  const scope = `${activeOnly}:${courseId}:${query.trim()}`
  const current = useRef({ selected, onSelect, onResult })
  current.current = { selected, onSelect, onResult }
  const data = snapshot?.scope === scope ? snapshot.value : null
  const clock = now + (snapshot?.clockOffset ?? 0)
  const users = (data?.users ?? []).filter(person => !activeOnly || person.last_seen_at && clock - Date.parse(person.last_seen_at) <= 60_000)

  useEffect(() => {
    if (!online) return
    let live = true, pending = false
    let controller: AbortController | null = null
    const load = async () => {
      if (pending) return
      pending = true
      controller = new AbortController()
      try {
        const value = activeOnly
          ? await activeDuelApi.recommendations(courseId, query, controller.signal)
          : await challengeApi.recommendations(courseId, query, controller.signal, limit)
        if (!live) return
        const observed = Date.parse(value.observed_at ?? '')
        setSnapshot({ scope, value, clockOffset: Number.isFinite(observed) ? observed - Date.now() : 0 })
        setNow(Date.now()); setError('')
        current.current.onResult?.(value)
        const selected = current.current.selected
        if (selected?.selection_key) {
          const fresh = value.users.find(person => person.selection_key === selected.selection_key)
          const course = fresh?.shared_courses?.find(course => course.id === courseId)
          if (fresh && course) current.current.onSelect({ ...fresh, selection_token: course.selection_token })
        }
      } catch (reason) {
        if (live && !controller.signal.aborted) setError(reason instanceof Error ? reason.message : 'Could not load learners.')
      } finally { pending = false }
    }
    const initial = window.setTimeout(() => { void load() }, query.trim() ? 250 : 0)
    const interval = window.setInterval(() => { void load() }, 10_000)
    return () => { live = false; controller?.abort(); window.clearTimeout(initial); window.clearInterval(interval) }
  }, [scope, online, revision, limit])

  useEffect(() => { setLimit(100) }, [courseId])

  useEffect(() => {
    if (!activeOnly || !online) return
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [activeOnly, online])

  useEffect(() => {
    if (activeOnly && selected?.last_seen_at && clock - Date.parse(selected.last_seen_at) > 60_000) {
      current.current.onSelect(null)
      setError('This learner is unavailable. Choose another active learner.')
    }
  }, [activeOnly, clock, selected?.last_seen_at])

  const choose = (person: ChallengePerson) => {
    if (courseId) {
      const course = person.shared_courses?.find(course => course.id === courseId)
      if (course) onSelect({ ...person, selection_token: course.selection_token })
    } else {
      setChoosing(person)
      setChosenCourse(person.shared_courses?.length === 1 ? person.shared_courses[0].id : '')
    }
  }
  const confirmCourse = () => {
    const fresh = users.find(person => person.selection_key === choosing?.selection_key)
    const course = fresh?.shared_courses?.find(course => course.id === chosenCourse)
    if (!fresh || !course) { setChoosing(null); setError('This learner is unavailable. Refresh the recommendations and try again.'); return }
    onCourseSelect(course.id, { ...fresh, selection_token: course.selection_token })
    setChoosing(null)
  }
  return <section className="challenge-catalog" aria-label={activeOnly ? 'Active learner recommendations' : 'Recommended learners'}>
    <div className="challenge-catalog-layout">
    <div className="challenge-catalog-toolbar">
      {filters}
      <label className="challenge-catalog-search-field"><span>Search learners</span><span className="challenge-catalog-search"><Search size={17} aria-hidden="true"/><input type="search" aria-label="Find a learner by name" placeholder="Search by name" maxLength={80} value={query} disabled={!online || disabled} onChange={event => { setQuery(event.target.value); setLimit(100); setError(''); onSelect(null) }}/></span></label>
    </div>
    <div className="challenge-catalog-results">
    <div className="challenge-catalog-heading"><h3>{activeOnly ? 'Online in your courses' : 'Recommended for you'}</h3>{data && online && !error && <span className="challenge-catalog-count">{users.length} {activeOnly ? 'online' : users.length === 1 ? 'learner' : 'learners'}</span>}</div>
    {error && <p className="feature-error" role="alert">{error}<button className="text-link" type="button" onClick={() => setRevision(value => value + 1)}>Try again</button></p>}
    {!online ? <p className="feature-note">Connect to see recommended learners.</p> : !data && !error ? <div className="challenge-catalog-skeleton" role="status"><span className="sr-only">Finding learners in your courses…</span><i/><i/><i/></div> : !users.length && !error ? <div className="challenge-empty-state"><span className="challenge-empty-icon" aria-hidden="true"><Users size={25}/></span><h3>{query.trim() ? 'No matching learners' : activeOnly ? 'No learners available right now' : 'No shared-course learners yet'}</h3><p>{query.trim() ? 'Try another name or course.' : activeOnly ? 'Available learners appear here automatically.' : 'Learners in your current and completed courses will appear here.'}</p></div> : null}
    {data && !data.can_challenge && data.available_xp >= (activeOnly ? 5 : QUIZ_CHALLENGE_STAKE) && <p className="challenge-message" role="status">{data.challenge_block_reason}</p>}
    {selected && <div className="challenge-selected-learner" role="status"><Check size={16} aria-hidden="true"/><span><b>{selected.display_name}</b> selected</span><button type="button" disabled={disabled} aria-label="Clear selected learner" onClick={() => onSelect(null)}><X size={16}/></button></div>}
      <ul className="challenge-catalog-grid">{users.map(person => {
      const isSelected = !!person.selection_key && person.selection_key === selected?.selection_key
      const sharedCourses = person.shared_courses ?? []
      const avatarTone = [...person.display_name].reduce((total, letter) => total + letter.charCodeAt(0), 0) % 4
      return <li key={person.selection_key} className={`challenge-catalog-person${isSelected ? ' selected' : ''}`}>
        <div className="challenge-person-card-heading"><LearnerAvatar name={person.display_name} imageUrl={person.avatar_url} className={`challenge-learner-avatar avatar-tone-${avatarTone}`}/><div className="challenge-catalog-person-copy"><b>{person.display_name}</b><span className={`challenge-person-presence ${person.status === 'active' ? 'is-online' : ''}`}><i aria-hidden="true"/>{person.status === 'active' ? 'Online' : 'Offline'}</span><span className="challenge-person-card-context"><span title={sharedCourses.map(course => course.name).join(', ')}>{sharedCourses.length} shared {sharedCourses.length === 1 ? 'course' : 'courses'}</span>{person.challenge_eligible === false && <small>Needs {person.required_xp ?? QUIZ_CHALLENGE_STAKE} available XP to challenge</small>}{person.match_label && <small>Course label {person.match_label}</small>}</span></div></div>
        <div className="challenge-person-card-footer"><span className="challenge-person-xp" title="Earned learning XP" aria-label={typeof person.xp === 'number' ? `${person.xp.toLocaleString()} earned XP` : 'XP unavailable'}>{typeof person.xp === 'number' ? person.xp.toLocaleString() : '—'}<span> XP</span></span><button type="button" className="challenge-card-action" aria-label={`Challenge ${person.display_name}`} aria-pressed={isSelected} disabled={disabled || !online || !data?.can_challenge || person.challenge_eligible === false} onClick={() => choose(person)}>{isSelected ? 'Selected' : person.challenge_eligible === false ? 'Unavailable' : 'Challenge'}{isSelected ? <Check size={14} aria-hidden="true"/> : <ArrowRight size={14} aria-hidden="true"/>}</button></div>
      </li>
    })}</ul>
    {!activeOnly && data?.has_more && limit < 500 && <button type="button" className="challenge-history-more" disabled={!online || disabled} onClick={() => setLimit(value => Math.min(500, value + 100))}>Show more learners<ArrowRight size={15}/></button>}
    </div>
    </div>
    {choosing && <AdventureDialog title="Choose a challenge course" className="challenge-course-dialog" onClose={() => setChoosing(null)}>
      <span className="challenge-card-icon" aria-hidden="true"><BookOpen size={21}/></span><h2>Choose a course</h2><p>Challenge <b>{choosing.display_name}</b> in a course you share.</p>
      <fieldset className="challenge-shared-courses"><legend>Shared courses</legend>{choosing.shared_courses?.map(course => <label key={course.id} className={chosenCourse === course.id ? 'selected' : ''}><input type="radio" name="challenge-shared-course" value={course.id} checked={chosenCourse === course.id} onChange={() => setChosenCourse(course.id)}/><span><b>{course.name}</b>{course.status === 'completed' && <small>Completed</small>}</span></label>)}</fieldset>
      <div className="challenge-course-dialog-actions"><button className="button subtle-button" type="button" onClick={() => setChoosing(null)}>Cancel</button><button className="button primary" type="button" disabled={!chosenCourse} onClick={confirmCourse}>Use this course<ArrowRight size={15}/></button></div>
    </AdventureDialog>}
  </section>
}
