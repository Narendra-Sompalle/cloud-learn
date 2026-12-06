import { AppState } from 'react-native'
import { act, fireEvent, render, waitFor, within } from '@testing-library/react-native'
import ChallengesScreen from '@/app/challenges'
import ChallengeScreen from '@/app/challenge/[id]'
import { clearChallengeTurn } from '@/domain/challenge-turn'
import { challengesApi, type Challenge } from '@/services/challenges'
const mockPush = jest.fn(), mockReplace = jest.fn(), mockRefresh = jest.fn().mockResolvedValue(undefined)
let mockRouteMode = 'quiz'
const mockUser = { id: 'account', learner_id: 'learner', display_name: 'Learner' }
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush, replace: mockReplace }), useLocalSearchParams: () => ({ id: 'challenge-one', mode: mockRouteMode }), useFocusEffect: (effect: () => unknown) => require('react').useEffect(effect, [effect]) }))
jest.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: mockUser, ready: true }) }))
jest.mock('@/contexts/LearnerContext', () => ({ useLearner: () => ({ refresh: mockRefresh, errors: [], wallet: { available: 155 } }) }))
jest.mock('@/services/challenges', () => ({ ...jest.requireActual('@/services/challenges'), challengesApi: { courses: jest.fn(), recommendations: jest.fn(), history: jest.fn(), create: jest.fn(), get: jest.fn(), decide: jest.fn(), submit: jest.fn(), presence: jest.fn(), answer: jest.fn(), block: jest.fn(), report: jest.fn() } }))
const challenge = { id: 'challenge-one', status: 'pending', direction: 'received', course_name: 'Cloud Foundations', opponent: { display_name: 'Other Learner', match_label: null }, expires_at: '2099-01-01T00:00:00Z', my_submitted: false, blocked_by_me: false, question_count: 1, results: null } as Challenge
const person = { display_name: 'Other Learner', selection_token: 'a'.repeat(32), selection_key: 'stable-person', shared_courses: [{ id: 'path', name: 'Cloud Foundations', selection_token: 'a'.repeat(32), status: 'in_progress', opponent_status: 'completed' }, { id: 'second', name: 'Data Fundamentals', selection_token: 'c'.repeat(32), status: 'completed', opponent_status: 'in_progress' }], match_label: null, challenge_eligible: true, status: 'active' as const }
beforeEach(() => {
  clearChallengeTurn('learner', 'challenge-one'); jest.clearAllMocks(); Object.values(challengesApi).forEach(fn => (fn as jest.Mock).mockReset()); mockRouteMode = 'quiz'; mockRefresh.mockResolvedValue(undefined)
  jest.mocked(challengesApi.courses).mockResolvedValue([{ id: 'path', name: 'Cloud Foundations' }])
  jest.mocked(challengesApi.recommendations).mockResolvedValue({ users: [person], can_challenge: true, available_xp: 155, challenge_block_reason: null })
  jest.mocked(challengesApi.history).mockResolvedValue([])
  jest.mocked(challengesApi.presence).mockResolvedValue({})
})
async function choosePlayer(screen: Awaited<ReturnType<typeof render>>, courseName = 'Cloud Foundations') {
  await waitFor(() => expect(screen.getByRole('button', { name: 'Challenge Other Learner' })).not.toBeDisabled())
  await fireEvent.press(screen.getByRole('button', { name: 'Challenge Other Learner' }))
  expect(screen.getByRole('button', { name: 'Continue' })).toBeDisabled()
  await fireEvent.press(screen.getByRole('radio', { name: courseName }))
  await fireEvent.press(screen.getByRole('button', { name: 'Continue' }))
}
it('lists people first and requires a shared-course choice and matchup preview before creating a challenge with an idempotency key', async () => {
  jest.mocked(challengesApi.create).mockResolvedValue({ ...challenge, status: 'draft', direction: 'sent' })
  const screen = await render(<ChallengesScreen/>)
  await waitFor(() => expect(challengesApi.recommendations).toHaveBeenCalledWith('quiz', '', '', 100))
  expect(screen.queryByRole('button', { name: 'Cloud Foundations' })).toBeNull()
  await choosePlayer(screen)
  expect(screen.getByText('Ready to challenge?')).toBeTruthy()
  expect(challengesApi.create).not.toHaveBeenCalled()
  await fireEvent.press(screen.getByRole('button', { name: 'Start challenge' }))
  await waitFor(() => expect(challengesApi.create).toHaveBeenCalledTimes(1))
  expect(challengesApi.create).toHaveBeenCalledWith('quiz', 'path', 'a'.repeat(32), expect.stringMatching(/^[a-f0-9-]{36}$/))
  await waitFor(() => expect(mockPush).toHaveBeenCalledWith({ pathname: '/challenge/[id]', params: { id: 'challenge-one', mode: 'quiz' } }))
})
it('reuses the same request identifier after a failed start instead of creating a second invitation', async () => {
  jest.mocked(challengesApi.create).mockRejectedValueOnce(new Error('Connection interrupted')).mockResolvedValue({ ...challenge, status: 'draft' })
  const screen = await render(<ChallengesScreen/>); await choosePlayer(screen)
  await fireEvent.press(screen.getByRole('button', { name: 'Start challenge' }))
  await waitFor(() => expect(screen.getByText('Connection interrupted')).toBeTruthy())
  await fireEvent.press(screen.getByRole('button', { name: 'Start challenge' }))
  await waitFor(() => expect(challengesApi.create).toHaveBeenCalledTimes(2))
  expect(jest.mocked(challengesApi.create).mock.calls[0][3]).toBe(jest.mocked(challengesApi.create).mock.calls[1][3])
})
it('starts the chosen shared course with its own token instead of the first course token', async () => {
  jest.mocked(challengesApi.create).mockResolvedValue({ ...challenge, status: 'draft' })
  const screen = await render(<ChallengesScreen/>); await choosePlayer(screen, 'Data Fundamentals')
  expect(screen.getAllByText('Data Fundamentals').length).toBeGreaterThan(0)
  await fireEvent.press(screen.getByRole('button', { name: 'Start challenge' }))
  await waitFor(() => expect(challengesApi.create).toHaveBeenCalledWith('quiz', 'second', 'c'.repeat(32), expect.any(String)))
})
it('cancels course selection without creating an invitation or selecting a course', async () => {
  const screen = await render(<ChallengesScreen/>)
  await waitFor(() => expect(screen.getByRole('button', { name: 'Challenge Other Learner' })).not.toBeDisabled())
  await fireEvent.press(screen.getByRole('button', { name: 'Challenge Other Learner' }))
  await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }))
  expect(screen.queryByText('Ready to challenge?')).toBeNull()
  expect(challengesApi.create).not.toHaveBeenCalled()
})
it('selects a random eligible opponent for preview without starting automatically', async () => {
  jest.mocked(challengesApi.recommendations).mockResolvedValue({ users: [person, { ...person, display_name: 'Unavailable', selection_token: 'b'.repeat(32), selection_key: 'unavailable', challenge_eligible: false }], can_challenge: true, available_xp: 155, challenge_block_reason: null })
  const screen = await render(<ChallengesScreen/>)
  await waitFor(() => expect(screen.getByRole('button', { name: 'Random opponent' })).not.toBeDisabled())
  await fireEvent.press(screen.getByRole('button', { name: 'Random opponent' }))
  expect(screen.getByText('Choose a shared course')).toBeTruthy()
  expect(screen.getByRole('radio', { name: 'Cloud Foundations' })).toBeTruthy()
  expect(within(screen.getByTestId('shared-course-dialog')).queryByText('Unavailable')).toBeNull()
  expect(challengesApi.create).not.toHaveBeenCalled()
})
it('uses live presence and the live creation endpoint after the versus preview', async () => {
  mockRouteMode = 'live'
  jest.mocked(challengesApi.create).mockResolvedValue({ ...challenge, active_duel: true, direction: 'sent' })
  const screen = await render(<ChallengesScreen/>); await choosePlayer(screen)
  expect(challengesApi.presence).toHaveBeenCalledWith()
  expect(challengesApi.recommendations).toHaveBeenCalledWith('live', '', '', 48)
  await fireEvent.press(screen.getByRole('button', { name: 'Invite & play' }))
  await waitFor(() => expect(challengesApi.create).toHaveBeenCalledWith('live', 'path', person.selection_token, expect.any(String)))
})
it('switches Online and Offline to the corresponding backend modes without a second player filter', async () => {
  const screen = await render(<ChallengesScreen/>)
  await waitFor(() => expect(challengesApi.recommendations).toHaveBeenCalledWith('quiz', '', '', 100))
  expect(screen.getByRole('tab', { name: 'Offline' }).props.accessibilityState.selected).toBe(true)
  expect(screen.queryByRole('tab', { name: 'Online now' })).toBeNull()
  await fireEvent.press(screen.getByRole('tab', { name: 'Online' }))
  await waitFor(() => expect(challengesApi.recommendations).toHaveBeenCalledWith('live', '', '', 48))
  expect(challengesApi.presence).toHaveBeenCalled()
  expect(screen.getByRole('tab', { name: 'Online' }).props.accessibilityState.selected).toBe(true)
  expect(screen.getByRole('tab', { name: 'Online' }).props.accessibilityHint).toContain('Both players join')
  await fireEvent.press(screen.getByRole('tab', { name: 'Offline' }))
  await waitFor(() => expect(challengesApi.recommendations).toHaveBeenLastCalledWith('quiz', '', '', 100))
  expect(screen.getByRole('tab', { name: 'Offline' }).props.accessibilityHint).toContain('opponent can answer later')
})
it('keeps search collapsed, searches on demand, clears on close and provides an explicit back to Practice', async () => {
  const screen = await render(<ChallengesScreen/>)
  await waitFor(() => expect(screen.getByRole('button', { name: 'Challenge Other Learner' })).toBeTruthy())
  expect(screen.getByText('Select Opponent')).toBeTruthy()
  expect(screen.queryByLabelText('Search learners')).toBeNull()
  await fireEvent.press(screen.getByRole('button', { name: 'Search opponents' }))
  await fireEvent.changeText(screen.getByLabelText('Search learners'), 'Other')
  await waitFor(() => expect(challengesApi.recommendations).toHaveBeenLastCalledWith('quiz', '', 'Other', 100))
  await fireEvent.press(screen.getByRole('button', { name: 'Close search' }))
  await waitFor(() => expect(challengesApi.recommendations).toHaveBeenLastCalledWith('quiz', '', '', 100))
  expect(screen.queryByLabelText('Search learners')).toBeNull()
  await fireEvent.press(screen.getByRole('button', { name: 'Back to Practice' }))
  expect(mockReplace).toHaveBeenCalledWith('/practice')
})
it('shows the server eligibility reason and prevents all start controls when XP is insufficient', async () => {
  jest.mocked(challengesApi.recommendations).mockResolvedValue({ users: [person], can_challenge: false, available_xp: 0, challenge_block_reason: 'Study a course to earn more XP.' })
  const screen = await render(<ChallengesScreen/>)
  await waitFor(() => expect(screen.getByText('Study a course to earn more XP.')).toBeTruthy())
  expect(screen.getByRole('button', { name: 'Challenge Other Learner' })).toBeDisabled()
  expect(screen.getByRole('button', { name: 'Random opponent' })).toBeDisabled()
  expect(challengesApi.create).not.toHaveBeenCalled()
})
it('confirms and sends a decline to the existing backend decision endpoint', async () => {
  jest.mocked(challengesApi.get).mockResolvedValueOnce(challenge).mockResolvedValue({ ...challenge, status: 'declined' })
  jest.mocked(challengesApi.decide).mockResolvedValue({ ...challenge, status: 'declined' })
  const screen = await render(<ChallengeScreen/>)
  await waitFor(() => expect(screen.getByText('You have been invited')).toBeTruthy())
  await fireEvent.press(screen.getByRole('button', { name: 'Decline invitation' }))
  expect(challengesApi.decide).not.toHaveBeenCalled()
  await fireEvent.press(screen.getByRole('button', { name: 'Decline challenge' }))
  await waitFor(() => expect(challengesApi.decide).toHaveBeenCalledWith('quiz', 'challenge-one', 'decline'))
})
it('collects structured statement answers and submits their server IDs', async () => {
  const question = { id: 'question', question_type: 'yes_no_statements', prompt: 'Choose for each statement', options: [], content: { statements: [{ id: 'statement-one', text: 'A statement' }] } }
  jest.mocked(challengesApi.get).mockResolvedValue({ ...challenge, status: 'accepted', questions: [question] })
  jest.mocked(challengesApi.submit).mockResolvedValue({ ...challenge, status: 'accepted', my_submitted: true })
  const screen = await render(<ChallengeScreen/>)
  await waitFor(() => expect(screen.getByRole('radio', { name: /Yes/ })).toBeTruthy())
  await fireEvent.press(screen.getByRole('radio', { name: /Yes/ }))
  await fireEvent.press(screen.getByRole('button', { name: 'Submit challenge answers' }))
  await waitFor(() => expect(challengesApi.submit).toHaveBeenCalledWith('challenge-one', { question: { 'statement-one': 'yes' } }))
})
it('uses ten seconds per non-live question, auto-advances, locks earlier answers and submits on the last timeout', async () => {
  jest.useFakeTimers()
  const appState = Object.getOwnPropertyDescriptor(AppState, 'currentState')!
  Object.defineProperty(AppState, 'currentState', { configurable: true, value: 'active' })
  try {
    const options = [{ id: 'a', text: 'Compute' }, { id: 'b', text: 'Storage' }]
    const active = { ...challenge, status: 'accepted' as const, question_count: 2, questions: [{ id: 'first', prompt: 'First', options }, { id: 'second', prompt: 'Second', options }] }
    jest.mocked(challengesApi.get).mockResolvedValue(active)
    jest.mocked(challengesApi.submit).mockImplementation(async () => { const saved = { ...active, my_submitted: true, questions: undefined }; jest.mocked(challengesApi.get).mockResolvedValue(saved); return saved })
    const screen = await render(<ChallengeScreen/>)
    await waitFor(() => expect(screen.getByRole('timer', { name: '10 seconds remaining' })).toBeTruthy())
    await fireEvent.press(screen.getByRole('radio', { name: /Compute/ }))
    await act(async () => { jest.advanceTimersByTime(10000) })
    expect(screen.getByText('Question 2 of 2')).toBeTruthy()
    expect(screen.getByRole('timer', { name: '10 seconds remaining' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Previous' })).toBeNull()
    expect(screen.getByRole('radio', { name: /Compute/ }).props.accessibilityState.checked).toBe(false)
    await act(async () => { jest.advanceTimersByTime(10000) })
    await waitFor(() => expect(challengesApi.submit).toHaveBeenCalledWith('challenge-one', { first: 'a' }))
    expect(challengesApi.submit).toHaveBeenCalledTimes(1)
  } finally { Object.defineProperty(AppState, 'currentState', appState); jest.useRealTimers() }
})
it('shows the live timer and posts the current answer once without inventing a running score', async () => {
  mockRouteMode = 'live'
  const question = { id: 'q', prompt: 'Pick a service', options: [{ id: 'a', text: 'Compute' }] }
  const live = { ...challenge, active_duel: true, status: 'accepted' as const, questions: [question], current_question: 0, question_deadline_at: new Date(Date.now() + 10000).toISOString() }
  const answered = { ...live, my_current_answer: 'a', my_current_answer_submitted: true }
  jest.mocked(challengesApi.get).mockResolvedValueOnce(live).mockResolvedValue(answered)
  jest.mocked(challengesApi.answer).mockResolvedValue(answered)
  const screen = await render(<ChallengeScreen/>)
  await waitFor(() => expect(screen.getByRole('radio', { name: /Compute/ })).toBeTruthy())
  expect(screen.getByRole('timer')).toBeTruthy()
  expect(screen.queryByText('Final score')).toBeNull()
  await fireEvent.press(screen.getByRole('radio', { name: /Compute/ }))
  await fireEvent.press(screen.getByRole('button', { name: 'Check answer' }))
  await waitFor(() => expect(screen.getByRole('button', { name: 'Answer sent' })).toBeDisabled())
  expect(challengesApi.answer).toHaveBeenCalledTimes(1)
  expect(challengesApi.answer).toHaveBeenCalledWith('challenge-one', 'q', 'a')
})
it('starts a fresh ten-second timer when moving to the next quiz question early', async () => {
  jest.useFakeTimers()
  const appState = Object.getOwnPropertyDescriptor(AppState, 'currentState')!
  Object.defineProperty(AppState, 'currentState', { configurable: true, value: 'active' })
  try {
    const options = [{ id: 'a', text: 'Compute' }]
    jest.mocked(challengesApi.get).mockResolvedValue({ ...challenge, status: 'accepted', question_count: 2, questions: [{ id: 'one', prompt: 'First', options }, { id: 'two', prompt: 'Second', options }] })
    const screen = await render(<ChallengeScreen/>)
    await waitFor(() => expect(screen.getByRole('timer', { name: '10 seconds remaining' })).toBeTruthy())
    await act(async () => { jest.advanceTimersByTime(3000) })
    expect(screen.getByRole('timer', { name: '7 seconds remaining' })).toBeTruthy()
    await fireEvent.press(screen.getByRole('button', { name: 'Next question' }))
    expect(screen.getByText('Question 2 of 2')).toBeTruthy()
    expect(screen.getByRole('timer', { name: '10 seconds remaining' })).toBeTruthy()
  } finally { Object.defineProperty(AppState, 'currentState', appState); jest.useRealTimers() }
})
it('does not submit an answer after the server deadline has passed', async () => {
  mockRouteMode = 'live'
  jest.mocked(challengesApi.get).mockResolvedValue({ ...challenge, status: 'accepted', questions: [{ id: 'q', prompt: 'Timed', options: [{ id: 'a', text: 'Compute' }] }], question_deadline_at: new Date(Date.now() - 1000).toISOString() })
  const screen = await render(<ChallengeScreen/>)
  await waitFor(() => expect(screen.getByRole('button', { name: 'Syncing next question…' })).toBeDisabled())
  expect(challengesApi.answer).not.toHaveBeenCalled()
})
it('keeps pending live questions hidden until both players enter and a server deadline exists', async () => {
  mockRouteMode = 'live'
  jest.mocked(challengesApi.get).mockResolvedValue({ ...challenge, direction: 'sent', active_duel: true, status: 'pending', questions: [{ id: 'q', prompt: 'Do not show before acceptance', options: [{ id: 'a', text: 'Compute' }] }] })
  const screen = await render(<ChallengeScreen/>)
  await waitFor(() => expect(screen.getByText('Your live invitation is on its way')).toBeTruthy())
  expect(screen.queryByText('Do not show before acceptance')).toBeNull()
  expect(screen.queryByRole('button', { name: 'Check answer' })).toBeNull()
  expect(challengesApi.answer).not.toHaveBeenCalled()
})
it('requires confirmation before discarding unsent quiz answers', async () => {
  jest.mocked(challengesApi.get).mockResolvedValue({ ...challenge, status: 'draft', questions: [{ id: 'q', prompt: 'Pick', options: [{ id: 'a', text: 'Compute' }] }] })
  const screen = await render(<ChallengeScreen/>)
  await waitFor(() => expect(screen.getByRole('radio', { name: /Compute/ })).toBeTruthy())
  await fireEvent.press(screen.getByRole('radio', { name: /Compute/ }))
  await fireEvent.press(screen.getByRole('button', { name: 'Back' }))
  expect(mockReplace).not.toHaveBeenCalled()
  await fireEvent.press(screen.getByRole('button', { name: 'Leave screen' }))
  expect(mockReplace).toHaveBeenCalledWith({ pathname: '/challenges', params: { mode: 'quiz' } })
})
