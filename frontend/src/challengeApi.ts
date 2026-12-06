import { apiRequest, streamGet, streamPost, type AiStreamEvent } from './api'
import type { QuestionResponse } from './PracticeTest'

export const QUIZ_CHALLENGE_STAKE = 25
export type SharedChallengeCourse = { id: string; name: string; status: 'in_progress' | 'completed'; opponent_status: 'in_progress' | 'completed'; selection_token: string }
export type ChallengePerson = { selection_token: string; selection_key?: string; display_name: string; match_label: string | null; xp?: number; available_xp?: number; challenge_eligible?: boolean; required_xp?: number; avatar_url?: string | null; status?: 'active' | 'offline'; last_seen_at?: string | null; shared_courses?: SharedChallengeCourse[] }
export type ActiveChallengeUsers = { users: ChallengePerson[]; has_more?: boolean; can_challenge: boolean; available_xp: number; challenge_block_reason: string | null; observed_at?: string }
export type ChallengeCourse = { id: string; name: string; my_match_label: string; status?: 'in_progress' | 'completed' }
export type ChallengeBlock = { challenge_id: string; display_name: string; match_label: string | null; course_name: string }
export type ChallengeNotification = { id: string; challenge_id: string | null; profile_key?: string | null; active_duel?: boolean; kind: 'invitation' | 'results' | 'follow_request' | 'follow_accepted'; title: string; opponent_name: string; challenge_status: string; course_name: string; created_at: string; read_at: string | null }
export type NotificationInbox = { unread_count: number; items: ChallengeNotification[]; total_count: number; next_offset: number | null; read_watermark: string | null; observed_at?: string }
export type ChallengeBank = { available: boolean; eligible_question_count: number; question_count: 5 }
export type ChallengeQuestion = { id: string; prompt: string; options: { id: string; text: string }[]; question_type?: string; question_html?: string; instructions?: string; note?: string; content?: Record<string, unknown> }
export type ChallengeReview = ChallengeQuestion & { correct_response?: QuestionResponse; explanation?: string; my_answer: QuestionResponse | null; opponent_answer?: QuestionResponse | null; is_correct: boolean; xp_change?: number }
export type Challenge = {
  id: string; quiz_title: string; topic: string; question_count: number
  status: 'draft' | 'pending' | 'accepted' | 'declined' | 'expired' | 'completed'
  challenger_first: boolean; sent_at: string | null
  direction: 'sent' | 'received'; course_name: string; opponent: { display_name: string; match_label: string | null }; created_at: string; expires_at: string
  my_submitted: boolean; challenger_submitted?: boolean; blocked_by_me: boolean; active_duel?: boolean; waiting_for_opponent?: boolean; questions?: ChallengeQuestion[]; review?: ChallengeReview[]; review_available?: boolean
  current_question?: number; question_deadline_at?: string | null
  my_current_answer?: QuestionResponse | null; my_current_answer_submitted?: boolean
  opponent_current_answer?: QuestionResponse | null; opponent_current_answer_submitted?: boolean
  results: { my_score: number; opponent_score: number; outcome: 'won' | 'lost' | 'tie' | 'unfinished'; my_finished: boolean; opponent_finished: boolean } | null
  xp_stake?: { unit?: 'XP'; per_question: number; stake: number; status: string; my_delta: number | null; settlement_version?: number; my_earned?: number | null; my_lost?: number | null; reserved_returned?: number | null }
}
const base = '/api/v1/quiz-challenges'
const body = (method: string, value?: unknown) => ({ method, ...(value === undefined ? {} : { body: JSON.stringify(value) }) })
async function notificationWrite(path: string) {
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 10000)
  try { return await apiRequest<{ read: boolean; read_at: string }>(path, { ...body('POST'), signal: controller.signal }) }
  finally { clearTimeout(timeout) }
}
export const challengeApi = {
  recommendations: (courseId = '', name = '', signal?: AbortSignal, limit = 100) => apiRequest<ActiveChallengeUsers>(`${base}/recommendations?${new URLSearchParams({ ...(courseId ? { course_id: courseId } : {}), ...(name.trim() ? { name: name.trim() } : {}), ...(limit === 100 ? {} : { limit: String(limit) }) })}`, { signal }),
  courses: () => apiRequest<ChallengeCourse[]>(`${base}/courses`),
  search: (courseId: string, name: string, signal?: AbortSignal) => apiRequest<ChallengePerson[]>(`${base}/search?course_id=${encodeURIComponent(courseId)}&name=${encodeURIComponent(name.trim())}`, { signal }),
  notifications: (options: { unread_only?: boolean; limit?: number; offset?: number } = {}, signal?: AbortSignal) => apiRequest<NotificationInbox>(`${base}/notifications?${new URLSearchParams(Object.entries(options).map(([key, value]) => [key, String(value)]))}`, { signal }),
  notificationStream: (onEvent: (event: AiStreamEvent) => void, signal?: AbortSignal) => streamGet(`${base}/notifications/stream`, onEvent, signal),
  readAllNotifications: () => notificationWrite(`${base}/notifications/read-all`),
  readNotification: (id: string) => notificationWrite(`${base}/notifications/${encodeURIComponent(id)}/read`),
  explain: (id: string, questionId: string, onEvent: (event: AiStreamEvent) => void, signal?: AbortSignal) => streamPost(`${base}/${encodeURIComponent(id)}/questions/${encodeURIComponent(questionId)}/explain`, undefined, onEvent, signal),
  practiceBank: (courseId: string) => apiRequest<ChallengeBank>(`${base}/practice-bank?course_id=${encodeURIComponent(courseId)}`),
  history: (direction: string, page: number) => apiRequest<Challenge[]>(`${base}?direction=${direction}&limit=50&offset=${page * 50}`),
  get: (id: string) => apiRequest<Challenge>(`${base}/${encodeURIComponent(id)}`),
  create: (course_id: string, recipient_token: string, requestId?: string) => apiRequest<Challenge>(base, body('POST', { course_id, recipient_token, question_count: 5, ...(requestId ? { request_id: requestId } : {}) })),
  decide: (id: string, decision: 'accept' | 'decline') => apiRequest<Challenge>(`${base}/${encodeURIComponent(id)}/decision`, body('POST', { decision })),
  submit: (id: string, answers: Record<string, QuestionResponse>) => apiRequest<Challenge>(`${base}/${encodeURIComponent(id)}/submit`, body('POST', { answers: Object.entries(answers).map(([question_id, response]) => ({ question_id, response })) })),
  blocks: () => apiRequest<ChallengeBlock[]>(`${base}/blocks`),
  block: (id: string, blocked: boolean) => apiRequest<{ blocked: boolean }>(`${base}/${encodeURIComponent(id)}/block`, body(blocked ? 'PUT' : 'DELETE')),
  report: (id: string, reason: string) => apiRequest<{ reported: boolean; ticket_id: string }>(`${base}/${encodeURIComponent(id)}/report`, body('POST', { reason })),
}
