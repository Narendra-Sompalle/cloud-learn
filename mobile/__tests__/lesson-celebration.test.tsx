import { render } from '@testing-library/react-native'
import { LessonCelebration } from '@/components/LessonCelebration'
import { useReducedMotion } from '@/hooks/useReducedMotion'
jest.mock('@/hooks/useReducedMotion', () => ({ useReducedMotion: jest.fn(() => true) }))
it('keeps earned progress visible without animated decoration when Reduce Motion is enabled', async () => {
  const screen = await render(<LessonCelebration passed score={3} total={3} passPercent={70} xp={100}/>)
  expect(screen.getByText('Topic mastered')).toBeTruthy()
  expect(screen.getByText('+100 XP earned')).toBeTruthy()
  expect(screen.queryByTestId('lesson-celebration-confetti')).toBeNull()
})
it('does not celebrate mastery or invent XP when a submitted quiz needs another try', async () => {
  jest.mocked(useReducedMotion).mockReturnValue(false)
  const screen = await render(<LessonCelebration passed={false} score={1} total={3} passPercent={70} xp={0}/>)
  expect(screen.getByText('Keep practicing')).toBeTruthy()
  expect(screen.queryByText('Topic mastered')).toBeNull()
  expect(screen.queryByText(/XP earned/)).toBeNull()
  expect(screen.queryByTestId('lesson-celebration-confetti')).toBeNull()
})
