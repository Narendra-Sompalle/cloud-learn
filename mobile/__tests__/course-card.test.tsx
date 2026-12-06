import { fireEvent, render } from '@testing-library/react-native'
import { PathCard } from '@/components/PathCard'
const path = { id: 'course', name: 'Cloud Foundations', provider_name: 'Cloud', topics: [{ id: 'one', title: 'First lesson' }, { id: 'two', title: 'Next lesson' }] }
it('keeps an enrolled course visible before its first lesson is started', async () => {
  const open = jest.fn()
  const screen = await render(<PathCard path={path} progress={{ active_path_id: null, topic_status: {}, paths: [{ path_id: 'course', status: 'in_progress', completed_at: null }] }} onPress={open}/>)
  expect(screen.getByText('In progress · 0%')).toBeTruthy()
  await fireEvent.press(screen.getByText('Cloud Foundations'))
  expect(open).toHaveBeenCalled()
})
it('shows completion from backend mastery without requiring optional lessons', async () => {
  const screen = await render(<PathCard path={{ ...path, topics: [{ id: 'one', title: 'Required' }, { id: 'two', title: 'Optional', is_required: false }] }} progress={{ active_path_id: 'course', topic_status: { 'course:one': 'mastered' } }} onPress={jest.fn()}/>)
  expect(screen.getByText('✓ Completed')).toBeTruthy()
})
it('does not invent progress when a personal progress response is unavailable', async () => {
  const screen = await render(<PathCard path={path} onPress={jest.fn()}/>)
  expect(screen.queryByText(/In progress/)).toBeNull()
  expect(screen.queryByText(/Completed/)).toBeNull()
})
