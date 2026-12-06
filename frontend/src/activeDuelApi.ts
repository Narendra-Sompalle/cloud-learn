import { apiRequest } from './api'
import type { ActiveChallengeUsers, Challenge, ChallengeCourse, ChallengePerson } from './challengeApi'
import type { QuestionResponse } from './PracticeTest'

const base = '/api/v1/active-duels'
const post = (value?: unknown) => ({ method: 'POST', ...(value === undefined ? {} : { body: JSON.stringify(value) }) })

export const activeDuelApi = {
  courses: () => apiRequest<ChallengeCourse[]>(`${base}/courses`),
  presence: (courseId?: string) => apiRequest<{ online: boolean }>(`${base}/presence${courseId ? `?course_id=${encodeURIComponent(courseId)}` : ''}`, post()),
  recommendations: (courseId = '', name = '', signal?: AbortSignal) => apiRequest<ActiveChallengeUsers>(`${base}/recommendations?${new URLSearchParams({ ...(courseId ? { course_id: courseId } : {}), ...(name.trim() ? { name: name.trim() } : {}) })}`, { signal }),
  users: (courseId: string) => apiRequest<ActiveChallengeUsers>(`${base}/users?course_id=${encodeURIComponent(courseId)}`),
  create: (courseId: string, person: ChallengePerson, requestId?: string) => apiRequest<Challenge>(base, post({ course_id: courseId, recipient_token: person.selection_token, question_count: 5, ...(requestId ? { request_id: requestId } : {}) })),
  get: (id: string) => apiRequest<Challenge>(`${base}/${encodeURIComponent(id)}`),
  decide: (id: string, decision: 'accept' | 'decline') => apiRequest<Challenge>(`${base}/${encodeURIComponent(id)}/decision`, post({ decision })),
  saveDraft: (id: string, questionId: string, response: QuestionResponse) => apiRequest<Challenge>(`${base}/${encodeURIComponent(id)}/answer`, post({ question_id: questionId, response, draft: true })),
  answer: (id: string, questionId: string, response: QuestionResponse) => apiRequest<Challenge>(`${base}/${encodeURIComponent(id)}/answer`, post({ question_id: questionId, response })),
}
