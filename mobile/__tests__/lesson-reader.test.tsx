import { fireEvent, render, waitFor } from '@testing-library/react-native'
import LessonScreen from '@/app/lesson/[pathId]/[topicId]'
import { lessonDocument } from '@/domain/lesson-document'
import { getLearnerCatalog, getProgress, getSavedTopics, getTopic, updateTopicProgress } from '@/services/api'
const mockPush = jest.fn()
jest.mock('@/hooks/useReducedMotion', () => ({ useReducedMotion: () => true }))
jest.mock('expo-router', () => ({ useFocusEffect: (effect: () => unknown) => require('react').useEffect(effect, [effect]), useRouter: () => ({ push: mockPush, back: jest.fn() }), useLocalSearchParams: () => ({ pathId: 'course', topicId: 'topic' }) }))
jest.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'account', learner_id: 'learner' } }) }))
jest.mock('@/services/api', () => ({ ...jest.requireActual('@/services/api'), getLearnerCatalog: jest.fn(), getProgress: jest.fn(), getSavedTopics: jest.fn(), getTopic: jest.fn(), updateTopicProgress: jest.fn() }))
beforeEach(() => {
  jest.clearAllMocks()
  jest.mocked(getLearnerCatalog).mockResolvedValue([{ id: 'course', name: 'Cloud Basics', topics: [{ id: 'topic', title: 'Cloud Concepts' }] }])
  jest.mocked(getTopic).mockResolvedValue({ id: 'topic', title: 'Cloud Concepts', summary: 'One clear concept', simple_example: 'One useful example' })
  jest.mocked(getSavedTopics).mockResolvedValue([])
  jest.mocked(getProgress).mockResolvedValue({ active_path_id: 'course', topic_status: { 'course:topic': 'mastered' } })
})
it('keeps all published sections and code in one article without repeating fallback content', () => {
  const document = lessonDocument({ id: 'topic', title: 'Lesson', summary: 'Fallback summary', content_html: '<html><head><style>body{width:1000px}</style></head><body><!-- note --><h1>Lesson</h1><h2>First idea</h2><p>' + 'Some context. '.repeat(90) + '</p><pre><code>const answer = 42;</code></pre><h2>Next idea</h2><p>A second concept</p><script>alert(1)</script></body></html>' })
  expect(document.html).toContain('<pre><code>const answer = 42;</code></pre>')
  expect(document.html).toContain('A second concept')
  expect(document.html).not.toMatch(/<script|<style|<!--/)
  expect(document.containsTitle).toBe(true)
  expect(document.sections).toEqual([])
})
it('does not downgrade a mastered topic and continues into the real topic quiz route', async () => {
  const screen = await render(<LessonScreen/>)
  await waitFor(() => expect(screen.getByText('One clear concept')).toBeTruthy())
  expect(getTopic).toHaveBeenCalledWith('topic')
  expect(updateTopicProgress).not.toHaveBeenCalled()
  expect(screen.getByText('One useful example')).toBeTruthy()
  expect(screen.queryByText(/Step 1 of/)).toBeNull()
  expect(screen.getByRole('button', { name: 'Open study bot' })).toBeTruthy()
  await fireEvent.scroll(screen.getByTestId('lesson-reading-scroll'), { nativeEvent: { contentOffset: { x: 0, y: 500 }, contentSize: { width: 320, height: 1000 }, layoutMeasurement: { width: 320, height: 500 } } })
  expect(screen.getByRole('progressbar').props.accessibilityValue.now).toBe(100)
  await fireEvent.press(screen.getByRole('button', { name: 'Take topic quiz' }))
  expect(mockPush).toHaveBeenCalledWith({ pathname: '/quiz/[pathId]/[topicId]', params: { pathId: 'course', topicId: 'topic' } })
})
it('syncs first-time reading to the authenticated learner without marking mastery locally', async () => {
  jest.mocked(getProgress).mockResolvedValue({ active_path_id: 'course', topic_status: {} })
  jest.mocked(updateTopicProgress).mockResolvedValue(undefined)
  const screen = await render(<LessonScreen/>)
  await waitFor(() => expect(screen.getByText('One clear concept')).toBeTruthy())
  expect(updateTopicProgress).toHaveBeenCalledWith('learner', 'course', 'topic', 'learning')
})
