export type AdventureScreen =
  | 'dashboard'
  | 'catalog'
  | 'certification-paths'
  | 'profile'
  | 'mock-test'
  | 'settings'
  | 'path'
  | 'lesson'
  | 'quiz'
  | 'offline'
  | 'challenges'
  | 'active-users'
  | 'leaderboard'
  | 'discussions'
  | 'learner-profile'
export type QuizResult = {
  attemptId?: string
  reviewAvailable?: boolean
  summaryAvailable?: boolean
  score: number
  total: number
  passed: boolean
  passPercent: number
  concepts: string[]
}
export type AnswerReview = {
  question: { id: string; prompt: string; options: string[]; answer: number }
  choice: number
  correct: boolean
  explanation: string | null
}
