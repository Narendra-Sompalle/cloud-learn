import { useEffect, useRef } from 'react'
import type { PracticeQuestion } from './types'
import type { QuestionResponse } from './PracticeTest'

export function questionHasCompleteAnswer(question: PracticeQuestion, response: QuestionResponse | undefined): boolean {
  if (!response) return false
  if (typeof response === 'string') return Boolean(response.trim())
  if (Array.isArray(response)) return response.length >= (question.content?.required_selections ?? question.select_count ?? 1)
  const fields = question.content?.statements ?? question.statements ?? question.content?.dropdown_responses ?? question.content?.answer_areas ?? question.match_targets
  if (fields?.length) return fields.every(field => Boolean(response[field.id]?.length))
  return Object.values(response).length > 0 && Object.values(response).every(value => Boolean(value?.length))
}

export default function ExamSubmitConfirmation({ total, answered, submitting, allRequired, error, onCancel, onConfirm, title = 'Submit exam?', continueLabel = 'Continue exam', completionMessage = 'Your answers will be submitted and your results will appear.' }: {
  total: number; answered: number; submitting: boolean; allRequired: boolean; error: string; onCancel: () => void; onConfirm: () => void; title?: string; continueLabel?: string; completionMessage?: string
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => { dialog.current?.showModal(); return () => { dialog.current?.close() } }, [])
  const incomplete = total - answered
  return <dialog ref={dialog} className="exam-submit-dialog" aria-labelledby="exam-submit-title" aria-describedby="exam-submit-description" onCancel={event => { event.preventDefault(); if (!submitting) onCancel() }}>
    <h2 id="exam-submit-title">{title}</h2>
    <p id="exam-submit-description">You have answered {answered} of {total} questions.</p>
    {incomplete > 0 ? <p className="exam-submit-warning">{incomplete} question{incomplete === 1 ? ' is' : 's are'} unanswered or incomplete. {allRequired ? 'Answer every question before submitting this final exam.' : 'These will count as incorrect.'}</p> : <p>{completionMessage}</p>}
    {error && <p className="feature-error" role="alert">{error}</p>}
    <div className="exam-submit-dialog-actions"><button type="button" className="button subtle-button" autoFocus disabled={submitting} onClick={onCancel}>{continueLabel}</button><button type="button" className="button primary" disabled={submitting || (allRequired && incomplete > 0)} onClick={onConfirm}>{submitting ? 'Submitting…' : 'Confirm submit'}</button></div>
  </dialog>
}
