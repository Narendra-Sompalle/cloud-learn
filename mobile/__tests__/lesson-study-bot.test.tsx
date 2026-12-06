import { act, fireEvent, render, waitFor } from '@testing-library/react-native'
import { AppState, type AppStateStatus } from 'react-native'
import { LessonStudyBot } from '@/components/LessonStudyBot'
import { getAIUsage, requestAI } from '@/services/ai'
const close = jest.fn(), open = jest.fn()
jest.mock('expo-router', () => ({ useFocusEffect: (effect: () => unknown) => require('react').useEffect(effect, [effect]) }))
jest.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'a', learner_id: 'learner' } }) }))
jest.mock('@/hooks/useReducedMotion', () => ({ useReducedMotion: () => true }))
jest.mock('@/services/ai', () => ({ ...jest.requireActual('@/services/ai'), getAIUsage: jest.fn(), requestAI: jest.fn() }))
const props = { pathId: 'path', topicId: 'topic', topicTitle: 'Cloud Concepts', onOpen: open, onClose: close }
const usage = { ai_enabled: true, block_reason: null, total_tokens_remaining: 100, included_token_limit: 100, included_tokens_used: 0, period_end: '2099-01-01' }
beforeEach(() => {
  jest.clearAllMocks(); jest.mocked(getAIUsage).mockResolvedValue(usage)
  jest.mocked(requestAI).mockImplementation(async (_context, _message, _history, _conversation, receive) => {
    receive({ event: 'meta', data: { conversation_id: 'chat-1' } })
    receive({ event: 'delta', data: { text: 'Cloud resources are shared.' } })
    receive({ event: 'done', data: { answer: 'Cloud resources are shared.' } })
  })
})
afterEach(() => jest.restoreAllMocks())
it('opens a topic-grounded bot, keeps history and draft on minimize, and sends follow-ups', async () => {
  const screen = await render(<LessonStudyBot {...props} open={false}/>)
  expect(requestAI).not.toHaveBeenCalled(); expect(getAIUsage).not.toHaveBeenCalled()
  await fireEvent.press(screen.getByRole('button', { name: 'Open study bot' })); expect(open).toHaveBeenCalled()
  await screen.rerender(<LessonStudyBot {...props} open/>)
  await waitFor(() => expect(screen.getByText('Cloud resources are shared.')).toBeTruthy())
  expect(requestAI).toHaveBeenCalledWith({ kind: 'lesson', pathId: 'path', topicId: 'topic' }, expect.stringContaining('Cloud Concepts'), [], undefined, expect.any(Function), expect.any(AbortSignal))
  await waitFor(() => expect(screen.getByRole('button', { name: 'Send message' })).toBeTruthy())
  await fireEvent.changeText(screen.getByLabelText('Ask about this lesson'), 'What is a virtual machine?')
  await fireEvent.press(screen.getByRole('button', { name: 'Minimize study bot' })); expect(close).toHaveBeenCalled()
  await screen.rerender(<LessonStudyBot {...props} open={false}/>)
  await screen.rerender(<LessonStudyBot {...props} open/>)
  expect(screen.getByLabelText('Ask about this lesson')).toHaveDisplayValue('What is a virtual machine?')
  expect(screen.getByText('Cloud resources are shared.')).toBeTruthy()
  expect(requestAI).toHaveBeenCalledTimes(1)
  await waitFor(() => expect(screen.getByRole('button', { name: 'Send message' })).toBeEnabled())
  await fireEvent.press(screen.getByRole('button', { name: 'Send message' }))
  await waitFor(() => expect(requestAI).toHaveBeenCalledTimes(2))
  expect(requestAI).toHaveBeenLastCalledWith(expect.anything(), 'What is a virtual machine?', expect.arrayContaining([{ role: 'assistant', content: 'Cloud resources are shared.' }]), 'chat-1', expect.any(Function), expect.any(AbortSignal))
})
it('uses the requested real-world prompt once and preserves generation errors for retry', async () => {
  jest.mocked(requestAI).mockRejectedValue(new Error('Connection interrupted'))
  const screen = await render(<LessonStudyBot {...props} open initialQuestion={{ id: 1, text: 'Give a real-world example of Cloud Concepts' }}/>)
  await waitFor(() => expect(screen.getByText('Connection interrupted')).toBeTruthy())
  expect(requestAI).toHaveBeenCalledTimes(1)
  expect(requestAI).toHaveBeenCalledWith(expect.anything(), 'Give a real-world example of Cloud Concepts', [], undefined, expect.any(Function), expect.any(AbortSignal))
  await waitFor(() => expect(screen.getByRole('button', { name: 'Real example' })).toBeEnabled())
  expect(screen.getByText('Connection interrupted')).toBeTruthy()
})
it('honors backend quota and does not generate an answer when blocked', async () => {
  jest.mocked(getAIUsage).mockResolvedValue({ ...usage, ai_enabled: false, total_tokens_remaining: 0, block_reason: 'AI_TOKEN_LIMIT_REACHED' })
  const screen = await render(<LessonStudyBot {...props} open/>)
  await waitFor(() => expect(screen.getByText(/daily AI allowance is used up/)).toBeTruthy())
  expect(requestAI).not.toHaveBeenCalled()
  expect(screen.getByRole('button', { name: 'Simple English' })).toBeDisabled()
  expect(screen.getByRole('button', { name: 'Minimize study bot' })).toBeEnabled()
})
it('stops a stream on minimize and preserves partial text instead of inventing a completed answer', async () => {
  let signal: AbortSignal | undefined
  jest.mocked(requestAI).mockImplementation(async (_context, _message, _history, _conversation, receive, value) => {
    signal = value; receive({ event: 'delta', data: { text: 'A partial explanation' } })
    await new Promise<void>(resolve => value.addEventListener('abort', () => resolve(), { once: true }))
  })
  const screen = await render(<LessonStudyBot {...props} open/>)
  await waitFor(() => expect(screen.getByText('A partial explanation')).toBeTruthy())
  await fireEvent.press(screen.getByRole('button', { name: 'Minimize study bot' }))
  expect(signal?.aborted).toBe(true)
  await waitFor(() => expect(screen.getByText('Partial answer')).toBeTruthy())
})
it('aborts background streams without fetching usage while the app is inactive', async () => {
  const listeners: ((state: AppStateStatus) => void)[] = []
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_name, callback) => { listeners.push(callback); return { remove: jest.fn() } })
  let signal: AbortSignal | undefined
  jest.mocked(requestAI).mockImplementation(async (_context, _message, _history, _conversation, receive, value) => {
    signal = value; receive({ event: 'delta', data: { text: 'Still explaining' } })
    await new Promise<void>(resolve => value.addEventListener('abort', () => resolve(), { once: true }))
  })
  const screen = await render(<LessonStudyBot {...props} open/>)
  await waitFor(() => expect(screen.getByText('Still explaining')).toBeTruthy())
  await act(async () => listeners.forEach(listener => listener('background')))
  expect(signal?.aborted).toBe(true)
  expect(getAIUsage).toHaveBeenCalledTimes(1)
})
