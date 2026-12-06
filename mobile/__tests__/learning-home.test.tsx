import { fireEvent, render } from '@testing-library/react-native'
import { LearningHome } from '@/components/LearningHome'
const paths = [{ id: 'cloud', name: 'Cloud Fundamentals', provider_name: 'Cloud Learning', topics: [{ id: 'one', title: 'First concept' }, { id: 'two', title: 'Cloud benefits', duration_minutes: 8 }, { id: 'three', title: 'Future lesson' }] }]
const props = { paths, onContinue: jest.fn(), onPath: jest.fn(), onBrowse: jest.fn() }
beforeEach(() => jest.clearAllMocks())
it('opens the active learning path while previewing the first unmastered lesson using backend progress and keeps streak activity in the header popup', async () => {
  const screen = await render(<LearningHome {...props} progress={{ active_path_id: 'cloud', topic_status: { 'cloud:one': 'mastered', 'cloud:two': 'learning' } }}/>)
  expect(screen.getByText('Cloud benefits')).toBeTruthy()
  expect(screen.queryByText('Future lesson')).toBeNull()
  expect(screen.queryByText('This week')).toBeNull()
  expect(screen.queryByText('What will you learn next?')).toBeNull()
  expect(screen.getByRole('progressbar').props.accessibilityValue).toEqual({ min: 0, max: 3, now: 1 })
  await fireEvent.press(screen.getByRole('button', { name: 'Continue learning' }))
  expect(props.onContinue).toHaveBeenCalledWith(paths[0])
  expect(screen.queryByText('Make it your own')).toBeNull()
  expect(screen.queryByRole('button', { name: 'Change course' })).toBeNull()
  expect(screen.queryByRole('button', { name: 'Manage study goal' })).toBeNull()
})
it('offers course discovery for a new learner without inventing progress', async () => {
  const screen = await render(<LearningHome {...props} progress={{ active_path_id: null, topic_status: {} }}/>)
  expect(screen.queryByText('Continue learning')).toBeNull()
  expect(screen.queryByText('This week')).toBeNull()
  expect(screen.queryByRole('button', { name: 'Browse all courses' })).toBeNull()
  await fireEvent.press(screen.getByRole('button', { name: 'Find my course →' }))
  expect(props.onBrowse).toHaveBeenCalled()
  expect(props.onContinue).not.toHaveBeenCalled()
})
it('does not offer a completed course as the next unfinished lesson', async () => {
  const screen = await render(<LearningHome {...props} progress={{ active_path_id: 'cloud', topic_status: { 'cloud:one': 'mastered', 'cloud:two': 'mastered', 'cloud:three': 'mastered' } }}/>)
  expect(screen.getByText('Ready for your next chapter?')).toBeTruthy()
  expect(screen.queryByText('UP NEXT · LESSON 1')).toBeNull()
})
