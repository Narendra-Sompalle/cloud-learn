import type { CatalogPath, CatalogResponse } from '@/types/catalog'
import type { LevelReward } from './learner'
import { File, Paths } from 'expo-file-system'
import * as Sharing from 'expo-sharing'
import { Platform } from 'react-native'

const configuredBaseUrl = (process.env.EXPO_PUBLIC_API_BASE_URL ?? '').replace(/\/$/, '')
// Metro proxies browser preview requests so HttpOnly cookies stay first-party.
const baseUrl = Platform.OS === 'web' && __DEV__ ? '' : configuredBaseUrl
const webOrigin = process.env.EXPO_PUBLIC_WEB_ORIGIN?.replace(/\/$/, '')
  ?? (/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(configuredBaseUrl) ? 'http://localhost:5173' : undefined)

type ErrorPayload = { detail?: string; error?: { message?: string } }
const errorMessage = (payload: ErrorPayload | null, fallback: string) => payload?.error?.message ?? (typeof payload?.detail === 'string' ? payload.detail : fallback)

export type AccountUser = { id: string; email: string; learner_id: string; display_name: string | null; is_admin: boolean; expires_at?: string | null }
export const TERMS_VERSION = '2026-11-21.4'
export type LearnerProgress = { active_path_id: string | null; topic_status: Record<string, string>; paths?: { path_id: string; status: string; completed_at: string | null }[] }
export type QuizOption = { id: string; option_text: string; position: number }
export type QuizQuestion = { id: string; kind: string; prompt: string; concept: string; position: number; options: QuizOption[] }
export type QuizDetail = { id: string; topic_id: string; title: string; pass_percent: number; questions: QuizQuestion[] }
export type QuizResult = { attempt_id: string; path_id: string | null; score: number; total: number; passed: boolean; pass_percent: number; answers: { question_id: string; concept: string; correct: boolean; selected_option_id: string; correct_option_id: string; explanation: string; choice_feedback: { option_id: string; explanation: string }[] }[]; xp_awarded: number; level_reward?: LevelReward | null }

export class ApiError extends Error {
  constructor(message: string, readonly status?: number) {
    super(message)
    this.name = 'ApiError'
  }
}

const expiryListeners = new Set<() => void>()
export function subscribeToAuthExpiry(listener: () => void) {
  expiryListeners.add(listener)
  return () => { expiryListeners.delete(listener) }
}

export function notifyAuthExpiry() { expiryListeners.forEach(listener => listener()) }
export function apiConnection(path: string, init: RequestInit = {}) {
  if (!configuredBaseUrl) throw new ApiError('Set EXPO_PUBLIC_API_BASE_URL to a backend address reachable from this device.')
  return { url: `${baseUrl}${path}`, init: { ...init, credentials: 'include' as const, headers: { Accept: 'application/json', ...(init.body ? { 'Content-Type': 'application/json' } : {}), ...(Platform.OS !== 'web' && webOrigin ? { Origin: webOrigin } : {}), ...init.headers } } }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  if (!configuredBaseUrl) {
    throw new ApiError('Set EXPO_PUBLIC_API_BASE_URL to a backend address reachable from this device.')
  }

  let response: Response
  const controller = new AbortController()
  let timedOut = false
  const forwardAbort = () => controller.abort()
  init.signal?.addEventListener('abort', forwardAbort)
  if (init.signal?.aborted) controller.abort()
  const timeout = setTimeout(() => { timedOut = true; controller.abort() }, 30000)
  try {
    const connection = apiConnection(path, { ...init, signal: controller.signal })
    response = await fetch(connection.url, connection.init)
  } catch {
    if (timedOut) throw new ApiError('Cloudpath took too long to respond. Refresh before retrying a saved action.')
    throw new ApiError('Could not reach Cloudpath. Check the API address and your network connection.')
  } finally {
    clearTimeout(timeout)
    init.signal?.removeEventListener('abort', forwardAbort)
  }

  if (response.status === 204 && response.ok) return undefined as T
  const contentType = response.headers.get('content-type')?.toLowerCase() ?? ''
  if (!/(?:\bjson\b|\+json\b)/.test(contentType)) {
    throw new ApiError(Platform.OS === 'web' && __DEV__
      ? 'This Expo preview is serving a web page instead of API data. Stop the old Expo server, restart it from the mobile folder, then reload this page.'
      : 'The API address returned an unexpected response. Check the API host and try again.', response.status)
  }
  let payload: unknown
  try { payload = await response.json() }
  catch { throw new ApiError('The API returned unreadable JSON data. Refresh the app and check the API connection.', response.status) }
  if (!response.ok) {
    if (response.status === 401 && !path.startsWith('/api/v1/auth/')) {
      notifyAuthExpiry()
    }
    throw new ApiError(errorMessage(payload as ErrorPayload | null, `Cloudpath returned an error (${response.status}).`), response.status)
  }
  return payload as T
}

export async function getCatalog(): Promise<CatalogPath[]> {
  const result = await request<CatalogResponse | CatalogPath[]>('/api/v1/public/catalog')
  if (Array.isArray(result)) return result
  return Array.isArray(result.items) ? result.items : []
}

export async function getLearnerCatalog(): Promise<CatalogPath[]> {
  const result = await request<CatalogResponse>('/api/v1/catalog')
  const providers = new Map((result.providers ?? []).map(provider => [provider.id, provider.name]))
  return Array.isArray(result.paths) ? result.paths.map(path => ({
    ...path,
    provider_name: path.provider_name ?? path.provider ?? providers.get(path.provider_id ?? ''),
  })) : []
}

export function assetUrl(value?: string | null): string | undefined {
  if (!value) return undefined
  try {
    const origin = Platform.OS === 'web' && __DEV__ ? globalThis.location?.origin : configuredBaseUrl
    const url = new URL(value, `${origin}/`)
    return ['http:', 'https:'].includes(url.protocol) ? url.toString() : undefined
  } catch { return undefined }
}

export async function getSession(): Promise<AccountUser> {
  const user = await request<AccountUser>('/api/v1/auth/me')
  if (!user?.id || !user?.learner_id) throw new ApiError('The API session response is missing the account or learner ID.')
  return user
}

export async function signIn(email: string, password: string): Promise<AccountUser> {
  const result = await request<{ user: AccountUser }>('/api/v1/auth/login', { method: 'POST', body: JSON.stringify({ email: email.trim(), password }) })
  if (!result?.user?.id || !result.user.learner_id) throw new ApiError('The API login response is missing the account or learner ID.')
  return result.user
}

export async function signUp(email: string, password: string, displayName: string, acceptedTerms: boolean): Promise<AccountUser> {
  const result = await request<{ user: AccountUser }>('/api/v1/auth/signup', {
    method: 'POST',
    body: JSON.stringify({ email: email.trim(), password, display_name: displayName.trim(), accepted_terms: acceptedTerms, terms_version: TERMS_VERSION }),
  })
  if (!result?.user?.id || !result.user.learner_id) throw new ApiError('The API signup response is missing the account or learner ID.')
  return result.user
}

export async function signOut(): Promise<void> {
  await request<void>('/api/v1/auth/logout', { method: 'POST' })
}

export async function getProgress(learnerId: string): Promise<LearnerProgress> {
  return request<LearnerProgress>(`/api/v1/learners/${encodeURIComponent(learnerId)}/progress`)
}

export async function setActivePath(learnerId: string, pathId: string): Promise<void> {
  await request(`/api/v1/learners/${encodeURIComponent(learnerId)}/active-path?path_id=${encodeURIComponent(pathId)}`, { method: 'PUT' })
}

export async function updateTopicProgress(learnerId: string, pathId: string, topicId: string, status: 'learning' | 'needs_review' | 'mastered' | 'not_started'): Promise<void> {
  await request(`/api/v1/learners/${encodeURIComponent(learnerId)}/progress/${encodeURIComponent(pathId)}/${encodeURIComponent(topicId)}`, { method: 'PUT', body: JSON.stringify({ status }) })
}

export async function getSavedTopics(learnerId: string): Promise<{ topic_id: string }[]> {
  return request(`/api/v1/learners/${encodeURIComponent(learnerId)}/saved-topics`)
}

export async function toggleSavedTopic(learnerId: string, topicId: string): Promise<boolean> {
  const result = await request<{ saved: boolean }>(`/api/v1/learners/${encodeURIComponent(learnerId)}/saved-topics/${encodeURIComponent(topicId)}`, { method: 'PUT' })
  return Boolean(result.saved)
}

export async function getTopicQuizzes(topicId: string): Promise<{ id: string; title: string }[]> {
  return request(`/api/v1/quizzes?topic_id=${encodeURIComponent(topicId)}&limit=100`)
}

export async function getQuiz(quizId: string): Promise<QuizDetail> {
  return request<QuizDetail>(`/api/v1/quizzes/${encodeURIComponent(quizId)}`)
}

export async function submitQuiz(quizId: string, learnerId: string, pathId: string, answers: { question_id: string; option_id: string }[]): Promise<QuizResult> {
  return request<QuizResult>(`/api/v1/quizzes/${encodeURIComponent(quizId)}/attempts?learner_id=${encodeURIComponent(learnerId)}`, {
    method: 'POST', body: JSON.stringify({ path_id: pathId, answers }),
  })
}

export async function getLearnerCertificates(learnerId: string): Promise<Record<string, unknown>[]> {
  return request(`/api/v1/learners/${encodeURIComponent(learnerId)}/certificates`)
}

export async function exportCertificatePdf(learnerId: string, certificateId: string): Promise<void> {
  if (!configuredBaseUrl) throw new ApiError('Set EXPO_PUBLIC_API_BASE_URL before exporting certificates.')
  const path = `/api/v1/learners/${encodeURIComponent(learnerId)}/certificates/${encodeURIComponent(certificateId)}/download`
  let response: Response
  try { response = await fetch(`${baseUrl}${path}`, { credentials: 'include', headers: { Accept: 'application/pdf' } }) }
  catch { throw new ApiError('Could not reach Cloudpath to export this certificate.') }
  if (!response.ok) {
    const detail = await response.json().catch(() => null) as ErrorPayload | null
    throw new ApiError(errorMessage(detail, `Certificate export failed (${response.status}).`), response.status)
  }
  if (!response.headers.get('content-type')?.toLowerCase().includes('application/pdf')) throw new ApiError('The server did not return a PDF certificate.')
  const declaredSize = Number(response.headers.get('content-length') ?? 0)
  if (declaredSize > 15 * 1024 * 1024) throw new ApiError('This certificate file is larger than the supported 15 MB limit.')
  const bytes = new Uint8Array(await response.arrayBuffer())
  if (bytes.length < 5 || bytes.length > 15 * 1024 * 1024 || String.fromCharCode(...bytes.subarray(0, 4)) !== '%PDF') throw new ApiError('The certificate PDF is empty or invalid.')
  if (!(await Sharing.isAvailableAsync())) throw new ApiError('The system share sheet is unavailable on this device.')
  const file = new File(Paths.cache, `cloudpath-certificate-${certificateId}-${Date.now()}.pdf`)
  await file.write(bytes)
  try { await Sharing.shareAsync(file.uri, { mimeType: 'application/pdf', dialogTitle: 'Export certificate' }) }
  finally { if (file.exists) file.delete() }
}

export async function createCertificateShare(learnerId: string, certificateId: string, includeName: boolean): Promise<{ id: string; url: string; page_url: string; expires_at: string | null }> {
  const expires = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString()
  return request(`/api/v1/learners/${encodeURIComponent(learnerId)}/progress-shares`, {
    method: 'POST', body: JSON.stringify({
      certificate_id: certificateId,
      fields: { certificate_number: true, course_title: true, provider_name: true, learner_display_name: includeName, score: true, issued_at: true, expires_at: true },
      expires_at: expires,
    }),
  })
}

export async function revokeCertificateShare(learnerId: string, shareId: string): Promise<void> {
  await request(`/api/v1/learners/${encodeURIComponent(learnerId)}/progress-shares/${encodeURIComponent(shareId)}`, { method: 'DELETE' })
}

export async function getExternalCertifications(learnerId: string): Promise<Record<string, unknown>[]> {
  return request(`/api/v1/learners/${encodeURIComponent(learnerId)}/certifications`)
}

export async function addExternalCertification(learnerId: string, body: Record<string, unknown>): Promise<Record<string, unknown>> {
  return request(`/api/v1/learners/${encodeURIComponent(learnerId)}/certifications`, { method: 'POST', body: JSON.stringify(body) })
}

export async function deleteExternalCertification(learnerId: string, certificationId: string): Promise<void> {
  return request(`/api/v1/learners/${encodeURIComponent(learnerId)}/certifications/${encodeURIComponent(certificationId)}`, { method: 'DELETE' })
}

export async function getLearnerDashboard(learnerId: string): Promise<Record<string, any>> {
  const params = new URLSearchParams({ timezone_offset_minutes: String(-new Date().getTimezoneOffset()), goal_days: '4', activity_limit: '10' })
  return request(`/api/v1/learners/${encodeURIComponent(learnerId)}/dashboard?${params.toString()}`)
}

export async function getStudyGoal(learnerId: string): Promise<{ weekly_minutes: number; timezone: string; reminders_enabled: boolean; reminder_time: string | null; reminder_channel: string | null }> {
  return request(`/api/v1/learners/${encodeURIComponent(learnerId)}/study-goal`)
}

export async function updateStudyGoal(learnerId: string, goal: { weekly_minutes: number; timezone: string; reminders_enabled: boolean; reminder_time: string | null; reminder_channel: string | null }): Promise<void> {
  await request(`/api/v1/learners/${encodeURIComponent(learnerId)}/study-goal`, { method: 'PUT', body: JSON.stringify(goal) })
}

export async function changePassword(currentPassword: string, newPassword: string): Promise<{ revoked_sessions: number }> {
  return request('/api/v1/auth/password', { method: 'POST', body: JSON.stringify({ current_password: currentPassword, new_password: newPassword }) })
}

export type PracticeExam = { id: string; provider_name: string; exam_code: string | null; name: string; level: string; availability: string; question_bank_available: boolean; question_count: number }
export type PracticeQuestion = { id: string; source_question_number?: number | null; question_type: string; prompt: string; instructions?: string | null; note?: string | null; content?: Record<string, any>; question_html?: string | null; options: { id: string; text: string; label?: string | null }[]; concept?: string; difficulty?: string }
export type PracticeAttempt = { id: string; mode: 'learning' | 'exam'; status: string; total_questions: number; questions: PracticeQuestion[] }
export type PracticeResult = { attempt_id: string; score: number; total_questions: number; passed: boolean; pass_threshold: number; answers: { question_id: string; is_correct: boolean; selected_option_ids: string[]; correct_option_ids: string[]; explanation: string | null; response?: unknown; correct_response?: unknown; selected_option_id?: string | null; correct_option_id?: string | null }[]; completed_at?: string }

export async function getPracticeExams(): Promise<PracticeExam[]> {
  return request('/api/v1/exams')
}

export async function getPracticeQuestionBank(examId: string): Promise<PracticeQuestion[]> {
  const questions: PracticeQuestion[] = []
  for (let offset = 0; ; offset += 100) {
    const page = await request<{ items: PracticeQuestion[]; pagination: { total: number; limit: number; offset: number } }>(`/api/v1/exams/${encodeURIComponent(examId)}/question-bank?limit=100&offset=${offset}`)
    questions.push(...page.items)
    if (page.items.length < 100 || questions.length >= page.pagination.total) return questions
  }
}

export async function startPracticeAttempt(learnerId: string, examId: string, questionCount: number, questionOffset = 0): Promise<PracticeAttempt> {
  return request(`/api/v1/learners/${encodeURIComponent(learnerId)}/practice-tests`, {
    method: 'POST', body: JSON.stringify({ mode: 'exam', exam_id: examId, question_count: questionCount, question_offset: questionOffset }),
  })
}

export async function submitPracticeAttempt(attemptId: string, answers: { question_id: string; selected_option_id?: string; selected_option_ids?: string[]; response?: unknown }[]): Promise<PracticeResult> {
  // The backend grades choice IDs and structured answer areas through different
  // fields, matching the existing web client's practice submission contract.
  const payload = answers.map(answer => typeof answer.response === 'string'
    ? { question_id: answer.question_id, selected_option_id: answer.response }
    : Array.isArray(answer.response)
      ? { question_id: answer.question_id, selected_option_ids: answer.response }
      : answer)
  return request(`/api/v1/practice-tests/${encodeURIComponent(attemptId)}/submit`, { method: 'POST', body: JSON.stringify({ answers: payload }) })
}

export type DiscussionQuestion = { id: string; title: string; body: string; author_name: string; avatar_url?: string | null; answer_count: number; votes: number; voted?: boolean; tags: string[]; course?: { name: string } | null; course_name?: string | null; created_at: string; is_owner?: boolean; can_delete?: boolean }
export type DiscussionAnswer = { id?: string; question_id?: string; body: string; author_name: string; avatar_url?: string | null; votes: number; voted?: boolean; created_at: string; is_owner?: boolean; can_delete?: boolean }
export type DiscussionSort = 'trending' | 'newest' | 'unanswered'
export async function getDiscussionPage(signedIn: boolean, options: { sort?: DiscussionSort; search?: string; tag?: string; offset?: number } = {}): Promise<{ items: DiscussionQuestion[]; next_offset?: number | null }> {
  const params = new URLSearchParams({ limit: signedIn ? '20' : '50' })
  if (signedIn) { params.set('sort', options.sort ?? 'trending'); params.set('offset', String(options.offset ?? 0)); if (options.search) params.set('search', options.search); if (options.tag) params.set('tag', options.tag) }
  return request(`/api/v1/discussions${signedIn ? '' : '/public'}?${params}`)
}
export function getDiscussionAnswerPage(id: string, signedIn: boolean, sort: 'votes' | 'newest' = 'votes', offset = 0): Promise<{ items: DiscussionAnswer[]; next_offset?: number | null }> {
  return request(`/api/v1/discussions/${signedIn ? '' : 'public/'}${encodeURIComponent(id)}/answers?${new URLSearchParams({ sort, limit: '20', offset: String(offset) })}`)
}

export async function getDiscussions(userSignedIn: boolean): Promise<DiscussionQuestion[]> {
  const data = await request<{ items: DiscussionQuestion[] }>(userSignedIn ? '/api/v1/discussions?sort=trending&limit=30&offset=0' : '/api/v1/discussions/public?limit=30')
  return data.items ?? []
}

export async function createDiscussion(title: string, body: string, tags: string[]): Promise<DiscussionQuestion> {
  return request('/api/v1/discussions', { method: 'POST', body: JSON.stringify({ title, body, tags, course_id: null }) })
}

export async function getDiscussion(id: string, signedIn: boolean): Promise<DiscussionQuestion> {
  return request(`/api/v1/discussions/${signedIn ? '' : 'public/'}${encodeURIComponent(id)}`)
}

export async function getDiscussionAnswers(id: string, signedIn: boolean): Promise<DiscussionAnswer[]> {
  const data = await request<{ items: DiscussionAnswer[] }>(`/api/v1/discussions/${signedIn ? '' : 'public/'}${encodeURIComponent(id)}/answers?sort=votes&limit=50&offset=0`)
  return data.items ?? []
}

export async function addDiscussionAnswer(id: string, body: string): Promise<void> {
  await request(`/api/v1/discussions/${encodeURIComponent(id)}/answers`, { method: 'POST', body: JSON.stringify({ body }) })
}

export async function voteDiscussion(id: string, voted: boolean, answerId?: string): Promise<void> {
  await request(`/api/v1/discussions/${encodeURIComponent(id)}${answerId ? `/answers/${encodeURIComponent(answerId)}` : ''}/vote`, { method: 'PUT', body: JSON.stringify({ voted }) })
}

export type SupportTicket = { id: string; category: string; subject: string; message: string; status: string; created_at: string; replies: { id: string; body: string; created_at: string }[] }

export async function getHelpArticles(query = ''): Promise<Record<string, unknown>[]> {
  const result = await request<Record<string, unknown>[] | { items: Record<string, unknown>[] }>(`/api/v1/help/articles?query=${encodeURIComponent(query)}`)
  return Array.isArray(result) ? result : result.items ?? []
}

export async function getSupportTickets(learnerId: string): Promise<SupportTicket[]> {
  return request(`/api/v1/learners/${encodeURIComponent(learnerId)}/support-tickets`)
}

export async function createSupportTicket(learnerId: string, body: { category: string; subject: string; message: string }): Promise<SupportTicket> {
  return request(`/api/v1/learners/${encodeURIComponent(learnerId)}/support-tickets`, { method: 'POST', body: JSON.stringify(body) })
}

export function pathTopics(path: CatalogPath): NonNullable<CatalogPath['topics']> {
  return path.topics ?? path.ordered_topics ?? []
}

export function pathTitle(path: CatalogPath): string {
  return path.name ?? path.title ?? 'Learning path'
}

export function pathProvider(path: CatalogPath): string {
  return path.provider_name ?? path.provider ?? 'Cloud certification'
}

export function pathHours(path: CatalogPath): number {
  return Number(path.hours ?? path.estimated_hours ?? 0)
}

export type LeaderboardPeriod = 'daily' | 'overall'
export type Leader = { rank: number; display_name: string; earned: number; score?: number; avatar_url?: string | null; is_me?: boolean; profile_key?: string | null; level?: string; match_label?: string | null; is_demo?: boolean }
export type Leaderboard = { items: Leader[]; next_offset?: number | null; my_rank?: number | null; my_score?: number; metric?: 'available_balance' | 'earned'; date?: string | null; timezone?: string }
export type LeaderboardCourse = { id: string; name: string; status?: string }
export function getLeaderboardCourses(): Promise<LeaderboardCourse[]> {
  // This existing enrollment endpoint uses the same permission check as course rankings.
  return request('/api/v1/quiz-challenges/courses')
}
export function getLeaderboard(signedIn: boolean, period: LeaderboardPeriod = 'daily', offset = 0, courseId?: string): Promise<Leaderboard> {
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
  const params = new URLSearchParams({ timezone, limit: signedIn ? '25' : '50' })
  if (signedIn) {
    params.set('period', period)
    params.set('offset', String(offset))
    if (courseId) params.set('course_id', courseId)
  }
  return request(`/api/v1/coins/${signedIn ? 'leaderboard' : 'public-leaderboard'}?${params}`)
}

export type CertificationStep = { id: string; credential_id: string | null; name: string; exam: string; exam_code?: string | null; note: string; url: string; optional: boolean; required: boolean }
export type CertificationJourney = { id: string; provider_id: string; area: string | null; role: string; title: string; summary: string; steps: CertificationStep[] }
export type Credential = { id: string; provider_id: string; code: string | null; name: string; url: string | null; note: string | null; status: string; status_note: string | null; prerequisite_credential_ids: string[] }
export type CredentialDirectory = { items: { provider_id: string; area: string; level: string; items: Credential[] }[]; pagination: { total: number; offset: number; limit: number } }
export function getProviders(): Promise<{ id: string; name: string }[]> { return request('/api/v1/providers') }
export async function getCertificationJourneys(): Promise<CertificationJourney[]> {
  const all: CertificationJourney[] = []
  for (let offset = 0; ; offset += 100) {
    const page = await request<CertificationJourney[]>(`/api/v1/certification-journeys?limit=100&offset=${offset}`)
    all.push(...page)
    if (page.length < 100) return all
  }
}
export function getCredentialDirectory(providerId: string, search = '', offset = 0): Promise<CredentialDirectory> {
  const params = new URLSearchParams({ provider_id: providerId, search, limit: '100', offset: String(offset) })
  return request(`/api/v1/credential-directory?${params}`)
}

// Additional native feature services share this exact transport and cookie policy.
export { request as apiRequest }

export type PracticeHistory = { id: string; exam_id: string | null; mode: string; question_offset: number; score: number; total_questions: number; score_percentage: number; passed: boolean; pass_threshold: number; completed_at: string }
export function getPracticeHistory(learnerId: string, examId?: string, offset = 0): Promise<PracticeHistory[]> {
  const params = new URLSearchParams({ limit: '100', offset: String(offset), ...(examId ? { exam_id: examId } : {}) })
  return request(`/api/v1/learners/${encodeURIComponent(learnerId)}/practice-tests?${params}`)
}
export function getPracticeReview(learnerId: string, attemptId: string): Promise<{ id: string; mode: 'exam' | 'learning'; status: string; total_questions: number; questions: PracticeQuestion[]; result: PracticeResult }> {
  return request(`/api/v1/learners/${encodeURIComponent(learnerId)}/practice-tests/${encodeURIComponent(attemptId)}`)
}

export function getTopic(topicId: string): Promise<import('@/types/catalog').CatalogTopic> {
  return request(`/api/v1/topics/${encodeURIComponent(topicId)}`)
}
