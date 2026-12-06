import { act, fireEvent, render, waitFor, within } from '@testing-library/react-native'
import LeaderboardScreen from '@/app/leaderboard'
import { BottomNavigation } from '@/components/BottomNavigation'
import { LearningNavigationProvider } from '@/contexts/NavigationContext'
import { getLeaderboard, getLeaderboardCourses, type Leaderboard } from '@/services/api'
const mockReplace = jest.fn(), mockPush = jest.fn()
let mockUser: { id: string; learner_id: string } | null = { id: 'account', learner_id: 'learner' }
jest.mock('expo-router', () => ({ usePathname: () => '/leaderboard', useRouter: () => ({ replace: mockReplace, push: mockPush }), useFocusEffect: (effect: () => unknown) => require('react').useEffect(effect, [effect]) }))
jest.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: mockUser, ready: true }) }))
jest.mock('@/services/api', () => ({ ...jest.requireActual('@/services/api'), getLeaderboard: jest.fn(), getLeaderboardCourses: jest.fn() }))
const today: Leaderboard = { items: [{ profile_key: 'other', rank: 1, display_name: 'Other Learner', earned: 50, score: 50 }, { profile_key: 'mine', rank: 2, display_name: 'Current Learner', earned: 20, score: 20, is_me: true }], my_rank: 2, my_score: 20, metric: 'earned' }
beforeEach(() => {
  jest.clearAllMocks(); jest.mocked(getLeaderboard).mockReset(); jest.mocked(getLeaderboardCourses).mockReset()
  mockUser = { id: 'account', learner_id: 'learner' }
  jest.mocked(getLeaderboard).mockResolvedValue(today)
  jest.mocked(getLeaderboardCourses).mockResolvedValue([{ id: 'azure', name: 'Azure Fundamentals', status: 'in_progress' }, { id: 'data', name: 'Data Fundamentals', status: 'completed' }])
})
it('keeps the primary navigation visible across ranking sections', async () => {
  const screen = await render(<LearningNavigationProvider><LeaderboardScreen/><BottomNavigation/></LearningNavigationProvider>)
  await waitFor(() => expect(screen.getByText('Other Learner')).toBeTruthy())
  for (const section of ['Today', 'Total', 'Course wise']) {
    await fireEvent.press(screen.getByRole('tab', { name: section }))
    await waitFor(() => expect(screen.getByText('Other Learner')).toBeTruthy())
    for (const name of ['Learn', 'Practice', 'Community', 'Leaderboard', 'Profile']) {
      expect(screen.getByRole('tab', { name })).toBeTruthy()
    }
    expect(screen.getByRole('tab', { name: 'Leaderboard' }).props.accessibilityState.selected).toBe(true)
  }
})
it('offers Today, Total and Course wise and displays the actual metric returned for Total', async () => {
  const screen = await render(<LeaderboardScreen/>)
  await waitFor(() => expect(screen.getByText('Other Learner')).toBeTruthy())
  expect(screen.getAllByRole('tab')).toHaveLength(3)
  expect(screen.getByRole('tab', { name: 'Today' }).props.accessibilityState.selected).toBe(true)
  expect(getLeaderboardCourses).not.toHaveBeenCalled()
  jest.mocked(getLeaderboard).mockResolvedValue({ ...today, metric: 'available_balance', my_score: 120 })
  await fireEvent.press(screen.getByRole('tab', { name: 'Total' }))
  await waitFor(() => expect(getLeaderboard).toHaveBeenLastCalledWith(true, 'overall', 0, undefined))
  await waitFor(() => expect(screen.getByText('XP AVAILABLE')).toBeTruthy())
  expect(screen.queryByText('XP EARNED')).toBeNull()
  expect(screen.getByText('Your rank: #2')).toBeTruthy()
})
it('loads only eligible courses, changes the course request and keeps results when the same course is selected', async () => {
  const screen = await render(<LeaderboardScreen/>)
  await fireEvent.press(screen.getByRole('tab', { name: 'Course wise' }))
  await waitFor(() => expect(getLeaderboard).toHaveBeenLastCalledWith(true, 'overall', 0, 'azure'))
  await fireEvent.press(screen.getByRole('button', { name: 'Choose leaderboard course' }))
  await fireEvent.press(screen.getByRole('radio', { name: 'Data Fundamentals' }))
  await waitFor(() => expect(getLeaderboard).toHaveBeenLastCalledWith(true, 'overall', 0, 'data'))
  await waitFor(() => expect(screen.getByText('Other Learner')).toBeTruthy())
  const calls = jest.mocked(getLeaderboard).mock.calls.length
  await fireEvent.press(screen.getByRole('button', { name: 'Choose leaderboard course' }))
  await fireEvent.press(screen.getByRole('radio', { name: 'Data Fundamentals' }))
  expect(getLeaderboard).toHaveBeenCalledTimes(calls)
  expect(screen.getByText('Other Learner')).toBeTruthy()
  await fireEvent.press(screen.getByRole('tab', { name: 'Today' }))
  await waitFor(() => expect(getLeaderboard).toHaveBeenLastCalledWith(true, 'daily', 0, undefined))
})
it('does not issue a global ranking request when no enrolled courses exist', async () => {
  jest.mocked(getLeaderboardCourses).mockResolvedValue([])
  const screen = await render(<LeaderboardScreen/>)
  await waitFor(() => expect(screen.getByText('Other Learner')).toBeTruthy())
  const before = jest.mocked(getLeaderboard).mock.calls.length
  await fireEvent.press(screen.getByRole('tab', { name: 'Course wise' }))
  await waitFor(() => expect(screen.getByText('Join your course leaderboard')).toBeTruthy())
  expect(getLeaderboard).toHaveBeenCalledTimes(before)
  await fireEvent.press(screen.getByRole('button', { name: 'Explore courses' }))
  expect(mockReplace).toHaveBeenCalledWith('/learn')
})
it('retries a failed enrollment lookup independently of the ranking endpoint', async () => {
  jest.mocked(getLeaderboardCourses).mockRejectedValueOnce(new Error('Courses unavailable')).mockResolvedValueOnce([{ id: 'azure', name: 'Azure Fundamentals' }])
  const screen = await render(<LeaderboardScreen/>)
  await fireEvent.press(screen.getByRole('tab', { name: 'Course wise' }))
  await waitFor(() => expect(screen.getByText('Courses unavailable')).toBeTruthy())
  await fireEvent.press(screen.getByRole('button', { name: 'Retry courses' }))
  await waitFor(() => expect(getLeaderboard).toHaveBeenLastCalledWith(true, 'overall', 0, 'azure'))
})
it('discards an earlier Today response after switching to Total', async () => {
  let resolveToday!: (data: Leaderboard) => void
  jest.mocked(getLeaderboard).mockImplementation((_signedIn, period) => period === 'daily' ? new Promise(resolve => { resolveToday = resolve }) : Promise.resolve({ items: [{ rank: 4, display_name: 'Total Leader', earned: 90, score: 120 }], metric: 'available_balance' }))
  const screen = await render(<LeaderboardScreen/>)
  await fireEvent.press(screen.getByRole('tab', { name: 'Total' }))
  await waitFor(() => expect(screen.getByText('Total Leader')).toBeTruthy())
  await act(async () => resolveToday(today))
  expect(screen.queryByText('Other Learner')).toBeNull()
  expect(screen.getByText('Total Leader')).toBeTruthy()
})
it('paginates backend ranks without duplicating stable people or collapsing equal names', async () => {
  jest.mocked(getLeaderboard).mockResolvedValueOnce({ ...today, next_offset: 25 }).mockResolvedValueOnce({ ...today, next_offset: null, items: [today.items[1], { profile_key: 'another', rank: 2, display_name: 'Other Learner', earned: 20, score: 20 }] })
  const screen = await render(<LeaderboardScreen/>)
  await waitFor(() => expect(screen.getByRole('button', { name: 'Load more learners' })).toBeTruthy())
  await fireEvent.press(screen.getByRole('button', { name: 'Load more learners' }))
  await waitFor(() => expect(getLeaderboard).toHaveBeenLastCalledWith(true, 'daily', 25, undefined))
  await waitFor(() => expect(screen.getAllByTestId('leaderboard-row')).toHaveLength(3))
  expect(screen.getAllByText('Other Learner')).toHaveLength(2)
  expect(screen.queryByRole('button', { name: 'Load more learners' })).toBeNull()
})
it('requires sign-in for Total and Course wise while preserving public Today', async () => {
  mockUser = null
  const screen = await render(<LeaderboardScreen/>)
  await waitFor(() => expect(getLeaderboard).toHaveBeenCalledWith(false, 'daily', 0, undefined))
  await fireEvent.press(screen.getByRole('tab', { name: 'Total' }))
  expect(screen.getByText('Sign in to continue')).toBeTruthy()
  expect(screen.queryByText('Other Learner')).toBeNull()
  await fireEvent.press(screen.getByRole('tab', { name: 'Course wise' }))
  expect(getLeaderboardCourses).not.toHaveBeenCalled()
  expect(getLeaderboard).not.toHaveBeenCalledWith(false, 'overall', expect.anything(), expect.anything())
  await fireEvent.press(screen.getByRole('button', { name: 'Log in' }))
  expect(mockPush).toHaveBeenCalledWith('/login')
})
it('preserves tied backend ranks, never invents a personal rank, and has an explicit back action', async () => {
  jest.mocked(getLeaderboard).mockResolvedValue({ items: [{ rank: 1, display_name: 'First', earned: 0 }, { rank: 1, display_name: 'Second', earned: 0 }], my_rank: null })
  const screen = await render(<LeaderboardScreen/>)
  await waitFor(() => expect(screen.getByText('Not ranked yet')).toBeTruthy())
  expect(screen.getByLabelText('Rank 1, First, 0 XP today')).toBeTruthy()
  expect(screen.getByLabelText('Rank 1, Second, 0 XP today')).toBeTruthy()
  expect(within(screen.getByTestId('leaderboard-my-rank')).getByText('—')).toBeTruthy()
  await fireEvent.press(screen.getByRole('button', { name: 'Back to Learn' }))
  expect(mockReplace).toHaveBeenCalledWith('/learn')
})

it('keeps the loaded ranking and own rank after a failed next page, then retries the same offset', async () => {
  jest.mocked(getLeaderboard).mockResolvedValueOnce({ ...today, next_offset: 25 }).mockRejectedValueOnce(new Error('Page unavailable')).mockResolvedValueOnce({ ...today, items: [{ profile_key: 'last', rank: 3, display_name: 'Last Learner', earned: 10 }], next_offset: null })
  const screen = await render(<LeaderboardScreen/>)
  await waitFor(() => expect(screen.getByRole('button', { name: 'Load more learners' })).toBeTruthy())
  await fireEvent.press(screen.getByRole('button', { name: 'Load more learners' }))
  await waitFor(() => expect(screen.getByText('Page unavailable')).toBeTruthy())
  expect(screen.getByText('Other Learner')).toBeTruthy()
  expect(screen.getByText('Your rank: #2')).toBeTruthy()
  await fireEvent.press(screen.getByRole('button', { name: 'Load more learners' }))
  await waitFor(() => expect(screen.getByText('Last Learner')).toBeTruthy())
  expect(jest.mocked(getLeaderboard).mock.calls.slice(1).every(call => call[2] === 25)).toBe(true)
})
