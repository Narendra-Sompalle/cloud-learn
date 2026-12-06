import { act, fireEvent, render } from '@testing-library/react-native'
import { Animated } from 'react-native'
import { LearningRoad } from '@/components/LearningRoad'
import { useReducedMotion } from '@/hooks/useReducedMotion'
jest.mock('@/hooks/useReducedMotion', () => ({ useReducedMotion: jest.fn(() => true) }))
beforeEach(() => { jest.mocked(useReducedMotion).mockReturnValue(true) })
afterEach(() => { jest.restoreAllMocks(); jest.useRealTimers() })
const topics = [{ id: 'one', title: 'Cloud concepts' }, { id: 'two', title: 'A longer lesson about cloud architecture and data protection' }, { id: 'three', title: 'Deployment models' }]
it('keeps mastered topics reviewable and future lessons locked', async () => {
  const open = jest.fn()
  const screen = await render(<LearningRoad pathId="course" topics={topics} topicStatus={{ 'course:one': 'mastered' }} unlockedIds={new Set(['one', 'two'])} onTopic={open}/>)
  await fireEvent.press(screen.getByRole('button', { name: 'Cloud concepts. Completed' }))
  expect(open).toHaveBeenCalledWith('one')
  await fireEvent.press(screen.getByRole('button', { name: 'Deployment models. Locked' }))
  expect(open).toHaveBeenCalledTimes(1)
  expect(screen.getByRole('button', { name: 'Deployment models. Locked' })).toBeDisabled()
  await fireEvent.press(screen.getByRole('button', { name: /A longer lesson/ }))
  expect(open).toHaveBeenLastCalledWith('two')
  expect(screen.getByText('1 of 3 lessons mastered')).toBeTruthy()
  expect(screen.getByText('Review')).toBeTruthy()
  expect(screen.getByText(`Complete ${topics[1].title} to unlock`)).toBeTruthy()
  expect(screen.queryByText('Not unlocked yet')).toBeNull()
})
it('shows one clear prerequisite and a Continue action for a started lesson', async () => {
  const screen = await render(<LearningRoad pathId="course" topics={topics} topicStatus={{ 'course:one': 'learning' }} unlockedIds={new Set(['one'])} onTopic={jest.fn()}/>)
  expect(screen.getByText('Continue')).toBeTruthy()
  expect(screen.getAllByText('Complete Cloud concepts to unlock')).toHaveLength(2)
  expect(screen.queryByText('15 min · Lesson + quiz')).toBeNull()
  expect(screen.queryByText('New lesson unlocked!')).toBeNull()
})
it('celebrates a confirmed unlock once and preserves immediate navigation under Reduce Motion', async () => {
  jest.useFakeTimers()
  const open = jest.fn(), props = { pathId: 'course', topics, topicStatus: {}, unlockedIds: new Set(['one']), onTopic: open }
  const screen = await render(<LearningRoad {...props}/>)
  expect(screen.queryByText('New lesson unlocked!')).toBeNull()
  await screen.rerender(<LearningRoad {...props} topicStatus={{ 'course:one': 'mastered' }} unlockedIds={new Set(['one', 'two'])}/>)
  expect(screen.getByTestId('lesson-unlocked-1')).toBeTruthy()
  expect(screen.queryByTestId('lesson-unlock-ring')).toBeNull()
  await fireEvent.press(screen.getByRole('button', { name: /A longer lesson.*Up next/ }))
  expect(open).toHaveBeenCalledWith('two')
  await act(async () => jest.advanceTimersByTime(4100))
  expect(screen.queryByText('New lesson unlocked!')).toBeNull()
  await screen.rerender(<LearningRoad {...props} topicStatus={{ 'course:one': 'mastered' }} unlockedIds={new Set(['one', 'two'])}/>)
  expect(screen.queryByText('New lesson unlocked!')).toBeNull()
})
it('animates only the current stop and cleans up its unlock halo on unmount', async () => {
  jest.mocked(useReducedMotion).mockReturnValue(false)
  const animations: { start: jest.Mock; stop: jest.Mock; reset: jest.Mock }[] = []
  const create = () => { const value = { start: jest.fn(), stop: jest.fn(), reset: jest.fn() }; animations.push(value); return value }
  const timing = jest.spyOn(Animated, 'timing').mockImplementation(() => create())
  const loop = jest.spyOn(Animated, 'loop').mockImplementation(() => create())
  const props = { pathId: 'course', topics, topicStatus: {}, unlockedIds: new Set(['one']), onTopic: jest.fn() }
  const screen = await render(<LearningRoad {...props}/>)
  expect(loop).toHaveBeenCalledTimes(1)
  await screen.rerender(<LearningRoad {...props} unlockedIds={new Set(['one', 'two'])}/>)
  expect(screen.getByTestId('lesson-unlock-ring', { includeHiddenElements: true })).toBeTruthy()
  expect(loop).toHaveBeenCalledTimes(1)
  expect(timing).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ duration: 900, isInteraction: false }))
  const haloIndex = timing.mock.calls.findIndex(([, options]) => options.duration === 900)
  const halo = timing.mock.results[haloIndex].value
  await screen.unmount()
  expect(halo.stop).toHaveBeenCalled()
})
