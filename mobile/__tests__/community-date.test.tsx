import { act, render } from '@testing-library/react-native'
import { AppState, type AppStateStatus } from 'react-native'
import { communityDate } from '@/domain/community'
import { RelativePostDate } from '@/components/community/RelativePostDate'

const local = (year: number, month: number, day: number, hour = 12) => new Date(year, month - 1, day, hour)
it.each([
  [local(2026, 11, 26), local(2026, 11, 26, 23), 'Today'],
  [local(2026, 11, 25, 23), local(2026, 11, 26, 0), 'Yesterday'],
  [local(2026, 11, 24, 23), local(2026, 11, 26, 0), '2 days ago'],
  [local(2026, 11, 13), local(2026, 11, 26), '13 days ago'],
  [local(2026, 10, 26), local(2026, 11, 26), '1 month ago'],
  [local(2026, 9, 26), local(2026, 11, 26), '2 months ago'],
  [local(2026, 1, 31), local(2026, 2, 27), '27 days ago'],
  [local(2026, 1, 31), local(2026, 2, 28), '1 month ago'],
  [local(2024, 1, 31), local(2024, 2, 29), '1 month ago'],
  [local(2025, 11, 26), local(2026, 11, 26), '1 year ago'],
  [local(2024, 11, 26), local(2026, 11, 26), '2 years ago'],
  [local(2025, 11, 27), local(2026, 11, 26), '11 months ago'],
  [local(2024, 2, 29), local(2025, 2, 28), '1 year ago'],
  [local(2026, 11, 27), local(2026, 11, 26), 'Today'],
])('formats %s relative to %s as %s', (created, now, label) => {
  expect(communityDate(created.toISOString(), now)).toBe(label)
})
it('handles invalid dates without displaying a broken date label', () => {
  expect(communityDate('invalid')).toBe('Date unavailable')
})
it('updates an open post at local midnight and after returning from the background', async () => {
  jest.useFakeTimers()
  const originalState = AppState.currentState
  AppState.currentState = 'active'
  let onState!: (state: AppStateStatus) => void
  const listener = jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, callback) => {
    onState = callback
    return { remove: jest.fn() }
  })
  try {
    jest.setSystemTime(new Date(2026, 10, 26, 23, 59, 59))
    const value = new Date(2026, 10, 26, 10).toISOString()
    const screen = await render(<RelativePostDate value={value}/>)
    expect(screen.getByText('Today')).toBeTruthy()
    await act(async () => { jest.advanceTimersByTime(2000) })
    expect(screen.getByText('Yesterday')).toBeTruthy()
    await act(async () => onState('background'))
    jest.setSystemTime(new Date(2026, 10, 28, 10))
    await act(async () => onState('active'))
    expect(screen.getByText('2 days ago')).toBeTruthy()
    expect(screen.getByLabelText(new Date(value).toLocaleString())).toBeTruthy()
    await screen.unmount()
  } finally {
    listener.mockRestore()
    AppState.currentState = originalState
    jest.useRealTimers()
  }
})
