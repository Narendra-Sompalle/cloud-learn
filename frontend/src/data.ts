import type { LearnerProgress, TopicStatus } from './types'

export const statusFor = (progress: LearnerProgress, pathId: string, topicId: string): TopicStatus =>
  progress.topicStatus[`${pathId}:${topicId}`] ?? 'Not started'
