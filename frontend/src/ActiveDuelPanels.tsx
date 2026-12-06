import { isInlineDropdown } from './questionBank'
import type { Challenge, ChallengeReview } from './challengeApi'
import { normalizeChallengeQuestion } from './challengeQuestion'
import { ExamPrompt, PracticeQuestionRenderer, ReviewAnswerDisplay, type QuestionResponse } from './PracticeTest'

export function ActiveDuelPlayPanel({ challenge, secondsLeft, response, onAnswer, onSubmit, working, online }: {
  challenge: Challenge; secondsLeft: number; response?: QuestionResponse; onAnswer: (value: QuestionResponse) => void
  onSubmit: () => void; working: boolean; online: boolean
}) {
  const raw = challenge.questions?.[0]
  if (!raw) return <p className="feature-error" role="alert">The current question could not be loaded. Reconnecting…</p>
  const question = normalizeChallengeQuestion(raw)
  const current = (challenge.current_question ?? 0) + 1
  return <section className="active-duel-play" aria-label="Live match question">
    <div className="challenge-question-navigation"><b>Question {current} of {challenge.question_count}</b><span className="duel-countdown" aria-live="polite">{secondsLeft} seconds left</span></div>
    <fieldset className="challenge-question" disabled={working || !online || !!challenge.my_current_answer_submitted}>
      <legend>Both players answer this question</legend>
      <div className="challenge-practice-question">{!question.question_html && <>{question.case_study && <aside className="exam-case-study"><b>Case study</b><p>{typeof question.case_study === 'string' ? question.case_study : question.case_study.content ?? question.case_study.body}</p></aside>}{question.image_url && question.question_type !== 'hotspot' && <img className="exam-question-image" src={question.image_url} alt="Question illustration"/>}{!isInlineDropdown(question) && <ExamPrompt prompt={question.prompt}/>} {question.prompt_bullets?.length ? <ul className="exam-prompt-bullets">{question.prompt_bullets.map((bullet, index) => <li key={index}>{bullet}</li>)}</ul> : null}{question.exam_instruction && <p>{question.exam_instruction}</p>}{question.exam_note && <p>{question.exam_note}</p>}</>}
        <PracticeQuestionRenderer question={question} response={response} onChange={onAnswer}/>
      </div>
    </fieldset>
    {challenge.my_current_answer_submitted && <div className="challenge-message" role="status"><ReviewAnswerDisplay question={question} value={challenge.my_current_answer} heading="Your submitted answer"/></div>}
    {challenge.opponent_current_answer_submitted && <div className="challenge-message" role="status"><ReviewAnswerDisplay question={question} value={challenge.opponent_current_answer} heading={`${challenge.opponent.display_name} submitted`}/></div>}
    {challenge.my_current_answer_submitted ? <p className="challenge-message" role="status">Answer submitted. Waiting for your opponent or the timer…</p> : <button className="button primary" type="button" disabled={working || !online || response == null} onClick={onSubmit}>Submit answer</button>}
  </section>
}

export function ActiveDuelReview({ question, questionNumber }: { question: ChallengeReview; questionNumber: number }) {
  const normalized = normalizeChallengeQuestion(question)
  const xp = question.xp_change ?? (question.is_correct ? 5 : -5)
  return <article className="challenge-review"><div className="active-duel-review-meta"><b>Question {questionNumber}</b><strong className={xp > 0 ? 'earned' : xp < 0 ? 'lost' : 'unchanged'}>{xp > 0 ? `+${xp} XP earned` : xp < 0 ? `${xp} XP lost` : 'No XP change'}</strong></div><div className="challenge-review-prompt"><ExamPrompt prompt={normalized.prompt}/>{normalized.exam_instruction && <p>{normalized.exam_instruction}</p>}{normalized.exam_note && <p>{normalized.exam_note}</p>}{normalized.prompt_bullets?.length ? <ul>{normalized.prompt_bullets.map((bullet, index) => <li key={index}>{bullet}</li>)}</ul> : null}</div><p>{question.is_correct ? 'Correct' : 'Incorrect'}</p><ReviewAnswerDisplay question={normalized} value={question.my_answer} heading="Your answer"/></article>
}
