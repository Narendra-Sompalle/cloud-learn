import { isInlineDropdown } from './questionBank'
import { motion } from 'framer-motion'
import { ArrowRight, BookOpen, History, Zap } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, RefreshCw, Send, ShieldBan, Trophy } from 'lucide-react'
import { challengeApi, QUIZ_CHALLENGE_STAKE, type Challenge, type ChallengePerson, type ChallengeBank, type ChallengeQuestion, type ChallengeCourse, type ChallengeBlock, type ChallengeReview } from './challengeApi'
import { PracticeQuestionRenderer, ReviewAnswerDisplay, ExamPrompt, type QuestionResponse } from './PracticeTest'
import { normalizeChallengeQuestion } from './challengeQuestion'
import ChallengeAIExplanation from './ChallengeAIExplanation'
import ChallengeLearnerCatalog from './ChallengeLearnerCatalog'
import { coinApi, coinsChanged } from './coinApi'
import ChallengeCourseSelector from './ChallengeCourseSelector'
import { AdventureDialog } from './adventure/ui'
export { default as ChallengeCourseSelector } from './ChallengeCourseSelector'
import './quiz-challenges.css'

const dateTime = (value: string) => new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value))
export const invitationTimeLeft = (seconds: number) => seconds >= 3600 ? `${Math.floor(seconds / 3600)}h ${Math.floor(seconds % 3600 / 60)}m` : seconds >= 60 ? `${Math.floor(seconds / 60)}m` : `${Math.max(0, seconds)}s`
const statusLabel = (row: Challenge) => row.status === 'draft' ? 'Your turn · Not sent' : row.status === 'pending' && row.direction === 'sent' && !row.my_submitted ? 'Your turn · Answer first' : row.status === 'accepted' ? row.my_submitted ? 'Answers submitted' : 'Accepted · Ready to answer' : row.status[0].toUpperCase() + row.status.slice(1)
export const canAnswerChallenge = (challenge: Challenge) =>
  !challenge.my_submitted &&
  (challenge.status === 'draft' ||
    challenge.status === 'accepted' ||
    (challenge.status === 'pending' &&
      challenge.direction === 'sent' &&
      !challenge.challenger_first))
export function ChallengeDetailHeader({ challenge, working, online, onRefresh }: {
  challenge: Challenge; working: boolean; online: boolean; onRefresh: () => void
}) {
  const answering = canAnswerChallenge(challenge) && !!challenge.questions?.length
  return <div className="challenge-heading"><div><span className={`challenge-status ${challenge.status}`}>{statusLabel(challenge)}</span><h2>{challenge.quiz_title}</h2><p>{challenge.course_name} · {challenge.question_count} questions · {challenge.direction === 'sent' ? challenge.status === 'draft' ? 'Preparing for' : 'Sent to' : 'From'} {challenge.opponent.display_name}</p></div>{answering ? <span className="challenge-timed-badge">15 seconds per question</span> : <button type="button" className="button subtle-button" disabled={working || !online} onClick={onRefresh}><RefreshCw size={15}/>Refresh</button>}</div>
}
export function ChallengePlayPanel({ challenge, questionIndex, answers, onQuestion, onAnswer, onSubmitAnswer, working, online }: {
  challenge: Challenge; questionIndex: number; onQuestion: (index: number) => void
  answers: Record<string, QuestionResponse>; onAnswer: (id: string, value: QuestionResponse) => void
  onSubmitAnswer: (answers?: Record<string, QuestionResponse>) => void
  working: boolean; online: boolean
}) {
  const questions = challenge.questions ?? []
  const totalQuestions = challenge.question_count || questions.length
  const [secondsLeft, setSecondsLeft] = useState(15)
  const answersRef = useRef(answers)
  const advanceLock = useRef(false)
  answersRef.current = answers
  const advance = () => {
    if (advanceLock.current || working || !online) return
    advanceLock.current = true
    if (questionIndex + 1 >= questions.length) onSubmitAnswer(answersRef.current)
    else onQuestion(questionIndex + 1)
  }
  const advanceRef = useRef(advance)
  advanceRef.current = advance
  useEffect(() => {
    if (!questions.length) return
    advanceLock.current = false
    const deadline = Date.now() + 15_000
    const tick = () => {
      const remaining = Math.max(0, Math.ceil((deadline - Date.now()) / 1000))
      setSecondsLeft(remaining)
      if (remaining === 0) advanceRef.current()
    }
    tick()
    const timer = window.setInterval(tick, 100)
    return () => window.clearInterval(timer)
  }, [challenge.id, questionIndex, questions.length])
  if (!questions.length) return <p className="feature-error" role="alert">Your questions could not be loaded. Use Refresh to try again.</p>
  const question = questions[questionIndex]
  return <AdventureDialog title={`Challenge question ${questionIndex + 1} of ${totalQuestions}`} onClose={() => {}} className="challenge-question-dialog">
    <section className="challenge-play" aria-label="Challenge question">
      <div className="challenge-question-navigation"><b>Question {questionIndex + 1} of {totalQuestions}</b><span className={`challenge-question-countdown${secondsLeft <= 5 ? ' is-urgent' : ''}`} role="timer" aria-live="off">00:{String(secondsLeft).padStart(2, '0')}</span></div>
      <div className="challenge-question-progress" aria-hidden="true"><span style={{ width: `${((questionIndex + 1) / totalQuestions) * 100}%` }}/></div>
      <fieldset className="challenge-question" key={question.id} disabled={working || !online}><legend>Question {questionIndex + 1} of {totalQuestions}</legend><ChallengeQuestionInput question={question} response={answers[question.id]} onChange={value => { answersRef.current = { ...answersRef.current, [question.id]: value }; onAnswer(question.id, value) }}/></fieldset>
      <div className="challenge-question-actions"><span>{secondsLeft > 0 ? 'Your selection is recorded when the timer ends.' : 'Moving to the next question…'}</span><button className="button primary" disabled={working || !online} onClick={advance}>{questionIndex + 1 === questions.length ? 'Finish challenge' : 'Next question'}<ArrowRight size={16}/></button></div>
    </section>
  </AdventureDialog>
}
export function ChallengeCoinResult({ xpStake }: { xpStake: Challenge['xp_stake'] }) {
  if (xpStake?.my_delta == null) return null
  const unit = 'XP'
  return <div className="challenge-message" role="status"><p>Your result: {xpStake.my_delta > 0 ? '+' : ''}{xpStake.my_delta} {unit} · {xpStake.status === 'released' ? 'Reservation closed' : 'Settled'}</p>
    {xpStake.my_earned != null && xpStake.my_lost != null && <p>{xpStake.my_earned} earned · {xpStake.my_lost} lost{xpStake.reserved_returned != null ? ` · ${xpStake.reserved_returned} reserved ${unit} released` : ''}</p>}
  </div>
}
export function ChallengeQuestionInput({ question: raw, response, onChange }: { question: ChallengeQuestion; response?: QuestionResponse; onChange: (value: QuestionResponse) => void }) {
  const question = normalizeChallengeQuestion(raw)
  return <div className="challenge-practice-question">
    {!question.question_html && <>{question.case_study && <aside className="exam-case-study"><b>Case study</b><p>{typeof question.case_study === 'string' ? question.case_study : question.case_study.content ?? question.case_study.body}</p></aside>}{question.image_url && question.question_type !== 'hotspot' && <img className="exam-question-image" src={question.image_url} alt="Question illustration"/>}{!isInlineDropdown(question) && <ExamPrompt prompt={question.prompt}/>} {question.prompt_bullets?.length ? <ul className="exam-prompt-bullets">{question.prompt_bullets.map((bullet, index) => <li key={index}>{bullet}</li>)}</ul> : null}{question.exam_instruction && <p>{question.exam_instruction}</p>}{question.exam_note && <p>{question.exam_note}</p>}</>}
    <PracticeQuestionRenderer question={question} response={response} onChange={onChange}/>
  </div>
}
export function ChallengeQuestionReview({ question, challengeId, aiEnabled = false, aiBlockMessage = 'Checking study help…', onAiUsageChanged }: { question: ChallengeReview; challengeId?: string; aiEnabled?: boolean; aiBlockMessage?: string; onAiUsageChanged?: () => void }) {
  const normalized = normalizeChallengeQuestion(question)
  const noChange = () => {}
  return <article className="challenge-review"><div className="challenge-review-prompt"><ExamPrompt prompt={normalized.prompt}/>{normalized.exam_instruction && <p>{normalized.exam_instruction}</p>}{normalized.exam_note && <p>{normalized.exam_note}</p>}{normalized.prompt_bullets?.length ? <ul>{normalized.prompt_bullets.map((bullet, index) => <li key={index}>{bullet}</li>)}</ul> : null}</div><p>{question.is_correct ? 'Correct' : 'Incorrect'}</p>
    {question.question_html ? <>{([['Your answer', question.my_answer], ['Correct answer', question.correct_response], ['Opponent’s answer', question.opponent_answer]] as const).map(([heading, value]) => <details key={heading} open={heading === 'Correct answer'}><summary>{heading}{value == null ? ' · Unanswered' : ''}</summary><form onSubmit={event => event.preventDefault()}><fieldset disabled><ChallengeQuestionInput question={question} response={value ?? undefined} onChange={noChange}/></fieldset></form></details>)}</> : <><ReviewAnswerDisplay question={normalized} value={question.my_answer} heading="Your answer"/><ReviewAnswerDisplay question={normalized} value={question.correct_response} heading="Correct answer"/><ReviewAnswerDisplay question={normalized} value={question.opponent_answer} heading="Opponent’s answer"/></>}
    {question.explanation && <div className="challenge-explanation"><b>Explanation</b><p>{question.explanation}</p></div>}{challengeId && <ChallengeAIExplanation challengeId={challengeId} questionId={question.id} enabled={aiEnabled} blockMessage={aiBlockMessage} onUsageChanged={onAiUsageChanged}/>}</article>
}

export default function QuizChallenges({ learnerId, online, openChallengeId = '', onOpenHandled, premiumAccess, aiEnabled = false, aiBlockMessage = 'Checking study help…', onAiUsageChanged, prefill, onPrefillHandled, onStudyCourse }: { learnerId: string; online: boolean; openChallengeId?: string; onOpenHandled?: () => void; premiumAccess?: boolean; aiEnabled?: boolean; aiBlockMessage?: string; onAiUsageChanged?: () => void; prefill?: { courseId: string; person: ChallengePerson } | null; onPrefillHandled?: () => void; onStudyCourse?: (courseId?: string) => void }) {
  const [rows, setRows] = useState<Challenge[]>([])
  const [bank, setBank] = useState<ChallengeBank | null>(null)
  const [bankError, setBankError] = useState('')
  const [questionIndex, setQuestionIndex] = useState(0)
  const [blocks, setBlocks] = useState<ChallengeBlock[]>([])
  const [courses, setCourses] = useState<ChallengeCourse[]>([])
  const [courseId, setCourseId] = useState('')
  const [quizLoading, setQuizLoading] = useState(false)
  const [direction, setDirection] = useState('all')
  const [page, setPage] = useState(0)
  const [historyExpanded, setHistoryExpanded] = useState(false)
  const sendRequest = useRef<{ key: string; id: string } | null>(null)
  const [refresh, setRefresh] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [loadError, setLoadError] = useState('')
  const [working, setWorking] = useState(false)
  const [notice, setNotice] = useState('')
  const [availableXp, setAvailableXp] = useState<number | null>(null)
  const [recipient, setRecipient] = useState<ChallengePerson | null>(null)
  const [inviteSecondsLeft, setInviteSecondsLeft] = useState(30)

  const [activeId, setActiveId] = useState('')
  const [active, setActive] = useState<Challenge | null>(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [answers, setAnswers] = useState<Record<string, QuestionResponse>>({})
  const [reportReason, setReportReason] = useState('')
  const course = courses.find(item => item.id === courseId)
  const insufficientXpError = new RegExp(`need (?:at least )?${QUIZ_CHALLENGE_STAKE} available xp`, 'i').test(error)
  const showXpGate = (availableXp !== null && availableXp < QUIZ_CHALLENGE_STAKE) || insufficientXpError


  useEffect(() => {
    if (!online) { setAvailableXp(null); return }
    let live = true
    const loadWallet = () => { void coinApi.wallet().then(wallet => { if (live) setAvailableXp(wallet.available) }).catch(() => {}) }
    loadWallet()
    window.addEventListener('cloudpath:coins-changed', loadWallet)
    return () => { live = false; window.removeEventListener('cloudpath:coins-changed', loadWallet) }
  }, [learnerId, online])

  useEffect(() => { if (availableXp !== null && availableXp >= QUIZ_CHALLENGE_STAKE && insufficientXpError) setError('') }, [availableXp, insufficientXpError])

  useEffect(() => {
    setQuestionIndex(active?.current_question ?? 0)
    setAnswers({})
  }, [active?.id, active?.current_question, active?.question_deadline_at])

  useEffect(() => {
    const deadline = active?.status === 'pending' ? new Date(active.expires_at).getTime() : 0
    const tick = () => setInviteSecondsLeft(deadline ? Math.max(0, Math.ceil((deadline - Date.now()) / 1000)) : 30)
    tick()
    const timer = window.setInterval(tick, 250)
    return () => window.clearInterval(timer)
  }, [active?.id, active?.status, active?.expires_at])

  useEffect(() => {
    if (!prefill) return
    setCourseId(prefill.courseId); setRecipient(prefill.person); setActiveId(''); setActive(null)
    onPrefillHandled?.()
  }, [prefill, onPrefillHandled])

  useEffect(() => {
    if (!online) { setLoading(false); return }
    let live = true
    setLoading(true); setLoadError('')
    const load = async () => {
      try {
        const [history, available, blocked] = await Promise.allSettled([challengeApi.history(direction, page), challengeApi.courses(), challengeApi.blocks()])
        if (live) {
          if (history.status === 'fulfilled') setRows(history.value)
          if (available.status === 'fulfilled') setCourses(available.value)
          if (blocked.status === 'fulfilled') setBlocks(blocked.value)
          const failed = [history, available, blocked].find(item => item.status === 'rejected')
          setLoadError(failed?.status === 'rejected' ? (failed.reason instanceof Error ? failed.reason.message : 'Some challenge data could not be loaded.') : '')
        }
      } catch (reason) { if (live) setLoadError(reason instanceof Error ? reason.message : 'Could not load challenges.') }
      finally { if (live) setLoading(false) }
    }
    void load()
    const timer = window.setInterval(() => { void load() }, 15000)
    return () => { live = false; window.clearInterval(timer) }
  }, [learnerId, online, direction, page, refresh])
  useEffect(() => {
    setBank(null); setBankError('')
    if (!courseId || !online) { setQuizLoading(false); return }
    let live = true
    setQuizLoading(true)
    void challengeApi.practiceBank(courseId).then(item => { if (live) setBank(item) })
      .catch(reason => { if (live) setBankError(reason instanceof Error ? reason.message : 'Could not load course practice questions.') })
      .finally(() => { if (live) setQuizLoading(false) })
    return () => { live = false }
  }, [courseId, online, refresh])
  useEffect(() => {
    if (!activeId || !online) { setDetailLoading(false); return }
    let live = true
    setDetailLoading(true)
    const load = async () => {
      try { const detail = await challengeApi.get(activeId); if (live) { setActive(detail); setLoadError(''); if ((detail.results && !active?.results) || (detail.xp_stake?.status === 'released' && active?.xp_stake?.status !== 'released')) coinsChanged() } }
      catch (reason) { if (live) setLoadError(reason instanceof Error ? reason.message : 'Could not open challenge.') }
      finally { if (live) setDetailLoading(false) }
    }
    void load()
    const timer = window.setInterval(() => { void load() }, active?.status === 'accepted' ? 1000 : 15000)
    return () => { live = false; window.clearInterval(timer) }
  }, [activeId, active?.status, online, premiumAccess, refresh])


  useEffect(() => {
    if (!openChallengeId) return
    setActive(null); setActiveId(openChallengeId); setAnswers({}); setQuestionIndex(0); setError('')
    setRefresh(value => value + 1); onOpenHandled?.()
  }, [openChallengeId])

  const open = (row: Challenge) => { setActive(row); setActiveId(row.id); setAnswers({}); setQuestionIndex(0); setReportReason(''); setError(''); setNotice('') }
  const act = async (action: () => Promise<void>) => {
    if (working || !online) return
    setWorking(true); setError(''); setNotice('')
    try { await action(); coinsChanged() }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not complete this action.') }
    finally { setWorking(false); setRefresh(value => value + 1) }
  }
  const send = (event: React.FormEvent) => {
    event.preventDefault()
    if (availableXp !== null && availableXp < QUIZ_CHALLENGE_STAKE) { setError(`You need at least ${QUIZ_CHALLENGE_STAKE} available XP to challenge. Study a course to earn more XP.`); return }
    if (recipient && bank?.available && course) {
      const key = `${course.id}:${recipient.selection_key ?? recipient.selection_token}`
      if (sendRequest.current?.key !== key) sendRequest.current = { key, id: crypto.randomUUID() }
      const requestId = sendRequest.current.id
      void act(async () => { const created = await challengeApi.create(course.id, recipient.selection_token, requestId); sendRequest.current = null; open(created); setNotice('Answer the questions to send your challenge. Your opponent can accept and answer after that.'); setRecipient(null) })
    }
  }
  const submit = (submittedAnswers: Record<string, QuestionResponse> = answers) => { if (active) void act(async () => { const answeringFirst = !active.my_submitted && (active.status === 'draft' || active.status === 'pending' && active.direction === 'sent'); const updated = await challengeApi.submit(active.id, submittedAnswers); setActive(updated); setAnswers({}); setNotice(answeringFirst ? 'Your answers are in. The challenge is sent; your opponent can accept and answer now.' : updated.status === 'completed' ? 'Challenge complete. Results are ready for both learners.' : 'Your answers have been submitted.'); window.dispatchEvent(new Event('cloudpath:challenge-updated')) }) }
  return <section className="quiz-challenges" aria-label="Quiz Challenges">

    {!online && <p className="challenge-message" role="status">Quiz challenges require an internet connection. Your saved lessons remain available offline.</p>}
    {(error || loadError) && !insufficientXpError && <div className="feature-error" role="alert">{error || loadError}<button className="text-link" onClick={() => setRefresh(value => value + 1)}>Try again</button></div>}
    {showXpGate && !activeId && <aside className="challenge-xp-gate" role="status"><span className="challenge-xp-gate-icon"><Zap size={22}/></span><div className="challenge-xp-gate-copy"><b>Earn XP before your next challenge</b><p>Quick Challenges require <strong>{QUIZ_CHALLENGE_STAKE} available XP</strong>{availableXp !== null ? `; you currently have ${availableXp} XP.` : '.'} Study{course ? ` ${course.name}` : ' a course'}, complete lessons, and pass quizzes to earn more XP.</p></div><button className="button primary" type="button" disabled={!onStudyCourse} onClick={() => onStudyCourse?.(course?.id)}><BookOpen size={16}/>{course ? `Study ${course.name}` : 'Explore courses'}<ArrowRight size={15}/></button></aside>}
    {notice && <p className="challenge-message" role="status">{notice}</p>}
    {activeId ? <>
      <button className="back-link" disabled={working} onClick={() => { setActiveId(''); setActive(null); setError('') }}><ArrowLeft size={15}/>All challenges</button>
      {detailLoading ? <p role="status">Loading challenge…</p> : active && <article className="challenge-panel">
        <ChallengeDetailHeader challenge={active} working={working} online={online} onRefresh={() => setRefresh(value => value + 1)}/>
        <div className="challenge-terms">{active.xp_stake && <span>{active.xp_stake.per_question} XP per question</span>}{active.status !== 'draft' && <span>Deadline: {dateTime(active.expires_at)}</span>}</div>
        <ChallengeCoinResult xpStake={active.xp_stake}/>
        {active.status === 'pending' && (active.direction === 'received' ? <div className="challenge-actions"><button className="button primary" disabled={working || !online || !active.challenger_submitted} onClick={() => void act(async () => { setActive(await challengeApi.decide(active.id, 'accept')) })}>Accept challenge · {invitationTimeLeft(inviteSecondsLeft)}</button><button className="button subtle-button" disabled={working || !online} onClick={() => void act(async () => { setActive(await challengeApi.decide(active.id, 'decline')) })}>Decline</button></div> : <p className="challenge-message" role="status">{active.my_submitted ? <>Your answers are submitted. {active.opponent.display_name} can accept and answer now. Invite closes in {invitationTimeLeft(inviteSecondsLeft)}.</> : <>Answer your questions to send the challenge to {active.opponent.display_name}.</>}</p>)}
        {active.status === 'declined' && <p className="challenge-message">This invitation was declined. Your answers were not shared with your opponent.</p>}
        {active.status === 'expired' && !active.results && <p className="challenge-message">This invitation expired before your opponent responded. Your answers were not shared.</p>}
        {(active.status === 'accepted' || active.status === 'draft') && active.my_submitted && <p className="challenge-message">Your answers are submitted. Results unlock when both learners finish or the accepted challenge expires.</p>}
        {canAnswerChallenge(active) && <ChallengePlayPanel key={`${active.id}-${refresh}`} challenge={active} questionIndex={questionIndex} onQuestion={setQuestionIndex} answers={answers} onAnswer={(id, value) => setAnswers(current => ({ ...current, [id]: value }))} onSubmitAnswer={submit} working={working} online={online}/>}
        {active.results && <><div className="challenge-score"><Trophy size={22}/><h2>{active.results.outcome === 'unfinished' ? 'Expired · No winner' : active.results.outcome === 'tie' ? 'It’s a tie' : active.results.outcome === 'won' ? 'You won' : 'Challenge complete · You lost'}</h2><p>You: {active.results.my_score}/{active.question_count} · {active.opponent.display_name}: {active.results.opponent_score}/{active.question_count}</p>{active.results.outcome === 'unfinished' && <small>Both learners did not finish before the deadline. Missing submissions score zero.</small>}</div><>{premiumAccess !== false && active.review_available !== false && !!active.review?.length ? <>
          <h2>Question review</h2>
          {active.review.map(question => <ChallengeQuestionReview key={`${active.id}-${question.id}`} question={question}
            challengeId={active.id} aiEnabled={aiEnabled && online} aiBlockMessage={online ? aiBlockMessage : 'AI explanations require an internet connection.'}
            onAiUsageChanged={onAiUsageChanged}/>)}
        </> : premiumAccess === false ? <p>Question review and AI explanations are included with <a href="/subscribe">Premium</a>.</p>
          : premiumAccess && !detailLoading ? <p>Question review is unavailable for this challenge.</p> : null}</></>}
        <div className="challenge-safety"><button className="button subtle-button" disabled={working || !online} onClick={() => void act(async () => { await challengeApi.block(active.id, !active.blocked_by_me); setNotice(active.blocked_by_me ? 'Challenge requests unblocked.' : 'Requests blocked and pending invitations declined. Accepted challenges can still be completed.') })}><ShieldBan size={15}/>{active.blocked_by_me ? 'Unblock challenge requests' : 'Block challenge requests'}</button>
          <details><summary>Report abusive challenge</summary><form onSubmit={event => { event.preventDefault(); void act(async () => { await challengeApi.report(active.id, reportReason); setNotice('Report sent to support.'); setReportReason('') }) }}><label className="challenge-form-label">Reason<textarea required minLength={5} maxLength={1000} value={reportReason} onChange={event => setReportReason(event.target.value)}/></label><button className="button subtle-button" disabled={working || !online} type="submit">Send report</button></form></details>
        </div>
      </article>}
    </> : <div className="challenge-overview-grid">
      <section className="challenge-panel challenge-create"><div className="challenge-card-heading"><h2>Choose your opponent</h2><span className="challenge-mode-fact"><BookOpen size={14} aria-hidden="true"/>5 questions</span></div>
        <div className="challenge-setup-fields">
        {!loading && online && courses.length === 0 && !loadError && <p className="feature-note">Courses you are learning or have completed appear here when published. Start a course to send a challenge.</p>}
        <ChallengeLearnerCatalog filters={<ChallengeCourseSelector allowAll courses={courses} value={courseId} disabled={loading || working || !online} onChange={id => { setCourseId(id); setRecipient(null) }}/>} courseId={courseId} online={online} disabled={working} selected={recipient} onSelect={setRecipient} onCourseSelect={(id, person) => { setCourseId(id); setRecipient(person) }}/>
        {loading || quizLoading ? <p className="challenge-loading" role="status">Loading course practice questions…</p> : !course ? null : bankError ? <p className="feature-error" role="alert">{bankError}</p> : !bank?.available ? <p className="feature-note">This course does not have five eligible published practice questions yet.</p> : null}
        </div>
        <form onSubmit={send} className={`challenge-compose${recipient ? ' is-ready' : ' is-idle'}`}><span className="challenge-entry-meta"><Zap size={15} aria-hidden="true"/><span><b>{QUIZ_CHALLENGE_STAKE} XP reservation</b><small>5 XP per question</small></span></span>{recipient && <button className="button primary" disabled={loading || quizLoading || working || !online || !course || !bank?.available || availableXp !== null && availableXp < QUIZ_CHALLENGE_STAKE} type="submit"><Send size={15}/>{working ? 'Sending…' : 'Send challenge'}</button>}</form>
      </section>
      <section className="challenge-panel challenge-history-panel" aria-labelledby="challenge-history-heading">
        <div className="challenge-history-toolbar"><h2 id="challenge-history-heading">Challenge history</h2><div className="challenge-history-tools"><div className="challenge-tabs" role="group" aria-label="Challenge history filter">{['all', 'sent', 'received'].map(value => <button type="button" key={value} aria-pressed={direction === value} className={direction === value ? 'selected' : ''} onClick={() => { setDirection(value); setPage(0); setHistoryExpanded(false) }}>{value[0].toUpperCase() + value.slice(1)}</button>)}</div><button className="challenge-refresh" type="button" aria-label="Refresh challenge history" title="Refresh history" disabled={!online || working || loading} onClick={() => setRefresh(value => value + 1)}><RefreshCw size={17} className={loading ? 'is-refreshing' : ''}/></button></div></div>
        {loading && rows.length === 0 && <div className="challenge-history-skeleton" role="status"><span className="sr-only">Loading challenge history…</span><i/><i/><i/></div>}
        {!loading && rows.length === 0 && <div className="challenge-empty-state"><span className="challenge-empty-icon" aria-hidden="true"><History size={25}/></span><h3>{!online ? 'Your history is offline' : loadError ? 'Couldn’t load history' : `No ${direction === 'all' ? '' : `${direction} `}challenges yet`}</h3><p>{!online ? 'Connect to see your past challenges.' : loadError ? 'Use refresh to try again.' : direction === 'all' ? 'Send a challenge to get things started.' : `Your ${direction} challenges will appear here.`}</p></div>}
        <div className="challenge-history">{(historyExpanded ? rows : rows.slice(0, 3)).map(row => <motion.button type="button" layout whileHover={{ x: 3 }} whileTap={{ scale: .99 }} key={row.id} onClick={() => open(row)}><span className="adv-duel-avatar" aria-hidden="true">{row.opponent.display_name.trim().split(/\s+/).slice(0, 2).map(part => part[0]).join('').toUpperCase()}</span><span className="challenge-history-copy"><b>{row.opponent.display_name}</b><small>{row.course_name}</small><small>{row.direction === 'sent' ? 'Sent' : 'Received'} · {dateTime(row.created_at)}</small><span className={`challenge-status ${row.status}`}>{statusLabel(row)}</span></span><span className="adv-duel-history-score">{row.results ? `${row.results.my_score} : ${row.results.opponent_score}` : <ArrowRight size={17}/>}</span></motion.button>)}</div>{!historyExpanded && rows.length > 3 && <button type="button" className="challenge-history-more" onClick={() => setHistoryExpanded(true)}>See more challenges<ArrowRight size={15}/></button>}{historyExpanded && <button type="button" className="challenge-history-more" onClick={() => { setHistoryExpanded(false); setPage(0) }}>Show less</button>}{historyExpanded && (page > 0 || rows.length >= 50) && <div className="challenge-actions"><button className="button subtle-button" disabled={page === 0 || loading} onClick={() => setPage(value => value - 1)}>Previous</button><span>Page {page + 1}</span><button className="button subtle-button" disabled={rows.length < 50 || loading} onClick={() => setPage(value => value + 1)}>Next</button></div>}
      </section>
      <details className="challenge-panel"><summary>Blocked challenge requests ({blocks.length})</summary>{blocks.length === 0 ? <p className="feature-note">No blocked challenge requests.</p> : blocks.map(person => <div className="challenge-block" key={person.challenge_id}><span>{person.display_name}{person.match_label ? ` · ${person.course_name} · Course label ${person.match_label}` : ''}</span><button className="button subtle-button" disabled={working || !online} onClick={() => void act(async () => { await challengeApi.block(person.challenge_id, false); setNotice('Challenge requests unblocked.') })}>Unblock</button></div>)}</details>
    </div>}
  </section>
}
