import type { Certification, LearnerProgress } from './types'

/** A saved quiz pass permits review; new stops require every earlier topic. */
export function topicIsUnlocked(
  course: Certification,
  topicId: string,
  progress: LearnerProgress,
) {
  const index = course.topics.findIndex((topic) => topic.id === topicId)
  if (index < 0) return false
  if (progress.topicStatus[`${course.id}:${topicId}`] === 'Mastered')
    return true
  return course.topics
    .slice(0, index)
    .every(
      (topic) =>
        progress.topicStatus[`${course.id}:${topic.id}`] === 'Mastered',
    )
}
