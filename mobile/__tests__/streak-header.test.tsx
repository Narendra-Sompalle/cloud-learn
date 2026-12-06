import { fireEvent, render, waitFor } from '@testing-library/react-native'
import { HeaderActions } from '@/components/HeaderActions'
import { weeklyStreak } from '@/domain/streak'

const mockPush = jest.fn(), mockRefresh = jest.fn(async () => {})
let mockUser: { id: string } | null = { id: 'account-a' }
const week = {
  current_streak_days: 2, active_days_count: 2, goal_days: 4,
  days: Array.from({ length: 7 }, (_, index) => ({ date: `2026-11-${22 + index}`, is_active: index === 3 || index === 4 })),
}
let mockData = { dashboard: { weekly_streak: week } as { weekly_streak: unknown } | null, loading: false, errors: [] as string[], inbox: { unread_count: 3 }, refresh: mockRefresh }
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush }), useFocusEffect: (effect: () => unknown) => require('react').useEffect(effect, [effect]) }))
jest.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: mockUser }) }))
jest.mock('@/contexts/LearnerContext', () => ({ useLearner: () => mockData }))
jest.mock('@/hooks/useReducedMotion', () => ({ useReducedMotion: () => true }))
beforeEach(() => {
  jest.clearAllMocks(); mockUser = { id: 'account-a' }
  mockData = { dashboard: { weekly_streak: week }, loading: false, errors: [], inbox: { unread_count: 3 }, refresh: mockRefresh }
})
it('opens backend streak and seven-day activity from the header beside notifications', async () => {
  const screen = await render(<HeaderActions/>)
  expect(screen.getByRole('button', { name: 'Open notifications' })).toBeTruthy()
  expect(screen.queryByText('This week')).toBeNull()
  await fireEvent.press(screen.getByRole('button', { name: 'Open study streak' }))
  expect(mockRefresh).toHaveBeenCalledTimes(1)
  expect(screen.getByText('2 days')).toBeTruthy()
  expect(screen.getByText('2 of 4 active days')).toBeTruthy()
  expect(screen.getAllByLabelText(/, studied/)).toHaveLength(2)
  expect(screen.getByTestId('streak-week-days').children).toHaveLength(7)
  await fireEvent.press(screen.getByRole('button', { name: 'Close streak' }))
  await waitFor(() => expect(screen.queryByText('This week')).toBeNull())
  await fireEvent.press(screen.getByRole('button', { name: 'Open notifications' }))
  expect(mockPush).toHaveBeenCalledWith('/notifications')
})
it('closes the popup before opening the existing study-goal settings', async () => {
  const screen = await render(<HeaderActions inverse/>)
  await fireEvent.press(screen.getByRole('button', { name: 'Open study streak' }))
  await fireEvent.press(screen.getByRole('button', { name: 'Manage study goal' }))
  expect(mockPush).toHaveBeenCalledWith('/profile?tab=study')
  await waitFor(() => expect(screen.queryByText('This week')).toBeNull())
})
it('dismisses using the backdrop or native back action', async () => {
  const screen = await render(<HeaderActions/>)
  await fireEvent.press(screen.getByRole('button', { name: 'Open study streak' }))
  await fireEvent.press(screen.getByTestId('streak-backdrop', { includeHiddenElements: true }))
  expect(screen.queryByText('This week')).toBeNull()
  await fireEvent.press(screen.getByRole('button', { name: 'Open study streak' }))
  await fireEvent(screen.getByTestId('study-streak-modal'), 'requestClose')
  expect(screen.queryByText('This week')).toBeNull()
})
it('shows an unavailable state and retries without inventing a zero streak', async () => {
  mockData.dashboard = null; mockData.errors = ['Study streak: Network unavailable']
  const screen = await render(<HeaderActions/>)
  expect(screen.getByText('—')).toBeTruthy()
  await fireEvent.press(screen.getByRole('button', { name: 'Open study streak' }))
  expect(screen.getByText('Study activity is unavailable')).toBeTruthy()
  expect(screen.queryByText('0 days')).toBeNull()
  expect(screen.queryByText('This week')).toBeNull()
  await fireEvent.press(screen.getByRole('button', { name: 'Refresh study streak' }))
  expect(mockRefresh).toHaveBeenCalledTimes(2)
  mockData.dashboard = { weekly_streak: week }; mockData.errors = []
  await screen.rerender(<HeaderActions/>)
  expect(screen.getByText('2 of 4 active days')).toBeTruthy()
})
it('retains last saved backend activity when refreshing fails', async () => {
  mockData.errors = ['Study streak: Offline']
  const screen = await render(<HeaderActions/>)
  await fireEvent.press(screen.getByRole('button', { name: 'Open study streak' }))
  expect(screen.getByText('2 of 4 active days')).toBeTruthy()
  expect(screen.getByText('Could not refresh. Showing your last saved activity.')).toBeTruthy()
})
it('shows genuine zero activity and does not invent checkmarks', async () => {
  mockData.dashboard = { weekly_streak: { ...week, current_streak_days: 0, active_days_count: 0, days: week.days.map(day => ({ ...day, is_active: false })) } }
  const screen = await render(<HeaderActions/>)
  await fireEvent.press(screen.getByRole('button', { name: 'Open study streak' }))
  expect(screen.getByText('0 days')).toBeTruthy()
  expect(screen.getByText('0 of 4 active days')).toBeTruthy()
  expect(screen.queryAllByLabelText(/, studied/)).toHaveLength(0)
})
it('clears the open popup on account changes and hides private actions for guests', async () => {
  const screen = await render(<HeaderActions/>)
  await fireEvent.press(screen.getByRole('button', { name: 'Open study streak' }))
  mockUser = { id: 'account-b' }; mockData.dashboard = null
  await screen.rerender(<HeaderActions/>)
  expect(screen.queryByText('2 of 4 active days')).toBeNull()
  expect(screen.getByText('—')).toBeTruthy()
  mockUser = null
  await screen.rerender(<HeaderActions/>)
  expect(screen.queryByRole('button', { name: 'Open study streak' })).toBeNull()
})
it('validates week snapshots instead of silently defaulting missing or malformed data', () => {
  expect(weeklyStreak(week)).toEqual(week)
  expect(weeklyStreak({ current_streak_days: 2 })).toBeNull()
  expect(weeklyStreak({ ...week, current_streak_days: -1 })).toBeNull()
  expect(weeklyStreak({ ...week, days: Array(7).fill(week.days[0]) })).toBeNull()
  expect(weeklyStreak({ ...week, days: [{ date: '2026-02-30', is_active: true }, ...week.days.slice(1)] })).toBeNull()
})
