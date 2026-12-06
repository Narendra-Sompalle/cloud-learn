import { Platform } from 'react-native'
import { apiConnection, apiRequest, ApiError, notifyAuthExpiry } from './api'
import { readAIEvents, type AIEvent } from '@/domain/sse'
export type AIUsage = { ai_enabled: boolean; block_reason: string | null; total_tokens_remaining: number; included_token_limit: number; included_tokens_used: number; period_end: string }
export type AIContext = { kind: 'lesson'; pathId: string; topicId: string; purpose?: 'lesson' | 'exam_review' } | { kind: 'challenge'; challengeId: string; questionId: string }
export type AIHistory = { role: 'user' | 'assistant'; content: string }
export const getAIUsage = (learnerId: string) => apiRequest<AIUsage>(`/api/v1/learners/${encodeURIComponent(learnerId)}/ai-usage`)
export function aiAvailability(usage: AIUsage) {
  if (usage.ai_enabled && usage.total_tokens_remaining > 0) return ''
  return usage.block_reason === 'AI_TOKEN_LIMIT_REACHED' || usage.total_tokens_remaining <= 0
    ? 'Your daily AI allowance is used up. You can continue learning and try AI again after it resets.'
    : 'AI help is currently unavailable. Your lessons and published explanations are still available.'
}
export async function requestAI(context: AIContext, message: string, history: AIHistory[], conversationId: string | undefined, receive: (event: AIEvent) => void, signal: AbortSignal) {
  const path = context.kind === 'challenge' ? `/api/v1/quiz-challenges/${encodeURIComponent(context.challengeId)}/questions/${encodeURIComponent(context.questionId)}/explain` : '/api/v1/ai/tutor'
  const body = context.kind === 'lesson' ? JSON.stringify({ path_id: context.pathId, topic_id: context.topicId, message, history: history.slice(-20).map(item => ({ ...item, content: item.content.slice(0, 3000) })), ...(conversationId ? { conversation_id: conversationId } : {}), purpose: context.purpose ?? 'lesson' }) : undefined
  const controller = new AbortController()
  const abort = () => controller.abort()
  signal.addEventListener('abort', abort)
  if (signal.aborted) controller.abort()
  let timedOut = false, succeeded = false
  const timer = setTimeout(() => { timedOut = true; controller.abort() }, 120000)
  try {
    const connection = apiConnection(path, { method: 'POST', body, signal: controller.signal, headers: { Accept: 'text/event-stream' } })
    const streamingFetch = Platform.OS === 'web' ? globalThis.fetch : (await import('expo/fetch')).fetch
    const response = await streamingFetch(connection.url, connection.init)
    if (!response.ok) {
      if (response.status === 401) notifyAuthExpiry()
      let message = response.status === 503 ? 'AI help is currently unavailable. Please try again later.' : `AI help could not start (${response.status}).`
      try { const data = await response.json(); if (response.status !== 503) message = typeof data.detail === 'string' ? data.detail : data.error?.message ?? message } catch { /* retain safe error */ }
      throw new ApiError(message, response.status)
    }
    if (!response.headers.get('content-type')?.includes('text/event-stream')) throw new ApiError('The AI service returned an unexpected response. Please retry.')
    await readAIEvents(response as Response, event => { if (!signal.aborted) receive(event) })
    succeeded = true
  } catch (error) {
    if (timedOut) throw new ApiError('AI help took too long. Please try again with a shorter question.')
    if (signal.aborted) throw error
    if (error instanceof Error) throw error
    throw new ApiError('Could not reach AI help. Check your connection and try again.')
  } finally { clearTimeout(timer); signal.removeEventListener('abort', abort); if (!succeeded) controller.abort() }
}
