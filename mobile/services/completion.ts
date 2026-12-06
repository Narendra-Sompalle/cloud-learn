import { apiRequest } from './api'
import type { PracticeQuestion } from '@/domain/assessment-types'
export type CourseCertificate = { id: string; path_id: string; certificate_number: string; course_title: string; provider_name: string; learner_display_name: string; score: number; total_questions: number; score_percentage: number; issued_at: string; expires_at: string; status: 'issued' | 'revoked'; validity_status: string }
export type FinalAttempt = { attempt_id: string; path_id: string; status: string; total_questions: number; questions: PracticeQuestion[] }
export type FinalResult = { attempt_id: string; score: number; total_questions: number; passed: boolean; pass_threshold: number; certificate: CourseCertificate | null; answers: { question_id: string; selected_option_id: string | null; correct_option_id: string; is_correct: boolean; explanation: string }[] }
export const completionApi = {
  claim: (learnerId: string, pathId: string) => apiRequest<CourseCertificate>(`/api/v1/learners/${encodeURIComponent(learnerId)}/paths/${encodeURIComponent(pathId)}/completion`, { method: 'POST' }),
  start: (learnerId: string, pathId: string, questionCount = 10) => apiRequest<FinalAttempt>(`/api/v1/learners/${encodeURIComponent(learnerId)}/paths/${encodeURIComponent(pathId)}/final-exam`, { method: 'POST', body: JSON.stringify({ question_count: questionCount }) }),
  submit: (attemptId: string, answers: { question_id: string; selected_option_id: string }[]) => apiRequest<FinalResult>(`/api/v1/final-exams/${encodeURIComponent(attemptId)}/submit`, { method: 'POST', body: JSON.stringify({ answers }) }),
}
