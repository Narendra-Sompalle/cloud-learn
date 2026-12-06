import { fireEvent, render, waitFor } from '@testing-library/react-native'
import TopicQuiz from '@/app/quiz/[pathId]/[topicId]'
import { getLearnerCatalog, getTopicQuizzes, getQuiz, submitQuiz } from '@/services/api'
import { router } from 'expo-router'
const mockUser = { id: 'account', learner_id: 'learner' }
const mockRefresh = jest.fn()
jest.mock('expo-router', () => ({ useFocusEffect: (effect: () => unknown) => require('react').useEffect(effect, [effect]), router: { back: jest.fn(), replace: jest.fn(), dismissTo: jest.fn() }, useLocalSearchParams: () => ({ pathId: 'course', topicId: 'topic' }) }))
jest.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: mockUser }) }))
jest.mock('@/contexts/LearnerContext', () => ({ useLearner: () => ({ refresh: mockRefresh }) }))
jest.mock('@/services/api', () => ({ ...jest.requireActual('@/services/api'), getLearnerCatalog: jest.fn(), getTopicQuizzes: jest.fn(), getQuiz: jest.fn(), submitQuiz: jest.fn() }))
it('keeps answers and allows retry after a failed server submission', async () => {
  jest.mocked(getLearnerCatalog).mockResolvedValue([{ id: 'course', name: 'Course', topics: [{ id: 'topic', title: 'Topic' }] }])
  jest.mocked(getTopicQuizzes).mockResolvedValue([{ id: 'quiz', title: 'Topic quiz' }])
  jest.mocked(getQuiz).mockResolvedValue({ id: 'quiz', topic_id: 'topic', title: 'Topic quiz', pass_percent: 70, questions: [{ id: 'q', kind: 'single_choice', concept: 'Concept', prompt: 'Pick a choice', position: 0, options: [{ id: 'a', option_text: 'My answer', position: 0 }] }] })
  jest.mocked(submitQuiz).mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({ attempt_id: 'attempt', path_id: 'course', score: 1, total: 1, passed: true, pass_percent: 70, answers: [], xp_awarded: 10 })
  const screen = await render(<TopicQuiz/>)
  await waitFor(() => expect(screen.getByText('My answer')).toBeTruthy())
  await fireEvent.press(screen.getByRole('radio'))
  await fireEvent.press(screen.getByRole('button', { name: 'Submit quiz' }))
  await waitFor(() => expect(screen.getByText('Your answers could not be submitted. Check your connection and try again.')).toBeTruthy())
  await fireEvent.press(screen.getByRole('button', { name: 'Submit quiz' }))
  await waitFor(() => expect(screen.getByText('Topic mastered')).toBeTruthy())
  expect(submitQuiz).toHaveBeenCalledTimes(2)
  expect(submitQuiz).toHaveBeenLastCalledWith('quiz', 'learner', 'course', [{ question_id: 'q', option_id: 'a' }])
  expect(mockRefresh).toHaveBeenCalled()
  await fireEvent.press(screen.getByRole('button', { name: 'Continue learning →' }))
  expect(router.dismissTo).toHaveBeenCalledWith({ pathname: '/path/[id]', params: { id: 'course' } })
})
