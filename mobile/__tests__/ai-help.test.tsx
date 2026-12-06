import { fireEvent, render, waitFor } from '@testing-library/react-native'
import { AIHelp } from '@/components/AIHelp'
import { getAIUsage, requestAI } from '@/services/ai'
jest.mock('expo-router', () => ({ useFocusEffect: (effect: () => unknown) => require('react').useEffect(effect, [effect]) }))
jest.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'a', learner_id: 'learner' } }) }))
jest.mock('@/services/ai', () => ({ ...jest.requireActual('@/services/ai'), getAIUsage: jest.fn(), requestAI: jest.fn() }))
const usage = { ai_enabled: true, block_reason: null, total_tokens_remaining: 100, included_token_limit: 100, included_tokens_used: 0, period_end: '2099-01-01' }
beforeEach(() => { jest.clearAllMocks(); jest.mocked(getAIUsage).mockResolvedValue(usage) })
it('uses the authenticated lesson context and renders the completed server answer', async () => {
  jest.mocked(requestAI).mockImplementation(async (_context, _message, _history, _conversation, receive) => { receive({ event: 'delta', data: { text: 'A cloud lesson.' } }); receive({ event: 'done', data: { answer: 'A cloud lesson.' } }) })
  const screen = await render(<AIHelp context={{ kind: 'lesson', pathId: 'path', topicId: 'topic' }}/>)
  expect(getAIUsage).not.toHaveBeenCalled()
  await fireEvent.press(screen.getByRole('button', { name: 'Ask AI tutor' }))
  await waitFor(() => expect(screen.getByRole('button', { name: 'Explain simply' })).toBeTruthy())
  await fireEvent.press(screen.getByRole('button', { name: 'Explain simply' }))
  await waitFor(() => expect(screen.getByText('A cloud lesson.')).toBeTruthy())
  expect(requestAI).toHaveBeenCalledWith({ kind: 'lesson', pathId: 'path', topicId: 'topic' }, 'Explain simply', [], undefined, expect.any(Function), expect.any(AbortSignal))
})
it('shows the backend quota limit without sending a generation request', async () => {
  jest.mocked(getAIUsage).mockResolvedValue({ ...usage, ai_enabled: false, total_tokens_remaining: 0, block_reason: 'AI_TOKEN_LIMIT_REACHED' })
  const screen = await render(<AIHelp context={{ kind: 'lesson', pathId: 'path', topicId: 'topic' }}/>)
  await fireEvent.press(screen.getByRole('button', { name: 'Ask AI tutor' }))
  await waitFor(() => expect(screen.getByText(/daily AI allowance is used up/)).toBeTruthy())
  expect(screen.queryByRole('button', { name: 'Explain simply' })).toBeNull()
  expect(requestAI).not.toHaveBeenCalled()
})
