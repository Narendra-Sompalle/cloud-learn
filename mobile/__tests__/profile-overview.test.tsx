import { fireEvent, render } from '@testing-library/react-native'
import { ProfileOverview } from '@/components/ProfileOverview'
it('keeps unavailable metrics distinct from real zero progress and routes goal editing', async () => {
  const onGoal = jest.fn()
  const screen = await render(<ProfileOverview onGoal={onGoal} onCertificates={jest.fn()}/>)
  expect(screen.getAllByText('—')).toHaveLength(4)
  expect(screen.queryByText('0')).toBeNull()
  await fireEvent.press(screen.getByRole('button', { name: 'Edit weekly study goal' }))
  expect(onGoal).toHaveBeenCalledTimes(1)
})
it('uses saved account values and only shows actual activity and certificates', async () => {
  const onCertificates = jest.fn()
  const screen = await render(<ProfileOverview earned={115} mastered={2} streak={1} certificates={1} weeklyMinutes={420} activity={[{ id: 'event', topic_title: 'Cloud concepts', path_name: 'Azure Fundamentals' }]} onGoal={jest.fn()} onCertificates={onCertificates}/>)
  expect(screen.getByText('115')).toBeTruthy()
  expect(screen.getByText('Cloud concepts')).toBeTruthy()
  expect(screen.getByText(/420 minutes/)).toBeTruthy()
  await fireEvent.press(screen.getByText('See your earned certificates'))
  expect(onCertificates).toHaveBeenCalled()
})
