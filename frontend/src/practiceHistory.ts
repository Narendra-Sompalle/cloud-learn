import type { PracticeTestHistoryItem } from './types'

export function summarizeSubtest(history: PracticeTestHistoryItem[], offset: number, count: number) {
  const attempts = history.filter(row => row.mode === 'exam' && row.question_offset === offset && row.total_questions === count)
    .sort((a, b) => Date.parse(b.completed_at) - Date.parse(a.completed_at))
  return { attempts, latest: attempts[0], completed: attempts.some(row => row.passed) }
}
