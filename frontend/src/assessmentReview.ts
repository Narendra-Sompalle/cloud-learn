import { apiRequest, streamPost } from './api'
import type { AiStreamEvent } from './api'

export type AssessmentKind = 'quiz' | 'practice' | 'final'

export type AssessmentAttempt = {
  id: string
  kind: AssessmentKind
  title: string
  version: number | null
  completed_at: string
  score: number
  total: number
  passed: boolean
  pass_threshold: number | null
  comparison_key: string | null
}

export type AssessmentQuestion = {
  question_id: string
  prompt: string
  concept?: string
  question_type?: string
  question_html?: string | null
  instructions?: string | null
  note?: string | null
  content?: Record<string, unknown>
  options: { id: string; text: string }[]
  selected_response: unknown
  correct_response: unknown
  is_correct: boolean
  explanation?: string | null
  legacy_question?: boolean
}

export type AssessmentReview = AssessmentAttempt & { questions: AssessmentQuestion[] }
const base = '/api/v1/assessment-history'
const attemptPath = (kind: AssessmentKind, id: string) => `${base}/${kind}/${encodeURIComponent(id)}`

export const getAssessmentHistory = (kind: AssessmentKind, offset = 0, signal?: AbortSignal) =>
  apiRequest<{ items: AssessmentAttempt[]; next_offset: number | null }>(`${base}/${kind}?offset=${offset}`, { signal })

export const getAssessmentReview = (kind: AssessmentKind, id: string, signal?: AbortSignal) =>
  apiRequest<AssessmentReview>(attemptPath(kind, id), { signal })

export const explainAssessmentQuestion = (kind: AssessmentKind, id: string, question: string, onEvent: (event: AiStreamEvent) => void, signal?: AbortSignal) =>
  streamPost(`${attemptPath(kind, id)}/questions/${encodeURIComponent(question)}/explain`, {}, onEvent, signal)

export const assessmentHistoryLink = (kind?: AssessmentKind, attempt?: string) => {
  const query = new URLSearchParams()
  if (kind) query.set('kind', kind)
  if (attempt) query.set('attempt', attempt)
  return query.size ? `/test-history?${query}` : '/test-history'
}

export const assessmentUpgradeLink = (kind?: AssessmentKind, attempt?: string) =>
  `/subscribe?${new URLSearchParams({ return: assessmentHistoryLink(kind, attempt) })}`

export function premiumReturnLink() {
  const destination = new URLSearchParams(window.location.search).get('return')
  if (!destination?.startsWith('/test-history')) return undefined
  const url = new URL(destination, window.location.origin)
  return url.origin === window.location.origin && url.pathname === '/test-history'
    ? url.pathname + url.search : undefined
}

export const assessmentPercentage = (attempt: AssessmentAttempt) =>
  Math.round(attempt.score * 1000 / Math.max(1, attempt.total)) / 10
