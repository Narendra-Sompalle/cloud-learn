import { useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  RotateCcw,
  ShieldCheck,
  Target,
  X,
  Zap,
} from 'lucide-react'
import type { Topic } from '../types'
import type { AnswerReview, QuizResult } from './types'
import { AdventureDialog, Confetti, Nimbus, Progress, SpringButton } from './ui'
import { useAdventure } from './AdventureState'
import AssessmentExplanation from '../AssessmentExplanation'
import { assessmentHistoryLink, assessmentUpgradeLink, explainAssessmentQuestion } from '../assessmentReview'

export type AdventureQuizProps = {
  topic: Topic
  premiumActive?: boolean
  onAiUsageChanged: () => void
  passMark: number
  qIndex: number
  selected: number | null
  setSelected: (value: number) => void
  result: QuizResult | null
  busy: boolean
  review: AnswerReview[]
  onBack: () => void
  onSubmit: () => void
  onRetry: () => void
  onNext: () => void
}

export default function AdventureQuiz({
  topic,
  premiumActive,
  onAiUsageChanged,
  passMark,
  qIndex,
  selected,
  setSelected,
  result,
  busy,
  review,
  onBack,
  onSubmit,
  onRetry,
  onNext,
}: AdventureQuizProps) {
  const { earnedXp: xp } = useAdventure()
  const startingXp = useRef(xp)
  const optionGroup = useRef<HTMLDivElement>(null)
  const [explanations, setExplanations] = useState(false)
  const reduced = useReducedMotion()
  const question = topic.questions[qIndex]
  useEffect(() => {
    if (!result && qIndex === 0) {
      setExplanations(false)
      startingXp.current = xp
    }
  }, [topic.id, result, qIndex, xp])
  useEffect(() => {
    if (result || busy || !question) return
    const keydown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      if (
        event.metaKey ||
        event.ctrlKey ||
        event.altKey ||
        target?.closest('input,textarea,select,[contenteditable="true"]')
      )
        return
      const number = Number(event.key) - 1
      const choose = (index: number) => {
        setSelected(index)
        optionGroup.current
          ?.querySelectorAll<HTMLButtonElement>('button')
          [index]?.focus({ preventScroll: true })
      }
      if (/^[1-9]$/.test(event.key) && number < question.options.length) {
        event.preventDefault()
        choose(number)
      } else if (event.key === 'ArrowDown' || event.key === 'ArrowRight') {
        event.preventDefault()
        choose(((selected ?? -1) + 1) % question.options.length)
      } else if (event.key === 'ArrowUp' || event.key === 'ArrowLeft') {
        event.preventDefault()
        choose(
          ((selected ?? 0) - 1 + question.options.length) %
            question.options.length,
        )
      } else if (event.key === 'Enter' && selected !== null) {
        if (
          target?.closest('button') &&
          target.closest('button')?.getAttribute('role') !== 'radio'
        )
          return
        event.preventDefault()
        onSubmit()
      }
    }
    document.addEventListener('keydown', keydown)
    return () => document.removeEventListener('keydown', keydown)
  }, [question, result, busy, selected, setSelected, onSubmit])
  const total = topic.questions.length
  const summaryAvailable = result?.summaryAvailable !== false
  const reviewAvailable = premiumActive && result?.reviewAvailable === true
  const percent = result
    ? (result.score / Math.max(1, result.total)) * 100
    : (qIndex / Math.max(1, total)) * 100
  return (
    <AdventureDialog
      title={`${topic.title} quiz`}
      onClose={() => {
        if (!busy) onBack()
      }}
      className="adv-quiz-dialog"
    >
      <Confetti show={!!result?.passed} />
      <div className="adv-quiz-topline">
        <SpringButton
          className="adv-quiz-exit"
          onClick={onBack}
          disabled={busy}
        >
          <ArrowLeft size={17} />
          <span>Back to lesson</span>
        </SpringButton>
        <span className="adv-kicker">
          <BookOpen size={13} /> TOPIC QUIZ
        </span>
      </div>
      <Progress value={result ? 100 : percent} label="Quiz progress" />
      <AnimatePresence mode="wait" initial={false}>
        {result ? (
          <motion.div
            key="result"
            initial={reduced ? false : { opacity: 0, y: 15 }}
            animate={{ opacity: 1, y: 0 }}
            className={`adv-quiz-result ${result.passed ? 'is-correct' : 'needs-practice'}`}
          >
            {result.passed && xp > startingXp.current && (
              <motion.span
                className="adv-xp-pop"
                role="status"
                initial={reduced ? false : { opacity: 0, y: 15, scale: 0.8 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                transition={{ type: 'spring', stiffness: 300, damping: 18 }}
              >
                <Zap size={16} fill="currentColor" />+{xp - startingXp.current}{' '}
                mastery XP
              </motion.span>
            )}
            <Nimbus size={135} happy={result.passed} />
            {!summaryAvailable && <h1>Quiz submitted</h1>}
            {summaryAvailable && <>
            <span className="adv-kicker">
              {result.passed
                ? 'LOOK AT YOU GO!'
                : 'EVERY TRY IS A STEP FORWARD'}
            </span>
            <h1>
              {result.passed
                ? 'That’s a little more cloud confidence.'
                : 'You’re learning. That’s what counts.'}
            </h1>
            <p>
              You scored{' '}
              <b>
                {result.score} of {result.total}
              </b>
              .{' '}
              {result.passed
                ? 'You’ve mastered this topic.'
                : 'Review the lesson and try again.'}
            </p>
            <div className="adv-result-stats">
              <span>
                <Target size={22} />
                <b>{Math.round(percent)}%</b>
                <small>Accuracy</small>
              </span>
              <span>
                <CheckCircle2 size={22} />
                <b>
                  {result.score}/{result.total}
                </b>
                <small>Correct answers</small>
              </span>
              <span>
                <Zap size={22} />
                <b>{result.passed ? 'Mastered' : 'Keep going'}</b>
                <small>
                  {result.passed
                    ? '100 mastery XP per topic'
                    : `Pass mark: ${result.passPercent}%`}
                </small>
              </span>
            </div>
            </>}
            <div className="adv-result-actions">
              <SpringButton
                className="adv-primary"
                onClick={!summaryAvailable ? onBack : result.passed ? onNext : onRetry}
              >
                {!summaryAvailable ? 'Back to lesson' : result.passed ? 'Continue adventure' : 'Try again'}
                {result.passed ? (
                  <ArrowRight size={17} />
                ) : (
                  <RotateCcw size={17} />
                )}
              </SpringButton>
              <SpringButton className="adv-secondary" onClick={onBack}>
                <BookOpen size={16} />
                Review lesson
              </SpringButton>
            </div>
            {reviewAvailable && <SpringButton
              className="adv-explanation-toggle"
              aria-expanded={explanations}
              onClick={() => setExplanations(!explanations)}
            >
              Review answers & explanations <ChevronDown size={16} />
            </SpringButton>}
            {premiumActive ? <a className="button subtle-button" href={assessmentHistoryLink('quiz', result.attemptId)}>View and compare attempts</a>
              : premiumActive === false && <p><a className="button subtle-button" href={assessmentUpgradeLink('quiz', result.attemptId)}>Unlock answers and AI explanations with Premium</a></p>}
            {reviewAvailable && explanations && (
              <div className="adv-answer-review">
                {review.map((answer, i) => (
                  <motion.article
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    className={answer.correct ? 'correct' : 'incorrect'}
                    key={answer.question.id}
                  >
                    <div>
                      <span>
                        {answer.correct ? <Check size={17} /> : <X size={17} />}
                      </span>
                      <h3>
                        {i + 1}. {answer.question.prompt}
                      </h3>
                    </div>
                    <p>
                      <b>Your answer:</b>{' '}
                      {answer.question.options[answer.choice]}
                    </p>
                    {answer.question.answer >= 0 && (
                      <p>
                        <b>Correct answer:</b>{' '}
                        {answer.question.options[answer.question.answer]}
                      </p>
                    )}
                    {answer.explanation && (
                      <p className="adv-answer-explanation">
                        {answer.explanation}
                      </p>
                    )}
                    {result.attemptId && answer.question.answer >= 0 && <AssessmentExplanation
                      key={result.attemptId}
                      load={(onEvent, signal) => explainAssessmentQuestion('quiz', result.attemptId!, answer.question.id, onEvent, signal)}
                      onUsageChanged={onAiUsageChanged}/>}
                  </motion.article>
                ))}
              </div>
            )}
          </motion.div>
        ) : (
          question && (
            <motion.div
              key={question.id}
              initial={reduced ? false : { opacity: 0, x: 20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: reduced ? 0 : -20 }}
              transition={{ duration: 0.2 }}
              className="adv-quiz-question"
            >
              <div className="adv-question-meta">
                <span>
                  QUESTION {qIndex + 1} <i>/ {total}</i>
                </span>
                <span>{question.kind}</span>
              </div>
              <div
                className="adv-quiz-steps"
                aria-label={`${qIndex} of ${total} answers saved`}
              >
                {Array.from({ length: total }, (_, index) => (
                  <span
                    key={index}
                    className={
                      index < qIndex
                        ? 'is-answered'
                        : index === qIndex
                          ? 'is-current'
                          : ''
                    }
                    aria-hidden="true"
                  />
                ))}
              </div>
              <h1>{question.prompt}</h1>
              <p className="adv-quiz-hint">
                Choose the answer that feels right. You’ve got this.
              </p>
              <div
                ref={optionGroup}
                className="adv-quiz-options"
                role="radiogroup"
                aria-label="Answer options"
              >
                {question.options.map((option, i) => (
                  <motion.button
                    type="button"
                    role="radio"
                    aria-checked={selected === i}
                    key={`${question.id}-${i}`}
                    disabled={busy}
                    onClick={() => setSelected(i)}
                    whileHover={
                      reduced || busy ? undefined : { scale: 1.015, x: 3 }
                    }
                    whileTap={reduced ? undefined : { scale: 0.985 }}
                    className={`adv-quiz-option ${selected === i ? 'is-selected' : ''}`}
                  >
                    <span className="adv-option-number">{i + 1}</span>
                    <span>{option}</span>
                    <i>{selected === i && <Check size={15} />}</i>
                  </motion.button>
                ))}
              </div>
              <div className="adv-quiz-bottom">
                <span>
                  <ShieldCheck size={15} />
                  Pass mark {passMark}% · Results unlock when you finish.
                </span>
                <SpringButton
                  className="adv-primary"
                  disabled={selected === null || busy}
                  onClick={onSubmit}
                >
                  {busy
                    ? 'Checking your answers…'
                    : qIndex === total - 1
                      ? 'Finish quest'
                      : 'Lock it in'}
                  <ArrowRight size={17} />
                </SpringButton>
              </div>
              <p className="adv-keyboard-hint">
                <kbd>1</kbd>–<kbd>{Math.min(9, question.options.length)}</kbd>{' '}
                to choose <span /> <kbd>↵</kbd> to{' '}
                {qIndex === total - 1 ? 'finish' : 'continue'}
              </p>
            </motion.div>
          )
        )}
      </AnimatePresence>
    </AdventureDialog>
  )
}
