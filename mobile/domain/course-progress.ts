import type { CatalogPath } from '@/types/catalog'
import type { LearnerProgress } from '@/services/api'
/** Presentation derived from server progress; never grants access or awards mastery. */
export function courseProgress(path: CatalogPath, progress?: LearnerProgress | null) {
  const topics = path.topics ?? path.ordered_topics ?? []
  const required = topics.filter(topic => topic.is_required !== false)
  const enrollment = progress?.paths?.find(item => item.path_id === path.id)
  const mastered = topics.filter(topic => progress?.topic_status[`${path.id}:${topic.id}`] === 'mastered').length
  const completed = enrollment?.status === 'completed' || required.length > 0 && required.every(topic => progress?.topic_status[`${path.id}:${topic.id}`] === 'mastered')
  const started = Boolean(enrollment) || progress?.active_path_id === path.id || topics.some(topic => { const status = progress?.topic_status[`${path.id}:${topic.id}`]; return Boolean(status && status !== 'not_started') })
  const nextIndex = topics.findIndex(topic => progress?.topic_status[`${path.id}:${topic.id}`] !== 'mastered')
  return { topics, mastered, completed, started, percent: topics.length ? Math.round(mastered / topics.length * 100) : 0, nextIndex, next: topics[nextIndex] }
}
