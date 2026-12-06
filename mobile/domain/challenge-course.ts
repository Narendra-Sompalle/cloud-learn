import type { ChallengePerson, SharedChallengeCourse } from '@/services/challenges'
/** Only server-provided shared courses and their own recipient tokens are selectable. */
export function sharedChallengeCourses(person: ChallengePerson): SharedChallengeCourse[] {
  const seen = new Set<string>()
  return (person.shared_courses ?? []).filter(course => {
    if (!course.id || !course.name || !course.selection_token || seen.has(course.id)) return false
    if ([course.status, course.opponent_status].some(status => status !== undefined && !['in_progress', 'completed'].includes(status))) return false
    seen.add(course.id); return true
  })
}
export const challengeStudyStatus = (status?: string) => status === 'completed' ? 'Completed' : status === 'in_progress' ? 'Studying' : 'Enrolled'
