import { fireEvent, render, waitFor } from '@testing-library/react-native'
import { MobileHeader } from '@/components/MobileHeader'
import LearnScreen from '@/app/learn'
import LeaderboardScreen from '@/app/leaderboard'
import { getCatalog, getLearnerCatalog, getLeaderboard, getLeaderboardCourses, getProviders } from '@/services/api'

const mockPush = jest.fn()
let mockUser: { id: string; learner_id: string } | null = null
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush }), useFocusEffect: (effect: () => unknown) => require('react').useEffect(effect, [effect]) }))
jest.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: mockUser, ready: true }) }))
jest.mock('@/services/api', () => ({ ...jest.requireActual('@/services/api'), getCatalog: jest.fn(), getLearnerCatalog: jest.fn(), getLeaderboard: jest.fn(), getLeaderboardCourses: jest.fn(), getProviders: jest.fn() }))
beforeEach(() => {
  jest.clearAllMocks(); mockUser = null
  jest.mocked(getCatalog).mockResolvedValue([])
  jest.mocked(getLearnerCatalog).mockResolvedValue([])
  jest.mocked(getLeaderboardCourses).mockResolvedValue([])
  jest.mocked(getProviders).mockResolvedValue([{ id: 'azure', name: 'Microsoft Azure' }])
})
it('exposes and routes all public navigation destinations', async () => {
  const screen = await render(<MobileHeader active="leaderboard"/>)
  for (const [name, route] of [['Learn', '/learn'], ['Leaderboard', '/leaderboard'], ['Discuss', '/discussions']]) {
    await fireEvent.press(screen.getByRole('button', { name: 'Open all sections' }))
    await fireEvent.press(screen.getByRole('link', { name }))
    expect(mockPush).toHaveBeenLastCalledWith(route)
  }
  await fireEvent.press(screen.getByRole('button', { name: 'Open all sections' }))
  expect(screen.getByRole('link', { name: 'Leaderboard' }).props.accessibilityState.selected).toBe(true)
})
it('opens Learn directly on the catalog without the public home hero', async () => {
  const screen = await render(<LearnScreen/>)
  await waitFor(() => expect(screen.getByText('Explore All Courses')).toBeTruthy())
  expect(screen.queryByText(/Learn a skill/)).toBeNull()
})
it('renders public daily ranking from the backend and recovers from a load error', async () => {
  jest.mocked(getLeaderboard).mockRejectedValueOnce(new Error('Ranking unavailable')).mockResolvedValueOnce({ items: [{ rank: 1, display_name: 'Learner One', earned: 42 }] })
  const screen = await render(<LeaderboardScreen/>)
  await waitFor(() => expect(screen.getByText('Ranking unavailable')).toBeTruthy())
  await fireEvent.press(screen.getByText('Try again'))
  await waitFor(() => expect(screen.getByText('Learner One')).toBeTruthy())
  expect(screen.getByLabelText('Rank 1, Learner One, 42 XP today')).toBeTruthy()
  expect(getLeaderboard).toHaveBeenLastCalledWith(false, 'daily', 0, undefined)
})
it('uses the signed-in ranking API and switches the selected period', async () => {
  mockUser = { id: 'account', learner_id: 'learner' }
  jest.mocked(getLeaderboard).mockResolvedValue({ items: [], my_rank: 4, my_score: 155 })
  const screen = await render(<LeaderboardScreen/>)
  await waitFor(() => expect(screen.getByText('Your rank: #4')).toBeTruthy())
  await fireEvent.press(screen.getByRole('tab', { name: 'Total' }))
  await waitFor(() => expect(getLeaderboard).toHaveBeenLastCalledWith(true, 'overall', 0, undefined))
})
