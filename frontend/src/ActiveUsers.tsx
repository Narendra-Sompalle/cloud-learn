import { useEffect, useRef, useState } from 'react'
import { ArrowRight, BookOpen, Clock3, Send, Trophy, Zap } from 'lucide-react'
import ChallengeCourseSelector from './ChallengeCourseSelector'
import ChallengeLearnerCatalog from './ChallengeLearnerCatalog'
import type { ActiveChallengeUsers, Challenge, ChallengeCourse, ChallengePerson } from './challengeApi'
import { activeDuelApi } from './activeDuelApi'
import { ActiveDuelPlayPanel, ActiveDuelReview } from './ActiveDuelPanels'
import type { QuestionResponse } from './PracticeTest'
import { coinsChanged } from './coinApi'
import './quiz-challenges.css'

export default function ActiveUsers({ learnerId, online, openChallengeId = '', onOpenHandled, onStudyCourse }: {
  learnerId: string; online: boolean; openChallengeId?: string; onOpenHandled?: () => void; onStudyCourse?: (courseId: string) => void
}) {
  const [courses, setCourses] = useState<ChallengeCourse[]>([])
  const [courseId, setCourseId] = useState('')
  const [roster, setRoster] = useState<ActiveChallengeUsers | null>(null)
  const [recipient, setRecipient] = useState<ChallengePerson | null>(null)
  const [activeId, setActiveId] = useState('')
  const [active, setActive] = useState<Challenge | null>(null)
  const [error, setError] = useState('')
  const [working, setWorking] = useState(false)
  const [refresh, setRefresh] = useState(0)
  const [answer, setAnswer] = useState<QuestionResponse | undefined>()
  const [secondsLeft, setSecondsLeft] = useState(10)
  const sendRequest = useRef<{ key: string; id: string } | null>(null)
  const draftWrites = useRef<Promise<void>>(Promise.resolve())

  useEffect(() => {
    if (!online) return
    let live = true
    void activeDuelApi.courses().then(value => { if (live) setCourses(value) }).catch(reason => { if (live) setError(reason instanceof Error ? reason.message : 'Could not load courses.') })
    return () => { live = false }
  }, [learnerId, online])

  useEffect(() => {
    if (!activeId) { setActive(null); return }
    if (!online) return
    let live = true
    const load = async () => {
      try { const value = await activeDuelApi.get(activeId); if (live) { setActive(value); setError(''); if (value.results && !active?.results) coinsChanged() } }
      catch (reason) { if (live) setError(reason instanceof Error ? reason.message : 'Could not open this match.') }
    }
    void load()
    const timer = window.setInterval(() => { void load() }, active?.status === 'accepted' ? 1000 : active?.status === 'pending' && active.direction === 'sent' ? 1000 : 5000)
    return () => { live = false; window.clearInterval(timer) }
  }, [activeId, active?.status, online, refresh])

  useEffect(() => {
    if (!openChallengeId) return
    setActiveId(openChallengeId); setError(''); onOpenHandled?.()
  }, [openChallengeId, onOpenHandled])

  useEffect(() => {
    const deadline = active?.question_deadline_at ? new Date(active.question_deadline_at).getTime() : 0
    const tick = () => setSecondsLeft(deadline ? Math.max(0, Math.ceil((deadline - Date.now()) / 1000)) : 10)
    tick()
    const timer = window.setInterval(tick, 250)
    return () => window.clearInterval(timer)
  }, [active?.question_deadline_at, active?.current_question])

  useEffect(() => { setAnswer(undefined) }, [active?.id, active?.current_question])

  useEffect(() => {
    if (active?.status !== 'accepted') return
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = previous }
  }, [active?.status])

  const act = async (action: () => Promise<void>) => {
    if (working || !online) return
    setWorking(true); setError('')
    try { await action(); coinsChanged() }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not complete this action.') }
    finally { setWorking(false); setRefresh(value => value + 1) }
  }
  const send = () => {
    if (!courseId || !recipient) return
    const key = `${courseId}:${recipient.selection_key ?? recipient.selection_token}`
    if (sendRequest.current?.key !== key) sendRequest.current = { key, id: crypto.randomUUID() }
    const requestId = sendRequest.current.id
    void act(async () => { const value = await activeDuelApi.create(courseId, recipient, requestId); sendRequest.current = null; setRecipient(null); setActive(value); setActiveId(value.id) })
  }
  const submit = () => {
    const question = active?.questions?.[0]
    if (!active || !question || answer == null) return
    void act(async () => { await draftWrites.current; setActive(await activeDuelApi.answer(active.id, question.id, answer)); setAnswer(undefined); window.dispatchEvent(new Event('cloudpath:challenge-updated')) })
  }
  const saveAnswerDraft = (value: QuestionResponse) => {
    setAnswer(value)
    const question = active?.questions?.[0]
    if (!active || !question || !online) return
    draftWrites.current = draftWrites.current.catch(() => undefined).then(async () => {
      await activeDuelApi.saveDraft(active.id, question.id, value)
    }).catch(reason => { setError(reason instanceof Error ? reason.message : 'Could not save your selected answer.') })
  }
  const leave = () => { setActiveId(''); setActive(null); setAnswer(undefined); setRefresh(value => value + 1) }
  const fullscreen = active?.active_duel === true && active.status === 'accepted'

  return <section className="quiz-challenges active-users-page" aria-label="Active Users">
    {!online && <p className="challenge-message" role="status">Active User matches need an internet connection.</p>}
    {error && <p className="feature-error" role="alert">{error}</p>}
    {!activeId && <section className="challenge-panel challenge-create"><div className="challenge-card-heading"><h2>Find your next live match</h2><div className="challenge-mode-facts"><span className="challenge-mode-fact"><Clock3 size={14} aria-hidden="true"/>10s per question</span><span className="challenge-mode-fact">30s to accept</span></div></div>
      <ChallengeLearnerCatalog filters={<ChallengeCourseSelector allowAll courses={courses} value={courseId} disabled={!online || working} onChange={id => { setCourseId(id); setRecipient(null); setRoster(null) }}/>} courseId={courseId} online={online} activeOnly disabled={working} selected={recipient} onSelect={setRecipient} onCourseSelect={(id, person) => { setCourseId(id); setRecipient(person) }} onResult={setRoster}/>
      {roster && roster.available_xp < 5 && <aside className="challenge-xp-gate" role="status"><span className="challenge-xp-gate-icon"><Zap size={22}/></span><div className="challenge-xp-gate-copy"><b>Earn XP to challenge</b><p>You have {roster.available_xp} XP. You need at least 5 available XP to play.</p></div><button className="button primary" type="button" disabled={!onStudyCourse || !courseId} onClick={() => onStudyCourse?.(courseId)}><BookOpen size={16}/>Study course<ArrowRight size={15}/></button></aside>}
      <div className={`challenge-compose${recipient ? ' is-ready' : ' is-idle'}`}><span className="challenge-entry-meta"><Zap size={15} aria-hidden="true"/><span><b>5 XP minimum</b><small>5 XP per question</small></span></span>{recipient && <button className="button primary" type="button" disabled={!online || working || !roster?.can_challenge} onClick={send}><Send size={15}/>{working ? 'Sending…' : 'Send challenge'}</button>}</div>
    </section>}
    {activeId && <div className={`active-duel-view${fullscreen ? ' is-fullscreen' : ''}`} role={fullscreen ? 'dialog' : undefined} aria-modal={fullscreen || undefined} aria-label={fullscreen ? 'Active users match' : undefined}>
      <div className="duel-room-toolbar"><div><b>{fullscreen ? 'Live match' : 'Active Users match'}</b>{active && <span> · {active.opponent.display_name}{active.status === 'accepted' ? ` · Question ${(active.current_question ?? 0) + 1} of ${active.question_count}` : ''}</span>}</div><button className="button subtle-button" type="button" disabled={working} onClick={leave}>{fullscreen ? 'Exit match' : 'Back to active users'}</button></div>
      {!active && <p role="status">Loading match…</p>}
      {active?.status === 'pending' && (active.direction === 'received' ? <div className="challenge-actions"><p>{active.opponent.display_name} challenged you.</p><button className="button primary" disabled={working || !online} onClick={() => void act(async () => setActive(await activeDuelApi.decide(active.id, 'accept')))}>Accept challenge</button><button className="button subtle-button" disabled={working || !online} onClick={() => void act(async () => { await activeDuelApi.decide(active.id, 'decline'); leave() })}>Decline</button></div> : <p className="challenge-message">Waiting for {active.opponent.display_name} to accept. Invitation expires in 30 seconds.</p>)}
      {active?.status === 'accepted' && active.active_duel && (active.waiting_for_opponent ? <p className="challenge-message duel-ready-wait" role="status">Challenge accepted. Waiting for {active.opponent.display_name} to join. The 10-second timer will start when both players are ready.</p> : <ActiveDuelPlayPanel challenge={active} secondsLeft={secondsLeft} response={answer} onAnswer={saveAnswerDraft} onSubmit={submit} working={working} online={online}/>)}
      {active?.results && <><div className="challenge-score"><Trophy size={22}/><h2>{active.results.outcome === 'tie' ? 'It’s a tie' : active.results.outcome === 'won' ? 'You won' : active.results.outcome === 'unfinished' ? 'Match expired' : 'Match complete'}</h2><p>You: {active.results.my_score}/{active.question_count} · {active.opponent.display_name}: {active.results.opponent_score}/{active.question_count}</p></div><h2>Your answers</h2>{active.review?.map((question, index) => <ActiveDuelReview key={question.id} question={question} questionNumber={index + 1}/>)}<button className="button primary" onClick={leave}>Done</button></>}
      {active && ['declined', 'expired'].includes(active.status) && !active.results && <p className="challenge-message">This invitation {active.status}.</p>}
    </div>}
  </section>
}
