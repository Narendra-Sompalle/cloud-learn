import { apiRequest } from './api'
import type { QuestionResponse } from '@/domain/assessment-types'
export type ChallengeMode = 'quiz' | 'live'
export type ChallengeCourse = { id: string; name: string; status?: string; my_match_label?: string }
export type SharedChallengeCourse = { id: string; name: string; selection_token: string; status?: string; opponent_status?: string }
export type ChallengePerson = { selection_token: string; selection_key?: string; xp?: number | null; required_xp?: number; status?: 'active' | 'offline'; last_seen_at?: string | null; display_name: string; match_label: string | null; available_xp?: number; challenge_eligible?: boolean; avatar_url?: string | null; shared_courses?: SharedChallengeCourse[] }
export type ChallengeRecommendations = { users: ChallengePerson[]; can_challenge: boolean; available_xp: number; challenge_block_reason: string | null; has_more?: boolean }
export type ChallengeQuestion = { id: string; prompt: string; options: { id: string; text: string }[]; question_type?: string; content?: Record<string, unknown>; question_html?: string }
export type Challenge = { id: string; status: 'draft' | 'pending' | 'accepted' | 'declined' | 'expired' | 'completed'; direction: 'sent' | 'received'; course_name: string; opponent: { display_name: string; match_label: string | null }; created_at: string; expires_at: string; my_submitted: boolean; blocked_by_me: boolean; active_duel?: boolean; questions?: ChallengeQuestion[]; current_question?: number; question_count: number; question_deadline_at?: string | null; my_current_answer?: QuestionResponse | null; my_current_answer_submitted?: boolean; opponent_current_answer_submitted?: boolean; challenger_submitted?: boolean; waiting_for_opponent?: boolean; review?: (ChallengeQuestion & { my_answer: QuestionResponse | null; correct_response?: QuestionResponse; explanation?: string; is_correct: boolean; xp_change?: number })[]; results: { my_score: number; opponent_score: number; outcome: string } | null; xp_stake?: { stake: number; my_delta: number | null; per_question?: number; my_earned?: number | null; my_lost?: number | null; status: string } }
const base = (mode: ChallengeMode) => `/api/v1/${mode === 'live' ? 'active-duels' : 'quiz-challenges'}`
const post = (body?: unknown) => ({ method: 'POST', ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
export const challengesApi = {
  courses: (mode: ChallengeMode) => apiRequest<ChallengeCourse[]>(`${base(mode)}/courses`),
  recommendations: (mode: ChallengeMode, courseId: string, name = '', limit = mode === 'live' ? 48 : 100) => apiRequest<ChallengeRecommendations>(`${base(mode)}/recommendations?${new URLSearchParams({ ...(courseId ? { course_id: courseId } : {}), name, limit: String(limit) })}`),
  presence: (courseId?: string) => apiRequest('/api/v1/active-duels/presence' + (courseId ? `?course_id=${encodeURIComponent(courseId)}` : ''), post()),
  history: (direction = 'all', offset = 0) => apiRequest<Challenge[]>(`/api/v1/quiz-challenges?${new URLSearchParams({ direction, limit: '50', offset: String(offset) })}`),
  get: (mode: ChallengeMode, id: string) => apiRequest<Challenge>(`${base(mode)}/${encodeURIComponent(id)}`),
  create: (mode: ChallengeMode, courseId: string, token: string, requestId: string) => apiRequest<Challenge>(base(mode), post({ course_id: courseId, recipient_token: token, question_count: 5, request_id: requestId })),
  decide: (mode: ChallengeMode, id: string, decision: 'accept' | 'decline') => apiRequest<Challenge>(`${base(mode)}/${encodeURIComponent(id)}/decision`, post({ decision })),
  submit: (id: string, answers: Record<string, QuestionResponse>) => apiRequest<Challenge>(`${base('quiz')}/${encodeURIComponent(id)}/submit`, post({ answers: Object.entries(answers).map(([question_id, response]) => ({ question_id, response })) })),
  answer: (id: string, questionId: string, response: QuestionResponse) => apiRequest<Challenge>(`${base('live')}/${encodeURIComponent(id)}/answer`, post({ question_id: questionId, response })),
  block: (id: string, blocked: boolean) => apiRequest(`/api/v1/quiz-challenges/${encodeURIComponent(id)}/block`, { method: blocked ? 'PUT' : 'DELETE' }),
  report: (id: string, reason: string) => apiRequest<{ reported: boolean; ticket_id: string }>(`/api/v1/quiz-challenges/${encodeURIComponent(id)}/report`, post({ reason })),
}
// A request identifier only; authentication always comes from the server cookie.
export function challengeRequestId() {
  return globalThis.crypto?.randomUUID?.() ?? 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, char => { const value = Math.floor(Math.random() * 16); return (char === 'x' ? value : value & 3 | 8).toString(16) })
}
