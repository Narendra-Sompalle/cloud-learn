import { api, apiRequest, ApiError, type ApiRecord } from './api'
import { nextBankOffset, normalizeBankQuestion } from './questionBank'
import { statusFor } from './data'
import { requiredLessonsComplete } from './courseCompletion'
import type { CertificateApi, Certification, CourseCertificate, LearnerProgress, PracticeAnswer, PracticeAttempt, PracticeExam, PracticeTestResult, PracticeTestHistoryItem, PracticeTestReview, Provider, Topic, TopicStatus } from './types'

const API_BASE_URL = (import.meta.env.DEV ? '' : import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/$/, '')
const mapCertificate = (item: CertificateApi, learnerId: string): CourseCertificate => {
  const provider = `${item.provider_name ?? ''} ${item.path_id} ${item.course_title}`.toLowerCase()
  return { completionSource: item.completion_source, id: item.id, certificateNumber: item.certificate_number, learnerId, learnerName: item.learner_display_name, pathId: item.path_id, courseName: item.course_title, provider: provider.includes('azure') || provider.includes('az-') ? 'Microsoft Azure' : provider.includes('google') || provider.includes('gcp') ? 'Google Cloud' : 'AWS', score: item.score, totalQuestions: item.total_questions, issuedAt: item.issued_at, expiresAt: item.expires_at, scorePercentage: item.score_percentage, downloadUrl: item.download_url, status: item.status, validityStatus: item.validity_status }
}
export const getCourseCertificates = async (learnerId: string) => {
  const response = await apiRequest<CertificateApi[] | { certificates: CertificateApi[] }>(`/api/v1/learners/${encodeURIComponent(learnerId)}/certificates`)
  return (Array.isArray(response) ? response : response.certificates).map(item => mapCertificate(item, learnerId))
}
export const certificateFromFinalExam = (item: CertificateApi, learnerId: string) => mapCertificate(item, learnerId)
export async function recoverCompletedCourseCertificates(learnerId: string, catalog: Certification[], progress: LearnerProgress, saved: CourseCertificate[]) {
  const missing = catalog.filter(course => requiredLessonsComplete(course, progress) && !saved.some(certificate => certificate.pathId === course.id))
  const results = await Promise.allSettled(missing.map(async course => mapCertificate(await apiRequest<CertificateApi>(
    `/api/v1/learners/${encodeURIComponent(learnerId)}/paths/${encodeURIComponent(course.id)}/completion`, { method: 'POST' }), learnerId)))
  // A temporary recovery failure must not prevent signing in or hide existing certificates.
  return [...saved, ...results.flatMap(result => result.status === 'fulfilled' ? [result.value] : [])]
}
export const certificateDownloadUrl = (path: string) => new URL(path, API_BASE_URL || window.location.origin).toString()

const listRows = (value: unknown): ApiRecord[] => Array.isArray(value) ? value : ((value as ApiRecord | null)?.exams ?? (value as ApiRecord | null)?.items ?? (value as ApiRecord | null)?.data ?? []) as ApiRecord[]
export const getPracticeExams = async (providerId?: string): Promise<PracticeExam[]> => listRows(await api.exams(providerId ? { provider_id: providerId } : {})) as unknown as PracticeExam[]

export const getExamQuestionBank = async (examId: string) => {
  const questions: ReturnType<typeof normalizeBankQuestion>[] = []
  const seenOffsets = new Set<number>()
  let offset = 0
  const limit = 100
  while (!seenOffsets.has(offset)) {
    seenOffsets.add(offset)
    const response = await api.examQuestionBank(examId, { limit, offset })
    const rows = Array.isArray(response.items) ? response.items : []
    questions.push(...rows.map(normalizeBankQuestion))
    const next = nextBankOffset(response.pagination, offset, limit, rows.length)
    if (next === null) break
    offset = next
  }
  return questions.sort((left, right) => (left.position ?? 0) - (right.position ?? 0))
}

export const startPracticeAttempt = (learnerId: string, request: ({ mode: 'learning'; learning_path_id: string; question_count: number } | { mode: 'exam'; exam_id: string; question_count: number; question_offset?: number }) & { supervised?: boolean }) => apiRequest<PracticeAttempt>(`/api/v1/learners/${encodeURIComponent(learnerId)}/practice-tests`, { method: 'POST', body: JSON.stringify(request) })

export const submitPracticeAttempt = (attemptId: string, answers: PracticeAnswer[], keepalive = false) => apiRequest<PracticeTestResult>(`/api/v1/practice-tests/${encodeURIComponent(attemptId)}/submit`, { method: 'POST', body: JSON.stringify({ answers }), keepalive })

export const examDraftKey = (learnerId: string) => `cloudpath:ended-practice-attempt:${learnerId}`

export const checkpointExam = (attemptId: string, finalExam: boolean, answers: PracticeAnswer[]) =>
  apiRequest<{ accepting_answers: boolean }>(`/api/v1/${finalExam ? 'final-exams' : 'practice-tests'}/${encodeURIComponent(attemptId)}/checkpoint`, {
    method: 'PUT', body: JSON.stringify({ answers }), signal: AbortSignal.timeout(6000),
  })

export const getPracticeHistory = async (learnerId: string, examId: string): Promise<PracticeTestHistoryItem[]> => {
  const history: PracticeTestHistoryItem[] = []
  for (let offset = 0; ; offset += 100) {
    const rows = await apiRequest<PracticeTestHistoryItem[]>(`/api/v1/learners/${encodeURIComponent(learnerId)}/practice-tests?exam_id=${encodeURIComponent(examId)}&limit=100&offset=${offset}`)
    history.push(...rows)
    if (rows.length < 100) return history
  }
}
export const getPracticeReview = async (learnerId: string, attemptId: string): Promise<PracticeTestReview> => {
  const review = await apiRequest<PracticeTestReview>(`/api/v1/learners/${encodeURIComponent(learnerId)}/practice-tests/${encodeURIComponent(attemptId)}`)
  return { ...review, questions: review.questions.map(normalizeBankQuestion) }
}

type FinalExamStarted = { attempt_id: string; path_id: string; status: string; total_questions: number; questions: PracticeAttempt['questions'] }
export const startFinalExam = async (learnerId: string, pathId: string, questionCount: number): Promise<PracticeAttempt> => {
  const value = await apiRequest<FinalExamStarted>(`/api/v1/learners/${encodeURIComponent(learnerId)}/paths/${encodeURIComponent(pathId)}/final-exam`, { method: 'POST', body: JSON.stringify({ question_count: questionCount, supervised: true }) })
  return { id: value.attempt_id, mode: 'learning', status: value.status, question_set_id: null, total_questions: value.total_questions, questions: value.questions, supervised: true }
}
export const submitFinalExamAttempt = (attemptId: string, answers: PracticeAnswer[], keepalive = false) => apiRequest<PracticeTestResult>(`/api/v1/final-exams/${encodeURIComponent(attemptId)}/submit`, { method: 'POST', body: JSON.stringify({ answers }), keepalive })
const providerName = (value: unknown): Provider => {
  const raw = String(value ?? '').trim()
  const name = raw.toLowerCase()
  if (name.includes('microsoft') || name.includes('azure')) return 'Microsoft Azure'
  if (name.includes('google') || name.includes('gcp')) return 'Google Cloud'
  if (name === 'aws' || name.includes('amazon')) return 'AWS'
  return raw || 'Other'
}
const rows = (value: any): ApiRecord[] => Array.isArray(value) ? value : ['items', 'data', 'providers', 'paths', 'topics', 'attempts'].map(key => value?.[key]).find(Array.isArray) ?? []
const text = (value: any, fallback = '') => typeof value === 'string' ? value : fallback
const mapTopic = (raw: ApiRecord): Topic => ({
  required: raw.is_required !== false,
  id: String(raw.id ?? raw.topic_id ?? ''), title: text(raw.title ?? raw.name, 'Untitled topic'), duration: text(raw.duration, raw.duration_minutes ? `${raw.duration_minutes} min` : ''),
  summary: text(raw.summary ?? raw.description), keyTerms: rows(raw.key_terms ?? raw.keyTerms ?? raw.terms).map(item => String(item.name ?? item)),
  example: text(raw.example), simple: text(raw.simple_explanation), simpleExample: text(raw.simple_example), contentHtml: text(raw.content_html ?? raw.lesson_html), docs: rows(raw.assets ?? raw.documentation_links).map(asset => ({ title: text(asset.title ?? asset.name, 'Learning resource'), provider: providerName(asset.provider_name ?? asset.provider ?? asset.provider_id), topic: text(asset.topic ?? asset.topic_label, ''), url: text(asset.url ?? asset.href), sample: Boolean(asset.is_sample) })), questions: [],
})
export const getCatalog = async (): Promise<Certification[]> => {
  const { providers, paths } = await api.catalog()
  const providerIndex = new Map(rows(providers).map(item => [String(item.id), text(item.name)]))
  return rows(paths).map(raw => {
    const id = String(raw.id ?? raw.path_id ?? '')
    const provider = providerName(raw.provider_name ?? providerIndex.get(String(raw.provider_id)))
    const assets = rows(raw.assets)
    const coverAsset = assets.find(asset => String(asset.asset_type ?? '').toLowerCase() === 'cover')
      ?? assets.find(asset => String(asset.asset_type ?? '').toLowerCase() === 'logo')
    const learningAssets = assets.filter(asset => !['cover', 'logo', 'badge'].includes(String(asset.asset_type ?? '').toLowerCase()))
    const topics = rows(raw.topics ?? raw.ordered_topics).map(entry => {
      const topic = mapTopic(entry)
      topic.docs = [...topic.docs, ...learningAssets.map(asset => ({ title: text(asset.alt_text ?? asset.title ?? asset.name, 'Learning resource'), provider, topic: topic.title, url: text(asset.public_url ?? asset.url ?? asset.href), sample: false }))]
      return topic
    })
    const credentialRecords = rows(raw.credentials)
    const credentials = credentialRecords.map(credential => ({ id: text(credential.id ?? credential.credential_id), name: text(credential.name ?? credential.credential_name, 'Credential'), code: text(credential.code ?? credential.exam_code ?? credential.credential_code ?? credential.certificate_number), status: text(credential.status) }))
    return { id, provider, name: text(raw.name ?? raw.title, 'Learning path'), level: text(raw.level, 'All levels'), hours: Number(raw.hours ?? raw.estimated_hours ?? 0), description: text(raw.description ?? raw.summary), topics, imageUrl: text(coverAsset?.public_url), imageAlt: text(coverAsset?.alt_text), credentials }
  })
}
export const getLearningPath = async (pathId: string) => (await getCatalog()).find(path => path.id === pathId) ?? null
export const getTopic = async (_pathId: string, topicId: string) => mapTopic(await api.topic(topicId))
export const getLearnerProgress = async (learnerId: string, catalogPromise: Promise<Certification[]> = getCatalog()): Promise<LearnerProgress> => {
  const base = `/api/v1/learners/${encodeURIComponent(learnerId)}`
  const [progressResponse, savedTopicsResponse, activityResponse, attemptsResponse] = await Promise.all([
    apiRequest<ApiRecord>(`${base}/progress`),
    apiRequest<ApiRecord>(`${base}/saved-topics`),
    apiRequest<ApiRecord>(`${base}/activity?limit=50`),
    apiRequest<ApiRecord>(`${base}/quiz-attempts?limit=50`).catch(error => {
      if (error instanceof ApiError && error.status === 403) return []
      throw error
    }),
  ])
  const savedProgress = progressResponse.progress ?? progressResponse
  const savedTopics = rows(savedTopicsResponse)
  const activity = rows(activityResponse)
  const attempts = rows(attemptsResponse)
  const status: Record<string, TopicStatus> = {}
  for (const [key, value] of Object.entries(savedProgress.topic_status ?? {})) {
    status[key] = value === 'mastered' ? 'Mastered' : value === 'needs_review' ? 'Needs review' : value === 'learning' ? 'Learning' : 'Not started'
  }
  const catalog = await catalogPromise
  const pathForTopic = (topicId: string) => catalog.find(path => path.topics.some(topic => topic.id === topicId))?.id ?? savedProgress.active_path_id ?? ''
  return {
    activePathId: savedProgress.active_path_id ?? '',
    topicStatus: status,
    savedTopics: savedTopics.map(item => item.topic_id),
    attempts: attempts.map(item => ({ id: item.id, pathId: item.path_id ?? pathForTopic(item.topic_id), topicId: item.topic_id, score: item.score, total: item.total_questions, passed: item.passed, date: item.attempted_at.slice(0, 10), concepts: [] })),
    activity: activity.map(item => ({ label: item.label, date: item.occurred_at.slice(0, 10) })),
  }
}
export const topicStatus = statusFor
