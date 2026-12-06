import { apiRequest } from './api'

export type DiscussionPost = { id: string; body: string; author_name: string; is_owner: boolean; can_delete: boolean; votes: number; voted: boolean; created_at: string; updated_at: string }
export type DiscussionQuestion = DiscussionPost & { title: string; tags: string[]; answer_count: number; course: { id: string; name: string } | null }
export type DiscussionAnswer = DiscussionPost & { question_id: string }
export type DiscussionPage<T> = { items: T[]; next_offset: number | null }
export type DiscussionDraft = { title: string; body: string; tags: string[]; course_id: string | null }
export type DiscussionReport = { id: string; title: string; body: string; reason: string; removed: boolean; created_at: string }
const base = '/api/v1/discussions'
const write = (method: string, value?: unknown) => ({ method, ...(value === undefined ? {} : { body: JSON.stringify(value) }) })
const target = (questionId: string, answerId?: string) => `${base}/${encodeURIComponent(questionId)}${answerId ? `/answers/${encodeURIComponent(answerId)}` : ''}`
export const discussionApi = {
  questions: (filters: { search?: string; tag?: string; course_id?: string; sort?: string; mine?: boolean; offset?: number }, signal?: AbortSignal) => apiRequest<DiscussionPage<DiscussionQuestion>>(`${base}?${new URLSearchParams(Object.entries(filters).filter(([, value]) => value !== '' && value !== undefined).map(([key, value]) => [key, String(value)]))}`, { signal }),
  question: (id: string, signal?: AbortSignal) => apiRequest<DiscussionQuestion>(target(id), { signal }),
  courses: () => apiRequest<{ id: string; name: string }[]>(`${base}/courses`),
  tags: (search: string, signal?: AbortSignal) => apiRequest<{ tag: string; questions: number }[]>(`${base}/tags?search=${encodeURIComponent(search)}`, { signal }),
  saveQuestion: (draft: DiscussionDraft, id?: string) => apiRequest<DiscussionQuestion>(id ? target(id) : base, write(id ? 'PATCH' : 'POST', draft)),
  answers: (id: string, sort = 'votes', offset = 0, signal?: AbortSignal) => apiRequest<DiscussionPage<DiscussionAnswer>>(`${target(id)}/answers?${new URLSearchParams({ sort, offset: String(offset) })}`, { signal }),
  saveAnswer: (questionId: string, body: string, answerId?: string) => apiRequest<{ id: string }>(answerId ? target(questionId, answerId) : `${target(questionId)}/answers`, write(answerId ? 'PATCH' : 'POST', { body })),
  vote: (questionId: string, voted: boolean, answerId?: string) => apiRequest<{ voted: boolean; votes: number }>(`${target(questionId, answerId)}/vote`, write('PUT', { voted })),
  remove: (questionId: string, answerId?: string) => apiRequest(`${target(questionId, answerId)}`, write('DELETE')),
  report: (questionId: string, reason: string, answerId?: string) => apiRequest(`${target(questionId, answerId)}/report`, write('POST', { reason })),
  reports: (offset = 0) => apiRequest<DiscussionPage<DiscussionReport>>(`${base}/moderation/reports?offset=${offset}`),
  resolve: (id: string, remove_content: boolean) => apiRequest(`${base}/moderation/reports/${encodeURIComponent(id)}/resolve`, write('POST', { remove_content })),
}
