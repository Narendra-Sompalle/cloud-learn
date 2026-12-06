import { CHALLENGE_QUESTION_MS, clearChallengeTurn, elapsedChallengeTurn, restoreChallengeTurn, saveChallengeTurn } from '@/domain/challenge-turn'
import { sharedChallengeCourses } from '@/domain/challenge-course'
it('allows exactly ten seconds and catches up missed questions after backgrounding', () => {
  expect(CHALLENGE_QUESTION_MS).toBe(10000)
  const clock = { index: 0, deadline: 10000 }
  expect(elapsedChallengeTurn(clock, 9999, 5)).toBe(clock)
  expect(elapsedChallengeTurn(clock, 10000, 5)).toEqual({ index: 1, deadline: 20000 })
  expect(elapsedChallengeTurn(clock, 35000, 5)).toEqual({ index: 3, deadline: 40000 })
  expect(elapsedChallengeTurn(clock, 60000, 5).index).toBe(5)
})
it('preserves the deadline and selections when reopening in the same app session', () => {
  const draft = restoreChallengeTurn('owner', 'id', 'q1:q2', 0)
  saveChallengeTurn('owner', 'id', { ...draft, answers: { q1: 'answer' } })
  const restored = restoreChallengeTurn('owner', 'id', 'q1:q2', 9000)
  expect(restored.clock.deadline).toBe(10000)
  expect(restored.answers.q1).toBe('answer')
  clearChallengeTurn('owner', 'id')
})
it('does not restore another learner’s cached selections', () => {
  saveChallengeTurn('owner-a', 'id', { signature: 'q', clock: { index: 0, deadline: 10000 }, answers: { q: 'private' } })
  expect(restoreChallengeTurn('owner-b', 'id', 'q', 5000).answers).toEqual({})
})
it('only offers unique server-linked courses both learners can challenge in', () => {
  const shared = { id: 'a', name: 'Course', selection_token: 'course-token', status: 'in_progress', opponent_status: 'completed' }
  const person = { selection_token: 'wrong-top-level-token', display_name: 'Learner', match_label: null, shared_courses: [shared, shared, { ...shared, id: 'b', opponent_status: 'not_started' }, { ...shared, id: 'c', selection_token: '' }] }
  expect(sharedChallengeCourses(person)).toEqual([shared])
})
