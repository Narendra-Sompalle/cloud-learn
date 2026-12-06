import { fireEvent, render } from '@testing-library/react-native'
import { BottomNavigation } from '@/components/BottomNavigation'
import { MobileHeader } from '@/components/MobileHeader'
import PracticeHub from '@/app/practice'
const mockNavigate = jest.fn(), mockPush = jest.fn()
let mockPath = '/learn'
let mockUser: { id: string; learner_id: string; display_name: string } | null = null
jest.mock('expo-router', () => ({ usePathname: () => mockPath, useRouter: () => ({ navigate: mockNavigate, push: mockPush }), useFocusEffect: (effect: () => unknown) => require('react').useEffect(effect, [effect]) }))
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({ __esModule: true, default: () => ({ width: 390, height: 844, scale: 1, fontScale: 1 }) }))
jest.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: mockUser, ready: true }) }))
beforeEach(() => { jest.clearAllMocks(); mockPath = '/learn'; mockUser = null })
it('provides native bottom tabs and routes them to real sections', async () => {
  const screen = await render(<BottomNavigation/>)
  expect(screen.getByRole('tab', { name: 'Learn' }).props.accessibilityState.selected).toBe(true)
  await fireEvent.press(screen.getByRole('tab', { name: 'Community' }))
  expect(mockNavigate).toHaveBeenCalledWith('/discussions')
  await fireEvent.press(screen.getByRole('tab', { name: 'Profile' }))
  expect(mockNavigate).toHaveBeenCalledWith('/profile')
})
it('opens the two Practice activities from a single hub without duplicate section tabs', async () => {
  const screen = await render(<PracticeHub/>)
  await fireEvent.press(screen.getByRole('button', { name: 'Practice Tests' }))
  expect(mockPush).toHaveBeenLastCalledWith('/practice-tests')
  await fireEvent.press(screen.getByRole('button', { name: 'Challenges' }))
  expect(mockPush).toHaveBeenLastCalledWith('/challenges')
  expect(screen.queryByRole('tab', { name: 'Challenges' })).toBeNull()
})
it.each(['/practice', '/practice-tests', '/challenges'])('keeps Practice selected at %s', async route => {
  mockPath = route
  const screen = await render(<BottomNavigation/>)
  expect(screen.getByRole('tab', { name: 'Practice' }).props.accessibilityState.selected).toBe(true)
  await fireEvent.press(screen.getByRole('tab', { name: 'Learn' }))
  expect(mockNavigate).toHaveBeenCalledWith('/learn')
})
it('hides tab navigation in focused lessons and assessments', async () => {
  mockPath = '/lesson/course/topic'
  const screen = await render(<BottomNavigation/>)
  expect(screen.queryByRole('tab', { name: 'Learn' })).toBeNull()
})
it('keeps signed-in navigation in the bottom tabs and exposes streak and notifications in the header', async () => {
  mockUser = { id: 'account', learner_id: 'learner', display_name: 'Learner' }
  const screen = await render(<MobileHeader active="learn"/>)
  expect(screen.queryByRole('button', { name: 'Open all sections' })).toBeNull()
  expect(screen.queryByRole('button', { name: 'Open profile' })).toBeNull()
  expect(screen.queryByRole('button', { name: 'Open XP wallet' })).toBeNull()
  expect(screen.getByRole('button', { name: 'Open study streak' })).toBeTruthy()
  await fireEvent.press(screen.getByRole('button', { name: 'Open notifications' }))
  expect(mockPush).toHaveBeenCalledWith('/notifications')
})
