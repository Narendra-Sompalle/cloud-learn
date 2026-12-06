/** Typed-by-contract HTTP client for the public Cloudpath API. */
import type { ExamQuestionBankPage } from './types'
import { cartoonTraitsForApi, type ExplorerAppearance } from './adventure/appearance'
import type { CartoonTraits } from './adventure/cartoonEngine'
const API_BASE_URL = (import.meta.env.DEV ? '' : import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/$/, '')

export function profileAvatarUrl(path: string | null | undefined): string | undefined {
  // Profile pictures must come from the Cloudpath API, never arbitrary URLs.
  return path && /^\/api\/v1\/learner-profiles\/(?:public\/)?[a-f0-9]{32}\/avatar(?:\?v=[a-f0-9]{12})?$/.test(path)
    ? `${API_BASE_URL}${path}`
    : undefined
}

export type SocialProvider = { id: 'google' | 'facebook' | 'apple'; name: string; enabled: boolean }
export function socialLoginUrl(provider: SocialProvider['id'], termsVersion?: string): string {
  const query = termsVersion ? `?terms_version=${encodeURIComponent(termsVersion)}` : ''
  return `${API_BASE_URL}/api/v1/auth/oauth/${provider}/start${query}`
}

export type ApiRecord = Record<string, any>
export type PageQuery = { limit?: number; offset?: number }
export type DashboardQuery = { week_start?: string; timezone_offset_minutes?: number; goal_days?: number; activity_limit?: number }
export type WeeklyStreak = {
  week_start: string
  week_end: string
  goal_days: number
  active_days_count: number
  current_streak_days: number
  days: { date: string; is_active: boolean }[]
}
export type ActivityQuery = { from_date?: string; to_date?: string; timezone_offset_minutes?: number; limit?: number; offset?: number }
export type AiUsageTopUpPackage = { package_id: string; name: string; tokens: number; amount_minor: number; currency: string }
export type AiUsageSummary = {
  premium_active?: boolean
  premium_expires_at?: string | null
  review_tokens_remaining?: number
  avatar_generations_remaining?: number
  review_ai_enabled?: boolean
  avatar_ai_enabled?: boolean
  period_start: string
  period_end: string
  included_token_limit: number
  included_tokens_used: number
  included_tokens_remaining: number
  purchased_tokens_remaining: number
  total_tokens_remaining: number
  included_usage_percent: number
  ai_enabled: boolean
  active_alert_threshold: 80 | 90 | 95 | 100 | null
  block_reason: string | null
  available_top_ups: AiUsageTopUpPackage[]
}
export type AiUsageLedgerItem = {
  id: string
  created_at: string
  feature: string
  model: string | null
  input_tokens: number
  output_tokens: number
  total_tokens: number
  charged_to: 'included' | 'purchased'
}
export type AiUsageLedger = { items: AiUsageLedgerItem[]; next_offset: number | null }
export function isAiUsageSummary(value: unknown): value is AiUsageSummary {
  if (!value || typeof value !== 'object') return false
  const summary = value as Partial<AiUsageSummary>
  const nonNegativeInteger = (item: unknown): item is number => Number.isInteger(item) && Number(item) >= 0
  const validDate = (item: unknown) => typeof item === 'string' && Number.isFinite(Date.parse(item))
  const validThreshold = summary.active_alert_threshold === null || [80, 90, 95, 100].includes(summary.active_alert_threshold as number)
  const validPackages = Array.isArray(summary.available_top_ups) && summary.available_top_ups.every(item =>
    !!item && typeof item.package_id === 'string' && !!item.package_id &&
    typeof item.name === 'string' && !!item.name &&
    nonNegativeInteger(item.tokens) && item.tokens > 0 &&
    nonNegativeInteger(item.amount_minor) &&
    typeof item.currency === 'string' && /^[A-Z]{3}$/.test(item.currency),
  )
  return validDate(summary.period_start) &&
    validDate(summary.period_end) &&
    nonNegativeInteger(summary.included_token_limit) &&
    nonNegativeInteger(summary.included_tokens_used) &&
    nonNegativeInteger(summary.included_tokens_remaining) &&
    nonNegativeInteger(summary.purchased_tokens_remaining) &&
    nonNegativeInteger(summary.total_tokens_remaining) &&
    typeof summary.included_usage_percent === 'number' &&
    Number.isFinite(summary.included_usage_percent) &&
    summary.included_usage_percent >= 0 && summary.included_usage_percent <= 100 &&
    typeof summary.ai_enabled === 'boolean' &&
    validThreshold &&
    (summary.block_reason === null || typeof summary.block_reason === 'string') &&
    validPackages &&
    !(summary.ai_enabled && summary.total_tokens_remaining === 0)
}
export function isAiUsageLedger(value: unknown): value is AiUsageLedger {
  if (!value || typeof value !== 'object') return false
  const ledger = value as Partial<AiUsageLedger>
  const nonNegativeInteger = (item: unknown): item is number => typeof item === 'number' && Number.isInteger(item) && item >= 0
  return Array.isArray(ledger.items) && ledger.items.every(item =>
    !!item && typeof item.id === 'string' &&
    typeof item.created_at === 'string' && Number.isFinite(Date.parse(item.created_at)) &&
    typeof item.feature === 'string' &&
    (item.model === null || typeof item.model === 'string') &&
    nonNegativeInteger(item.input_tokens) &&
    nonNegativeInteger(item.output_tokens) &&
    nonNegativeInteger(item.total_tokens) &&
    (item.charged_to === 'included' || item.charged_to === 'purchased'),
  ) && (ledger.next_offset === null || nonNegativeInteger(ledger.next_offset))
}
const json = (method: string, body?: unknown): RequestInit => ({ method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })

export class ApiError extends Error {
  constructor(message: string, readonly status: number, readonly fieldErrors: Record<string, string> = {}, readonly code?: string) { super(message); this.name = 'ApiError' }
}

export type AiStreamEvent = { event: string; data: ApiRecord | string }
export type ChatHistoryItem = { role: 'user' | 'assistant'; content: string }
export type StudyGoal = { weekly_minutes: number; timezone: string; reminders_enabled: boolean; reminder_time: string | null; reminder_channel: string | null; completed_minutes?: number | null }
export type StudyPlan = { path_id: string; target_date: string; weekly_minutes: number; available_days: number[]; items: { topic_id: string; title: string; date: string; estimated_minutes: number; status: string }[] }

export async function streamPost(path: string, body: unknown, onEvent: (event: AiStreamEvent) => void, signal?: AbortSignal): Promise<void> {
  return streamRequest('POST', path, body, onEvent, signal)
}

export async function streamGet(path: string, onEvent: (event: AiStreamEvent) => void, signal?: AbortSignal): Promise<void> {
  return streamRequest('GET', path, undefined, onEvent, signal)
}

async function streamRequest(method: 'GET' | 'POST', path: string, body: unknown, onEvent: (event: AiStreamEvent) => void, signal?: AbortSignal): Promise<void> {
  let response: Response
  try {
    response = await fetch(`${API_BASE_URL}${path}`, { method, credentials: 'include', cache: 'no-store', signal, headers: { ...(method === 'POST' ? { 'Content-Type': 'application/json' } : {}), Accept: 'text/event-stream' }, body: JSON.stringify(body) })
  } catch {
    if (signal?.aborted) throw new DOMException('Request cancelled', 'AbortError')
    throw new Error('Could not reach Cloud Learning. Check VITE_API_BASE_URL and that the service is running.')
  }
  if (!response.ok) {
    const detail = await response.text().catch(() => '')
    if (response.status === 401) window.dispatchEvent(new Event('cloudpath:unauthorized'))
    let message = detail || 'The service could not complete this request.'
    let code = ''
    try {
      const body = JSON.parse(detail) as ApiRecord
      message = body.error?.message ?? body.detail ?? body.message ?? message
      code = String(body.error?.code ?? body.code ?? '')
    } catch { /* Non-JSON error bodies are surfaced as returned by the API. */ }
    throw new ApiError(`Streaming request failed (${response.status})${code ? ` · ${code}` : ''}: ${message}`, response.status)
  }
  if (!response.body) throw new Error('Cloud Learning did not return a readable response stream.')

  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let receivedDone = false
  const dispatch = (frame: string) => {
    let event = 'message'
    const data: string[] = []
    for (const line of frame.split(/\r?\n/)) {
      if (line.startsWith('event:')) event = line.slice(6).trim()
      else if (line.startsWith('data:')) data.push(line.slice(5).trimStart())
    }
    if (!data.length) {
      if (event === 'done') {
        receivedDone = true
        onEvent({ event, data: '' })
      } else if (event === 'error') throw new Error('The service reported an error.')
      return
    }
    const raw = data.join('\n')
    let value: ApiRecord | string = raw
    try { value = JSON.parse(raw) as ApiRecord } catch { /* SSE data can also be plain text. */ }
    if (event === 'error') {
      const message = typeof value === 'string' ? value : String(value.message ?? value.error ?? 'The service reported an error.')
      throw new Error(message)
    }
    onEvent({ event, data: value })
    if (event === 'done') receivedDone = true
  }

  try {
    while (!receivedDone) {
      const { value, done } = await reader.read()
      buffer += decoder.decode(value, { stream: !done })
      const frames = buffer.split(/\r?\n\r?\n/)
      buffer = frames.pop() ?? ''
      for (const frame of frames) {
        dispatch(frame)
        if (receivedDone) break
      }
      if (done) {
        if (buffer.trim()) dispatch(buffer)
        break
      }
    }
  } finally {
    if (!receivedDone) await reader.cancel().catch(() => undefined)
    reader.releaseLock()
  }
  if (!receivedDone) throw new Error('The response stream ended before completion.')
}

async function apiResponse(path: string, init: RequestInit = {}): Promise<Response> {
  let response: Response
  try {
    response = await fetch(`${API_BASE_URL}${path}`, { ...init, cache: init.cache ?? 'no-store', credentials: 'include', headers: { ...(init.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }), ...init.headers } })
  } catch {
    throw new Error('Could not reach Cloud Learning. Check VITE_API_BASE_URL and that the service is running.')
  }
  if (!response.ok) {
    let message = `Cloud Learning returned an error (${response.status}).`
    let code: string | undefined
    const fieldErrors: Record<string, string> = {}
    try {
      const body = await response.json() as ApiRecord
      if (typeof body.error?.code === 'string') code = body.error.code
      const detailRows = body.error?.field_errors ?? body.error?.details ?? body.field_errors ?? body.errors ?? (Array.isArray(body.detail) ? body.detail : null)
      const friendlyReason = (reason: unknown) => {
        const value = String(reason ?? '').toLowerCase()
        if (value.includes('required') || value.includes('missing')) return 'This field is required.'
        if (value.includes('uuid') || value.includes('valid existing')) return 'Choose a valid existing item.'
        if (value.includes('url')) return 'Enter a valid URL.'
        if (value.includes('too_short') || value.includes('min_length')) return 'Enter a longer value.'
        if (value.includes('too_long') || value.includes('max_length')) return 'This value is too long.'
        return 'Check this value.'
      }
      const baseMessage = typeof body.error?.message === 'string' ? body.error.message : typeof body.message === 'string' ? body.message : response.status === 422 ? 'Request validation failed.' : typeof body.detail === 'string' ? body.detail : message
      if (Array.isArray(detailRows) && detailRows.length) {
        for (const detail of detailRows) {
          if (!detail || typeof detail !== 'object') continue
          const location = Array.isArray(detail.loc) ? detail.loc.filter((part: unknown) => !['body', 'metadata'].includes(String(part))).join('.') : ''
          const reason = detail.msg ?? detail.message
          if (location && reason) fieldErrors[location] = friendlyReason(reason)
        }
        message = Object.keys(fieldErrors).length ? 'Some fields need attention. Check the highlighted fields.' : baseMessage
      } else if (detailRows && typeof detailRows === 'object') {
        for (const [field, value] of Object.entries(detailRows)) {
          const detail = Array.isArray(value) ? value[0] : value
          fieldErrors[field.replace(/^body\.?/, '').replace(/^metadata\.?/, '')] = response.status === 409 ? String(detail) : friendlyReason(detail)
        }
        message = Object.keys(fieldErrors).length ? 'Some fields need attention. Check the highlighted fields.' : baseMessage
      } else message = baseMessage
    } catch { /* Keep the HTTP status message for non-JSON errors. */ }
    if (response.status === 401) window.dispatchEvent(new Event('cloudpath:unauthorized'))
    throw new ApiError(message, response.status, fieldErrors, code)
  }
  return response
}

export async function apiRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await apiResponse(path, init)
  if (path !== '/health/ready' && typeof window !== 'undefined') window.dispatchEvent(new Event('cloudpath:api-connected'))
  if (response.status === 204) return undefined as T
  return await response.json() as T
}

export async function apiBlob(path: string, init: RequestInit = {}): Promise<Blob> {
  return (await apiResponse(path, { cache: 'no-store', ...init })).blob()
}

const q = (values: ApiRecord) => { const params = new URLSearchParams(); Object.entries(values).forEach(([key, value]) => { if (value !== undefined && value !== null && value !== '') params.set(key, String(value)) }); const text = params.toString(); return text ? `?${text}` : '' }
const v1 = '/api/v1'

export type PaymentPlan = { code: 'monthly' | 'yearly'; name: string; interval_months: number; amount_minor: number | null; currency: string; active: boolean }
export type PaymentMode = 'test' | 'live'
export type PaymentPlanCatalog = {
  plans: PaymentPlan[]
  checkout_mode: PaymentMode | null
  allowances: {
    free_reading_tokens: number
    premium_reading_tokens: number
    premium_review_tokens: number
    premium_cartoon_generations: number
  }
}
export type UserSubscription = { id: string; plan_code: PaymentPlan['code'] | null; status: string; payment_method: string | null; payment_mode: PaymentMode | null; provider: string; started_at: string | null; expires_at: string | null; next_billing_at: string | null; cancel_at_period_end: boolean; premium_active: boolean; billing_amount_minor: number | null; billing_currency: string | null }

export const api = {
  paymentPlans: () => apiRequest<PaymentPlanCatalog>(`${v1}/payments/plans`),
  createPremiumSubscription: (plan_code: 'monthly' | 'yearly') => apiRequest<{ id: string; subscription_id: string; key_id: string; email: string }>(`${v1}/payments/subscriptions/create`, json('POST', { plan_code })),
  verifyPremiumSubscription: (id: string, result: import('./razorpayCheckout').RazorpayConfirmation) => apiRequest<UserSubscription>(`${v1}/payments/subscriptions/${encodeURIComponent(id)}/verify`, json('POST', result)),
  syncPremiumSubscription: (id: string) => apiRequest<UserSubscription>(`${v1}/payments/subscriptions/${encodeURIComponent(id)}/sync`, json('POST')),
  mySubscription: () => apiRequest<{ current: UserSubscription | null; history: UserSubscription[] }>(`${v1}/payments/subscriptions/me`),
  subscriptionStatus: (id: string) => apiRequest<{ subscription: UserSubscription; provider_status: string | null }>(`${v1}/payments/subscriptions/${encodeURIComponent(id)}`),
  cancelSubscription: (id: string) => apiRequest<UserSubscription>(`${v1}/payments/subscriptions/${encodeURIComponent(id)}/cancel`, json('POST')),
  setSubscriptionPrice: (code: 'monthly' | 'yearly', amount_minor: number) => apiRequest<PaymentPlan>(`${v1}/admin/payments/plans/${code}`, json('PUT', { amount_minor })),
  signup: (body: { email: string; display_name: string; password: string; accepted_terms: boolean; terms_version: string }) => apiRequest<EmailSignupResponse>(`${v1}/auth/signup`, json('POST', body)),
  verifySignupEmail: (email: string, code: string) =>
    apiRequest<AuthResponse>(`${v1}/auth/signup/verify`, json('POST', { email, code })),
  resendSignupCode: (email: string) =>
    apiRequest<EmailSignupResponse>(`${v1}/auth/signup/resend`, json('POST', { email })),
  login: (body: { email: string; password: string }) => apiRequest<AuthResponse>(`${v1}/auth/login`, json('POST', body)),
  activateAdministrator: (body: { email: string; password: string; new_password: string }) =>
    apiRequest<AuthResponse>(`${v1}/auth/admin/activate`, json('POST', body)),
  acceptAdministratorInvitation: (token: string, new_password: string) =>
    apiRequest<AuthResponse>(`${v1}/auth/admin/invitation`, json('POST', { token, new_password })),
  administrators: () => apiRequest<AdministratorAccount[]>(`${v1}/admin/administrators`),
  createAdministrator: (body: { email: string; password: string; display_name: string }) =>
    apiRequest<AdministratorInvitationResult>(`${v1}/admin/administrators`, json('POST', body)),
  resendAdministratorInvitation: (id: string) =>
    apiRequest<AdministratorInvitationResult>(`${v1}/admin/administrators/${encodeURIComponent(id)}/invitation`, json('POST')),
  removeAdministrator: (id: string) =>
    apiRequest<void>(`${v1}/admin/administrators/${encodeURIComponent(id)}`, json('DELETE')),
  authProviders: () => apiRequest<{ providers: SocialProvider[] }>(`${v1}/auth/providers`),
  finishGoogleSignup: (termsVersion: string) =>
    apiRequest<AuthResponse>(`${v1}/auth/oauth/google/signup`, json('POST', { accepted_terms: true, terms_version: termsVersion })),
  me: () => apiRequest<AccountUser>(`${v1}/auth/me`),
  logout: () => apiRequest<void>(`${v1}/auth/logout`, json('POST')),
  changePassword: (current_password: string, new_password: string) => apiRequest<{ revoked_sessions: number }>(`${v1}/auth/password`, json('POST', { current_password, new_password })),
  revokeOtherSessions: () => apiRequest<{ revoked_sessions: number }>(`${v1}/auth/sessions/revoke-others`, json('POST')),
  deleteAccount: (password: string) => apiRequest<void>(`${v1}/auth/account`, json('DELETE', { password })),
  verifyGoogleAccountDeletion: () =>
    apiRequest<{ authorization_url: string }>(`${v1}/auth/account/google/verify`, json('POST')),
  deleteGoogleAccount: (confirmation: string) =>
    apiRequest<void>(`${v1}/auth/account/google`, json('DELETE', { confirmation })),
  explorerAppearance: (learnerId: string) => apiRequest<ExplorerAppearance | null>(`${v1}/learners/${encodeURIComponent(learnerId)}/appearance`),
  saveExplorerAppearance: (learnerId: string, payload: ExplorerAppearance) => apiRequest<ExplorerAppearance>(`${v1}/learners/${encodeURIComponent(learnerId)}/appearance`, json('PUT', { ...payload, traits: cartoonTraitsForApi(payload.traits) })),
  providers: () => apiRequest<ApiRecord[]>(`${v1}/providers`),
  createProvider: (name: string) => apiRequest<ApiRecord>(`${v1}/content/providers`, json('POST', { name })),
  catalog: () => apiRequest<{ providers: ApiRecord[]; paths: ApiRecord[] }>(`${v1}/catalog`),
  exams: (params: ApiRecord = {}) => apiRequest<ApiRecord[] | { exams?: ApiRecord[]; items?: ApiRecord[]; data?: ApiRecord[]; pagination?: ExamQuestionBankPage['pagination'] }>(`${v1}/exams${q(params)}`),
  examQuestionBank: (examId: string, params: PageQuery = {}) => apiRequest<ExamQuestionBankPage>(`${v1}/exams/${encodeURIComponent(examId)}/question-bank${q({ limit: params.limit ?? 100, offset: params.offset ?? 0 })}`),
  paths: (params: ApiRecord = {}) => apiRequest<ApiRecord[]>(`${v1}/paths${q(params)}`),
  path: (id: string) => apiRequest<ApiRecord>(`${v1}/paths/${encodeURIComponent(id)}`),
  topic: (id: string) => apiRequest<ApiRecord>(`${v1}/topics/${encodeURIComponent(id)}`),
  journeys: (params: ApiRecord = {}) => apiRequest<ApiRecord[]>(`${v1}/certification-journeys${q(params)}`),
  createJourney: (body: ApiRecord) => apiRequest<ApiRecord>(`${v1}/content/certification-journeys`, json('POST', body)),
  updateJourney: (id: string, body: ApiRecord) => apiRequest<ApiRecord>(`${v1}/content/certification-journeys/${encodeURIComponent(id)}`, json('PUT', body)),
  deleteJourney: (id: string) => apiRequest<ApiRecord>(`${v1}/content/certification-journeys/${encodeURIComponent(id)}`, json('DELETE')),
  credentials: (params: ApiRecord & { provider_id: string }) => apiRequest<ApiRecord>(`${v1}/credential-directory${q(params)}`),
  credentialPathways: (providerId: string) => apiRequest<ApiRecord[]>(`${v1}/credential-pathways${q({ provider_id: providerId })}`),
  pathAssets: (id: string) => apiRequest<ApiRecord[]>(`${v1}/paths/${encodeURIComponent(id)}/assets`),
  certifications: (learnerId: string) => apiRequest<ApiRecord[]>(`${v1}/learners/${encodeURIComponent(learnerId)}/certifications`),
  addCertification: (learnerId: string, body: ApiRecord) => apiRequest<ApiRecord>(`${v1}/learners/${encodeURIComponent(learnerId)}/certifications`, json('POST', body)),
  updateCertification: (learnerId: string, certificationId: string, body: ApiRecord) => apiRequest<ApiRecord>(`${v1}/learners/${encodeURIComponent(learnerId)}/certifications/${encodeURIComponent(certificationId)}`, json('PUT', body)),
  deleteCertification: (learnerId: string, certificationId: string) => apiRequest<void>(`${v1}/learners/${encodeURIComponent(learnerId)}/certifications/${encodeURIComponent(certificationId)}`, json('DELETE')),
  learner: (id: string) => apiRequest<ApiRecord>(`${v1}/learners/${encodeURIComponent(id)}`),
  createLearner: (displayName?: string | null) => apiRequest<ApiRecord>(`${v1}/learners`, json('POST', { display_name: displayName ?? null })),
  setActivePath: (learnerId: string, pathId: string) => apiRequest<ApiRecord>(`${v1}/learners/${encodeURIComponent(learnerId)}/active-path${q({ path_id: pathId })}`, json('PUT')),
  progress: (learnerId: string, pathId?: string) => apiRequest<ApiRecord>(`${v1}/learners/${encodeURIComponent(learnerId)}/progress${q({ path_id: pathId })}`),
  dashboard: (learnerId: string, params: DashboardQuery = {}) => apiRequest<ApiRecord>(`${v1}/learners/${encodeURIComponent(learnerId)}/dashboard${q(params)}`),
  generateCartoonSprite: (payload: { mode: 'runner' | 'motorcycle'; traits: CartoonTraits; reference_image: string | null }) => apiRequest<{ image: string }>(`${v1}/ai/cartoon-sprite`, json('POST', { ...payload, traits: cartoonTraitsForApi(payload.traits) })),
  aiUsage: (learnerId: string) => apiRequest<AiUsageSummary>(`${v1}/learners/${encodeURIComponent(learnerId)}/ai-usage`),
  aiUsageLedger: (learnerId: string, params: PageQuery = {}) => apiRequest<AiUsageLedger>(`${v1}/learners/${encodeURIComponent(learnerId)}/ai-usage/ledger${q(params)}`),
  createAiUsageTopUpCheckout: (learnerId: string, packageId: string, paymentMethod: 'upi' | 'debit_card') => apiRequest<{ checkout_url: string }>(`${v1}/learners/${encodeURIComponent(learnerId)}/ai-usage/top-ups/checkout`, json('POST', { package_id: packageId, payment_method: paymentMethod })),
  certificationRecommendations: (learnerId: string) => apiRequest<CertificationRecommendation[]>(`${v1}/learners/${encodeURIComponent(learnerId)}/certification-recommendations`),
  setTopicStatus: (learnerId: string, pathId: string, topicId: string, status: string) => apiRequest<ApiRecord>(`${v1}/learners/${encodeURIComponent(learnerId)}/progress/${encodeURIComponent(pathId)}/${encodeURIComponent(topicId)}`, json('PUT', { status })),
  savedTopics: (learnerId: string) => apiRequest<ApiRecord[]>(`${v1}/learners/${encodeURIComponent(learnerId)}/saved-topics`),
  toggleSavedTopic: (learnerId: string, topicId: string) => apiRequest<ApiRecord>(`${v1}/learners/${encodeURIComponent(learnerId)}/saved-topics/${encodeURIComponent(topicId)}`, json('PUT')),
  activitySummary: (learnerId: string, params: Omit<DashboardQuery, 'activity_limit'> = {}) => apiRequest<ApiRecord>(`${v1}/learners/${encodeURIComponent(learnerId)}/activity/summary${q(params)}`),
  activity: (learnerId: string, params: ActivityQuery = {}) => apiRequest<ApiRecord[]>(`${v1}/learners/${encodeURIComponent(learnerId)}/activity${q(params)}`),
  insights: (learnerId: string) => apiRequest<ApiRecord[]>(`${v1}/learners/${encodeURIComponent(learnerId)}/insights`),
  quizzes: (params: ApiRecord = {}) => apiRequest<ApiRecord[]>(`${v1}/quizzes${q(params)}`),
  quiz: (id: string) => apiRequest<ApiRecord>(`${v1}/quizzes/${encodeURIComponent(id)}`),
  submitQuiz: (quizId: string, learnerId: string, body: ApiRecord) => apiRequest<ApiRecord>(`${v1}/quizzes/${encodeURIComponent(quizId)}/attempts${q({ learner_id: learnerId })}`, json('POST', body)),
  quizAttempts: (learnerId: string, params: PageQuery = {}) => apiRequest<ApiRecord[]>(`${v1}/learners/${encodeURIComponent(learnerId)}/quiz-attempts${q(params)}`),
  studyGoal: (learnerId: string) => apiRequest<StudyGoal>(`${v1}/learners/${encodeURIComponent(learnerId)}/study-goal`),
  updateStudyGoal: (learnerId: string, body: StudyGoal) => apiRequest<StudyGoal>(`${v1}/learners/${encodeURIComponent(learnerId)}/study-goal`, json('PUT', body)),
  studyPlan: (learnerId: string) => apiRequest<StudyPlan>(`${v1}/learners/${encodeURIComponent(learnerId)}/study-plan`),
  updateStudyPlan: (learnerId: string, body: Omit<StudyPlan, 'items'> & { focus_topic_ids?: string[] }) => apiRequest<StudyPlan>(`${v1}/learners/${encodeURIComponent(learnerId)}/study-plan`, json('PUT', body)),
  resume: (learnerId: string) => apiRequest<ApiRecord | null>(`${v1}/learners/${encodeURIComponent(learnerId)}/resume`),
  updateResume: (learnerId: string, body: ApiRecord) => apiRequest<ApiRecord>(`${v1}/learners/${encodeURIComponent(learnerId)}/resume`, json('PUT', body)),
  submitLearnerFeedback: (learnerId: string, body: ApiRecord) => apiRequest<ApiRecord>(`${v1}/learners/${encodeURIComponent(learnerId)}/feedback`, json('POST', body)),
  createProgressShare: (learnerId: string, body: ApiRecord) => apiRequest<ApiRecord>(`${v1}/learners/${encodeURIComponent(learnerId)}/progress-shares`, json('POST', body)),
  deleteProgressShare: (learnerId: string, shareId: string) => apiRequest<void>(`${v1}/learners/${encodeURIComponent(learnerId)}/progress-shares/${encodeURIComponent(shareId)}`, json('DELETE')),
  publicProgressShare: (token: string) => apiRequest<ApiRecord>(`${v1}/public/progress-shares/${encodeURIComponent(token)}`),
  publicUrl: (path: string) => `${API_BASE_URL}${path.startsWith('/') ? path : `/${path}`}`,
  helpArticles: (query = '') => apiRequest<ApiRecord[] | { items: ApiRecord[] }>(`${v1}/help/articles${q({ query })}`),
  supportTickets: (learnerId: string) => apiRequest<ApiRecord[] | { items: ApiRecord[] }>(`${v1}/learners/${encodeURIComponent(learnerId)}/support-tickets`),
  createSupportTicket: (learnerId: string, body: ApiRecord) => apiRequest<ApiRecord>(`${v1}/learners/${encodeURIComponent(learnerId)}/support-tickets`, json('POST', body)),
  supportTicket: (learnerId: string, ticketId: string) => apiRequest<ApiRecord>(`${v1}/learners/${encodeURIComponent(learnerId)}/support-tickets/${encodeURIComponent(ticketId)}`),
  generateQuiz: (topicId: string) => apiRequest<ApiRecord>(`${v1}/ai/quizzes${q({ topic_id: topicId })}`, json('POST')),
  tutorStream: (body: { path_id: string; topic_id: string; message: string; history: ChatHistoryItem[]; conversation_id?: string; purpose?: 'lesson' | 'exam_review' }, onEvent: (event: AiStreamEvent) => void) => streamPost(`${v1}/ai/tutor`, body, onEvent),
  aiRun: (runId: string) => apiRequest<ApiRecord>(`${v1}/ai/runs/${encodeURIComponent(runId)}`),
  blogs: (params: ApiRecord = {}) => apiRequest<ApiRecord[]>(`${v1}/content/blogs${q(params)}`),
  blog: (id: string) => apiRequest<ApiRecord>(`${v1}/content/blogs/${encodeURIComponent(id)}`),
  createBlog: (body: ApiRecord) => apiRequest<ApiRecord>(`${v1}/content/blogs`, json('POST', body)),
  updateBlog: (id: string, body: ApiRecord) => apiRequest<ApiRecord>(`${v1}/content/blogs/${encodeURIComponent(id)}`, json('PUT', body)),
  deleteBlog: (id: string) => apiRequest<void>(`${v1}/content/blogs/${encodeURIComponent(id)}`, json('DELETE')),
  createPath: (body: ApiRecord) => apiRequest<ApiRecord>(`${v1}/content/paths`, json('POST', body)),
  adminPaths: () => apiRequest<ApiRecord[]>(`${v1}/content/paths`),
  updatePath: (id: string, body: ApiRecord) => apiRequest<ApiRecord>(`${v1}/content/paths/${encodeURIComponent(id)}`, json('PUT', body)),
  setPathTopics: (id: string, topics: ApiRecord[]) => apiRequest<ApiRecord>(`${v1}/content/paths/${encodeURIComponent(id)}/topics`, json('PUT', { topics })),
  deletePath: (id: string) => apiRequest<void>(`${v1}/content/paths/${encodeURIComponent(id)}`, json('DELETE')),
  createTopic: (body: ApiRecord) => apiRequest<ApiRecord>(`${v1}/content/topics`, json('POST', body)),
  updateTopic: (id: string, body: ApiRecord) => apiRequest<ApiRecord>(`${v1}/content/topics/${encodeURIComponent(id)}`, json('PUT', body)),
  updateTopicStatus: (id: string, status: string) => apiRequest<ApiRecord>(`${v1}/content/topics/${encodeURIComponent(id)}/status${q({ status })}`, json('PUT')),
  deleteTopic: (id: string) => apiRequest<void>(`${v1}/content/topics/${encodeURIComponent(id)}`, json('DELETE')),
  createCredential: (body: ApiRecord) => apiRequest<ApiRecord>(`${v1}/content/credentials`, json('POST', body)),
  onboardCertificate: (credentialId: string | null, metadata: ApiRecord, htmlFiles: { file_part: string; file: File }[], idempotencyKey: string) => {
    const body = new FormData()
    body.append('metadata', JSON.stringify(metadata))
    htmlFiles.forEach(({ file_part, file }) => body.append(file_part, file, file.name))
    const path = credentialId ? `${v1}/content/certificates/${encodeURIComponent(credentialId)}/onboard` : `${v1}/content/certificates/onboard`
    return apiRequest<ApiRecord>(path, { method: credentialId ? 'PUT' : 'POST', body, headers: { 'Idempotency-Key': idempotencyKey } })
  },
  inspectCertificateZip: (file: File) => { const body = new FormData(); body.append('file', file); return apiRequest<ApiRecord>(`${v1}/content/certificates/inspect-zip`, { method: 'POST', body }) },
  certificateOnboarding: (id: string) => apiRequest<ApiRecord>(`${v1}/content/certificates/${encodeURIComponent(id)}/onboard`),
  onboardedCertificates: () => apiRequest<ApiRecord[]>(`${v1}/content/certificates/onboarded`),
  deleteCertificateOnboarding: (id: string) => apiRequest<void>(`${v1}/content/certificates/${encodeURIComponent(id)}/onboard`, json('DELETE')),
  updateCredential: (id: string, body: ApiRecord) => apiRequest<ApiRecord>(`${v1}/content/credentials/${encodeURIComponent(id)}`, json('PUT', body)),
  retireCredential: (id: string) => apiRequest<void>(`${v1}/content/credentials/${encodeURIComponent(id)}`, json('DELETE')),
  linkPathCredentials: (pathId: string, credentials: ApiRecord[]) => apiRequest<ApiRecord>(`${v1}/content/paths/${encodeURIComponent(pathId)}/credentials`, json('PUT', { credentials })),
  setCredentialRecommendations: (id: string, recommendations: ApiRecord[]) => apiRequest<ApiRecord>(`${v1}/content/credentials/${encodeURIComponent(id)}/recommendations`, json('PUT', { recommendations })),
  uploadPdfSource: (topicId: string, title: string, slug: string, file: File) => { const body = new FormData(); body.append('title', title); body.append('slug', slug); body.append('file', file); return apiRequest<ApiRecord>(`${v1}/content/topics/${encodeURIComponent(topicId)}/pdf-source`, { method: 'POST', body }) },
  addQuizQuestion: (quizId: string, body: ApiRecord) => apiRequest<ApiRecord>(`${v1}/content/quizzes/${encodeURIComponent(quizId)}/questions`, json('POST', body)),
  updateQuestion: (id: string, body: ApiRecord) => apiRequest<ApiRecord>(`${v1}/content/questions/${encodeURIComponent(id)}`, json('PUT', body)),
  deleteQuestion: (id: string) => apiRequest<void>(`${v1}/content/questions/${encodeURIComponent(id)}`, json('DELETE')),
  createExam: (body: ApiRecord) => apiRequest<ApiRecord>(`${v1}/content/exams`, json('POST', body)),
  updateExam: (id: string, body: ApiRecord) => apiRequest<ApiRecord>(`${v1}/content/exams/${encodeURIComponent(id)}`, json('PUT', body)),
  createQuestionSet: (examId: string, body: ApiRecord) => apiRequest<ApiRecord>(`${v1}/content/exams/${encodeURIComponent(examId)}/question-sets`, json('POST', body)),
  updateQuestionSetStatus: (id: string, status: string) => apiRequest<ApiRecord>(`${v1}/content/question-sets/${encodeURIComponent(id)}/status${q({ status })}`, json('PUT')),
  createDocumentationLink: (body: ApiRecord) => apiRequest<ApiRecord>(`${v1}/content/documentation-links`, json('POST', body)),
  updateDocumentationLink: (id: string, body: ApiRecord) => apiRequest<ApiRecord>(`${v1}/content/documentation-links/${encodeURIComponent(id)}`, json('PUT', body)),
  deleteDocumentationLink: (id: string) => apiRequest<void>(`${v1}/content/documentation-links/${encodeURIComponent(id)}`, json('DELETE')),
  setQuizStatus: (id: string, status: string) => apiRequest<ApiRecord>(`${v1}/content/quizzes/${encodeURIComponent(id)}/status${q({ status })}`, json('PUT')),
  uploadPathAsset: (pathId: string, file: File, params: ApiRecord = {}) => { const body = new FormData(); body.append('file', file); return apiRequest<ApiRecord>(`${v1}/content/paths/${encodeURIComponent(pathId)}/assets${q(params)}`, { method: 'POST', body }) },
  updateAsset: (id: string, params: ApiRecord) => apiRequest<ApiRecord>(`${v1}/content/assets/${encodeURIComponent(id)}${q(params)}`, json('PATCH')),
  deleteAsset: (id: string) => apiRequest<void>(`${v1}/content/assets/${encodeURIComponent(id)}`, json('DELETE')),
  live: () => apiRequest<ApiRecord>('/health/live'),
  ready: () => apiRequest<ApiRecord>('/health/ready'),
}

export type AccountUser = { id: string; email: string; learner_id: string; display_name: string | null; is_admin?: boolean; expires_at?: string; sign_in_provider?: SocialProvider['id'] | null }
export type AuthResponse = { user: AccountUser; expires_at: string }
export type EmailSignupResponse = { email: string; expires_in_seconds: number; resend_after_seconds: number }
export type AdministratorAccount = { id: string; email: string; display_name: string | null; admin_password_pending: boolean }
export type AdministratorInvitationResult = AdministratorAccount & { invitation_sent: boolean }
export type TopicExplanation = { explanation: string; analogy: string; example: string; key_takeaways: string[]; run_id: string }
export type CertificationRecommendation = { id: string; provider: string; credential_name: string; exam_code: string; summary: string; rationale: string; url?: string | null; journey_id?: string | null; basis?: 'completed_cloudpath_course' | 'earned_vendor_credential'; based_on_course_certificate?: { course_title: string; certificate_number: string; issued_at: string } | null; based_on_vendor_credential?: { credential_name: string; exam_code: string; earned_at?: string | null } | null }
