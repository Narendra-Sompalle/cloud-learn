import { Platform } from 'react-native'
import { requestAI } from '@/services/ai'
import { subscribeToAuthExpiry } from '@/services/api'
import { readAIEvents } from '@/domain/sse'

jest.mock('@/domain/sse', () => ({ readAIEvents: jest.fn() }))
const context = { kind: 'lesson' as const, pathId: 'path', topicId: 'topic', purpose: 'exam_review' as const }
const platform = Platform.OS
beforeEach(() => { jest.clearAllMocks(); Platform.OS = 'web' })
afterEach(() => { Platform.OS = platform })
it('uses the cookie session and server lesson context for streaming review', async () => {
  const signal = new AbortController().signal
  globalThis.fetch = jest.fn().mockResolvedValue({ ok: true, headers: { get: () => 'text/event-stream' } })
  await requestAI(context, 'Explain my saved answer', [{ role: 'user', content: 'Earlier question' }], 'conversation', () => {}, signal)
  expect(globalThis.fetch).toHaveBeenCalledWith(expect.stringContaining('/api/v1/ai/tutor'), expect.objectContaining({ credentials: 'include', method: 'POST', headers: expect.objectContaining({ Accept: 'text/event-stream', 'Content-Type': 'application/json' }) }))
  const init = jest.mocked(globalThis.fetch).mock.calls[0][1]!
  expect(JSON.parse(init.body as string)).toEqual({ path_id: 'path', topic_id: 'topic', message: 'Explain my saved answer', history: [{ role: 'user', content: 'Earlier question' }], conversation_id: 'conversation', purpose: 'exam_review' })
  expect(init.signal?.aborted).toBe(false)
  expect(readAIEvents).toHaveBeenCalledTimes(1)
})
it('expires private account state when AI rejects the session', async () => {
  const expired = jest.fn(), unsubscribe = subscribeToAuthExpiry(expired)
  globalThis.fetch = jest.fn().mockResolvedValue({ ok: false, status: 401, json: async () => ({ detail: 'Session expired' }) })
  try {
    await expect(requestAI(context, 'Explain', [], undefined, () => {}, new AbortController().signal)).rejects.toMatchObject({ status: 401, message: 'Session expired' })
    expect(expired).toHaveBeenCalledTimes(1)
    expect(readAIEvents).not.toHaveBeenCalled()
  } finally { unsubscribe() }
})
it('gives a safe availability message for an unconfigured provider', async () => {
  globalThis.fetch = jest.fn().mockResolvedValue({ ok: false, status: 503, json: async () => ({ detail: 'Set provider secret' }) })
  await expect(requestAI(context, 'Explain', [], undefined, () => {}, new AbortController().signal)).rejects.toMatchObject({ status: 503, message: 'AI help is currently unavailable. Please try again later.' })
})
