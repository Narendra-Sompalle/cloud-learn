import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, ChevronRight, LockKeyhole } from 'lucide-react'
import { ApiError } from './api'
import AssessmentExplanation from './AssessmentExplanation'
import { AssessmentAnswerCard } from './PracticeTest'
import { normalizeBankQuestion } from './questionBank'
import {
  assessmentPercentage, assessmentUpgradeLink, explainAssessmentQuestion, getAssessmentHistory, getAssessmentReview,
  type AssessmentAttempt, type AssessmentKind, type AssessmentReview,
} from './assessmentReview'

const categories: { id: AssessmentKind; label: string }[] = [
  { id: 'quiz', label: 'Topic quizzes' },
  { id: 'practice', label: 'Practice tests' },
  { id: 'final', label: 'Final exams' },
]
const dateLabel = (value: string) => new Date(value).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
const initialQuery = () => new URLSearchParams(window.location.search)

export default function PremiumAssessmentHistory({ onBack, onUsageChanged, premiumAccess, reviewTokensRemaining }: {
  onBack: () => void; onUsageChanged: () => void; premiumAccess?: boolean; reviewTokensRemaining?: number;
}) {
  const [kind, setKind] = useState<AssessmentKind>(() => categories.find(item => item.id === initialQuery().get('kind'))?.id ?? 'practice')
  const [selected, setSelected] = useState(() => initialQuery().get('attempt') ?? '')
  const [items, setItems] = useState<AssessmentAttempt[]>([])
  const [review, setReview] = useState<AssessmentReview | null>(null)
  const [next, setNext] = useState<number | null>(null)
  const [offset, setOffset] = useState(0)
  const [loading, setLoading] = useState(true)
  const [loadingReview, setLoadingReview] = useState(false)
  const [locked, setLocked] = useState(false)
  const [error, setError] = useState('')
  const [reviewError, setReviewError] = useState('')
  const reviewPanel = useRef<HTMLElement>(null)
  const accessLocked = locked || premiumAccess === false

  useEffect(() => {
    if (premiumAccess === false) {
      setItems([]); setReview(null); setNext(null); setOffset(0); setLoading(false)
      return
    }
    const controller = new AbortController()
    setLoading(true); setError('')
    void getAssessmentHistory(kind, offset, controller.signal).then(data => {
      if (controller.signal.aborted) return
      setItems(current => offset ? [...new Map([...current, ...data.items].map(item => [item.id, item])).values()] : data.items)
      setNext(data.next_offset)
      setLocked(false)
    }).catch(reason => {
      if (controller.signal.aborted) return
      if (reason instanceof ApiError && reason.status === 403) setLocked(true)
      else setError(reason instanceof Error ? reason.message : 'Could not load your test history.')
    }).finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [kind, offset, premiumAccess])

  useEffect(() => {
    setReview(null); setReviewError('')
    if (!selected || accessLocked) return
    const controller = new AbortController()
    setLoadingReview(true)
    void getAssessmentReview(kind, selected, controller.signal).then(data => {
      if (!controller.signal.aborted) setReview(data)
    }).catch(reason => {
      if (controller.signal.aborted) return
      if (reason instanceof ApiError && reason.status === 403) setLocked(true)
      else setReviewError(reason instanceof Error ? reason.message : 'Could not load this attempt.')
    }).finally(() => { if (!controller.signal.aborted) setLoadingReview(false) })
    return () => controller.abort()
  }, [selected, kind, accessLocked])

  const comparable = review?.comparison_key ? items.filter(item => item.comparison_key === review.comparison_key) : []
  if (review?.comparison_key && !comparable.some(item => item.id === review.id)) comparable.push(review)
  comparable.sort((a, b) => Date.parse(b.completed_at) - Date.parse(a.completed_at))
  const [latest, previous] = comparable
  const delta = latest && previous ? Math.round((assessmentPercentage(latest) - assessmentPercentage(previous)) * 10) / 10 : null

  return <main className="premium-page assessment-history-page">
    <div className="premium-wrap">
      <button className="premium-back" onClick={onBack}><ArrowLeft size={17}/> Back to Practice Tests</button>
      <header className="premium-management-heading assessment-history-heading">
        <div><h1>Test history</h1><p>Review your results and compare attempts on the same version of a test.</p></div>
        {premiumAccess && reviewTokensRemaining != null && <p className="assessment-review-balance">{reviewTokensRemaining.toLocaleString()} AI explanation tokens left today</p>}
      </header>
      {accessLocked && premiumAccess === true ? <p role="status">Test history is temporarily unavailable.</p> : accessLocked ? <section className="mock-mode-card">
        <h2><LockKeyhole size={19}/> Test history is included with Premium</h2>
        <p>See past scores, official answers, and AI explanations.</p>
        <a className="button primary" href={assessmentUpgradeLink(kind, selected || undefined)}>View Premium plans</a>
      </section> : <>
        <div className="exam-provider-tabs" aria-label="Assessment type">
          {categories.map(category => <button className="button subtle-button" type="button" key={category.id} aria-pressed={kind === category.id}
            onClick={() => { if (category.id !== kind) { setKind(category.id); setSelected(''); setItems([]); setNext(null); setOffset(0) } }}>
            {category.label}
          </button>)}
        </div>
        <div className="assessment-history-layout">
          <section className="subscription-card assessment-attempts" aria-labelledby="assessment-attempts-title">
            <h2 id="assessment-attempts-title">Attempts</h2>
            {error && <p role="alert" className="feature-error">{error}</p>}
            {loading && <p role="status">Loading results…</p>}
            {!loading && !error && !items.length && <p>You have no completed attempts in this section yet.</p>}
            {!!items.length && <div className="mock-choice-list">
              {items.map(item => <button key={item.id} className="mock-choice-row" aria-pressed={selected === item.id} type="button" onClick={() => {
                setSelected(item.id)
                if (window.matchMedia('(max-width: 760px)').matches) reviewPanel.current?.scrollIntoView({ block: 'start' })
              }}>
                <span className="mock-choice-copy"><b>{item.title}</b><small>{dateLabel(item.completed_at)}{item.version != null && ` · Version ${item.version}`}</small></span>
                <strong>{assessmentPercentage(item)}%</strong><ChevronRight size={16}/>
              </button>)}
              {next != null && <button className="button subtle-button" disabled={loading} onClick={() => setOffset(next)}>Load earlier attempts</button>}
            </div>}
          </section>
          <section className="subscription-card assessment-review" ref={reviewPanel} aria-label="Attempt review">
            {!selected && <><h2>Review an attempt</h2><p>Select an attempt to see its score and answers.</p></>}
            {selected && loadingReview && <p role="status">Loading answer review…</p>}
            {reviewError && <p role="alert" className="feature-error">{reviewError}</p>}
            {review && <div>
                <h2>{review.title}</h2><p>{dateLabel(review.completed_at)}{review.version != null && ` · Version ${review.version}`}</p>
                <p><strong>{review.score} of {review.total} · {assessmentPercentage(review)}%</strong> · {review.passed ? 'Passed' : 'Needs review'}</p>
                <section className="mock-answer-review" aria-label="Score comparison">
                  <h3>Score comparison</h3>
                  {latest && previous && delta != null ? <>
                    <p>Previous {assessmentPercentage(previous)}% → Latest {assessmentPercentage(latest)}% · {delta > 0 ? '+' : ''}{delta} percentage points</p>
                    <p>Best comparable score in this history {Math.max(...comparable.map(assessmentPercentage))}%</p>
                  </> : <p>{review.comparison_key ? 'A second attempt with the same graded questions is needed for comparison.' : 'The original test version was unavailable for this attempt.'}</p>}
                </section>
                <section className="mock-answer-review">
                  <h3>Question review</h3>
                  {review.questions.map((question, index) => <AssessmentAnswerCard key={question.question_id}
                    question={normalizeBankQuestion({ ...question, id: question.question_id })} index={index}
                    selected={question.selected_response} correct={question.correct_response}
                    isCorrect={question.is_correct} explanation={question.explanation} legacy={question.legacy_question}>
                    <AssessmentExplanation key={`${review.id}:${question.question_id}`} load={(onEvent, signal) => explainAssessmentQuestion(kind, review.id, question.question_id, onEvent, signal)} onUsageChanged={onUsageChanged}/>
                  </AssessmentAnswerCard>)}
                </section>
            </div>}
          </section>
        </div>
      </>}
    </div>
  </main>
}
