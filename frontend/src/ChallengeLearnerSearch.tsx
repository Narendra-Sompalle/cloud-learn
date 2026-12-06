import { useEffect, useId, useRef, useState } from 'react'
import { Check, ChevronRight, LoaderCircle, Search, X } from 'lucide-react'
import { type ChallengePerson } from './challengeApi'
import { scheduleLearnerSuggestions } from './challengeSuggestions'
import './challenge-search.css'

function Initials({ name }: { name: string }) {
  const initials = name.trim().split(/\s+/).slice(0, 2).map(part => part[0] ?? '').join('').toUpperCase()
  return <span className="challenge-person-avatar" aria-hidden="true">{initials || '?'}</span>
}

export function MatchingName({ name, query }: { name: string; query: string }) {
  const search = query.trim()
  const position = search ? name.toLocaleLowerCase().indexOf(search.toLocaleLowerCase()) : -1
  return position < 0 ? <>{name}</> : <>{name.slice(0, position)}<mark>{name.slice(position, position + search.length)}</mark>{name.slice(position + search.length)}</>
}

export function LearnerSuggestions({ people, highlight = -1, query = '', listId = 'learner-suggestions', onSelect, onHighlight }: {
  people: ChallengePerson[]; highlight?: number; query?: string; listId?: string;
  onSelect: (person: ChallengePerson) => void; onHighlight?: (index: number) => void
}) {
  return <div id={listId} role="listbox" aria-label="Learner suggestions" className="challenge-suggestions">{people.map((person, index) =>
    <button type="button" role="option" id={`${listId}-${index}`} aria-selected={highlight === index}
      className={`challenge-person ${highlight === index ? 'selected' : ''}`} key={person.selection_token}
      onMouseEnter={() => onHighlight?.(index)} onMouseDown={event => event.preventDefault()} onClick={() => onSelect(person)}>
      <Initials name={person.display_name}/><span className="challenge-person-copy"><b><MatchingName name={person.display_name} query={query}/></b>{person.match_label && <small>Course label {person.match_label}</small>}</span><ChevronRight className="challenge-person-arrow" size={17} aria-hidden="true"/>
    </button>)}</div>
}

export default function ChallengeLearnerSearch({ courseId, online, selected, onSelect }: {
  courseId: string; online: boolean; selected: ChallengePerson | null; onSelect: (person: ChallengePerson | null) => void
}) {
  const listId = useId()
  const root = useRef<HTMLElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const [query, setQuery] = useState(selected?.display_name ?? '')
  const [people, setPeople] = useState<ChallengePerson[]>([])
  const [loading, setLoading] = useState(false)
  const [searched, setSearched] = useState(false)
  const [error, setError] = useState('')
  const [highlight, setHighlight] = useState(-1)
  const [expanded, setExpanded] = useState(false)
  useEffect(() => { if (selected) { setQuery(selected.display_name); setExpanded(false) } }, [selected?.selection_token, selected?.display_name])
  useEffect(() => {
    const outside = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) setExpanded(false) }
    document.addEventListener('pointerdown', outside)
    return () => document.removeEventListener('pointerdown', outside)
  }, [])
  useEffect(() => {
    setPeople([]); setHighlight(-1); setSearched(false); setError(''); setLoading(false)
    if (!courseId || !online || !expanded || query.trim().length < 2) return
    setLoading(true)
    return scheduleLearnerSuggestions(courseId, query, {
      results: items => { setPeople(items); setSearched(true); setHighlight(items.length ? 0 : -1) },
      error: reason => setError(reason instanceof Error ? reason.message : 'Suggestions could not be loaded. Keep typing to try again.'),
      settled: () => setLoading(false),
    })
  }, [courseId, query, online, selected, expanded])
  const choose = (person: ChallengePerson) => { setQuery(person.display_name); setPeople([]); setExpanded(false); setSearched(false); onSelect(person) }
  const clear = () => { onSelect(null); setQuery(''); setPeople([]); setExpanded(true); setSearched(false); input.current?.focus() }
  const showList = expanded && people.length > 0
  return <section className="challenge-name-search" ref={root} onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setExpanded(false) }}>
      <label className="challenge-form-label challenge-search-label">Find an opponent by name
        <div className={`challenge-search-input ${showList ? 'has-suggestions' : ''} ${selected ? 'is-selected' : ''}`}><Search size={18} aria-hidden="true"/>
          <input ref={input} role="combobox" aria-autocomplete="list" aria-controls={showList ? listId : undefined} aria-expanded={showList}
            aria-activedescendant={showList && highlight >= 0 && people[highlight] ? `${listId}-${highlight}` : undefined}
            disabled={!courseId || !online} maxLength={80} value={query} autoComplete="off" spellCheck={false} placeholder="Start typing a learner’s name…"
            onFocus={() => setExpanded(true)} onClick={() => setExpanded(true)} onChange={event => { onSelect(null); setQuery(event.target.value); setExpanded(true) }} onKeyDown={event => {
              if (event.key === 'ArrowDown' && query.trim().length >= 2) { event.preventDefault(); setExpanded(true); if (people.length) setHighlight(value => (value + 1) % people.length) }
              if (event.key === 'ArrowUp' && people.length) { event.preventDefault(); setHighlight(value => (value <= 0 ? people.length : value) - 1) }
              if (event.key === 'Enter' && showList && highlight >= 0 && people[highlight]) { event.preventDefault(); choose(people[highlight]) }
              if (event.key === 'Escape') { setExpanded(false); setHighlight(-1) }
            }}/>
          {selected && <Check size={17} className="challenge-selected-check" aria-hidden="true"/>}
          {loading ? <LoaderCircle size={17} className="challenge-search-spinner" aria-label="Searching learners"/> : query && <button type="button" aria-label="Clear learner search" className="challenge-search-clear" onClick={clear}><X size={16}/></button>}
        </div>
      </label>
    {selected && <span className="challenge-search-announcement" role="status">Opponent selected: {selected.display_name}</span>}
    {selected?.match_label && <small className="challenge-selection-label">Course label {selected.match_label}</small>}
    {showList && <LearnerSuggestions people={people} highlight={highlight} query={query} listId={listId} onSelect={choose} onHighlight={setHighlight}/>}
    {!courseId && <p className="feature-note">Select a course before searching for an opponent.</p>}
    {courseId && !selected && query.trim().length < 2 && <p className="feature-note">Type at least two letters to see learners studying this course.</p>}
    <div aria-live="polite">{loading && <span className="challenge-search-status" role="status">Finding learners…</span>}{error && <p className="feature-error" role="alert">{error}</p>}{expanded && searched && people.length === 0 && <p className="feature-note">No learners in this course match your search.</p>}</div>
  </section>
}
