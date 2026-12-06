import { fireEvent, render, waitFor } from '@testing-library/react-native'
import { Text, View } from 'react-native'
import { LearnerProvider, useLearner } from '@/contexts/LearnerContext'
import { learnerApi } from '@/services/learner'
import { getLearnerDashboard } from '@/services/api'
let mockUser: { id: string; learner_id: string } | null = { id: 'one', learner_id: 'learner-one' }
jest.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: mockUser }) }))
jest.mock('@/services/learner', () => ({ learnerApi: { wallet: jest.fn(), profile: jest.fn(), notifications: jest.fn() } }))
jest.mock('@/services/api', () => ({ getLearnerDashboard: jest.fn() }))
function Probe() {
  const data = useLearner()
  return <View><Text>{data?.profile?.display_name || 'No profile'}</Text><Text>{data?.wallet ? String(data.wallet.available) : 'No wallet'}</Text><Text>{data?.errors.join('; ')}</Text><Text onPress={() => void data?.refresh()}>Refresh account</Text></View>
}
const wallet = { available: 155 } as Awaited<ReturnType<typeof learnerApi.wallet>>
beforeEach(() => {
  jest.clearAllMocks(); mockUser = { id: 'one', learner_id: 'learner-one' }
  jest.mocked(learnerApi.wallet).mockResolvedValue(wallet)
  jest.mocked(learnerApi.profile).mockResolvedValue({ display_name: 'Learner One' } as Awaited<ReturnType<typeof learnerApi.profile>>)
  jest.mocked(learnerApi.notifications).mockResolvedValue({ unread_count: 0, items: [], next_offset: null })
  jest.mocked(getLearnerDashboard).mockResolvedValue({ weekly_streak: { current_streak_days: 2 } })
})
it('keeps fulfilled sections usable when one account API fails', async () => {
  jest.mocked(learnerApi.notifications).mockRejectedValue(new Error('Inbox unavailable'))
  const screen = await render(<LearnerProvider><Probe/></LearnerProvider>)
  await waitFor(() => expect(screen.getByText('Learner One')).toBeTruthy())
  expect(screen.getByText('155')).toBeTruthy()
  expect(screen.getByText('Notifications: Inbox unavailable')).toBeTruthy()
  expect(getLearnerDashboard).toHaveBeenCalledWith('learner-one')
})
it('clears the previous account while the next account request is unresolved and ignores late data', async () => {
  const screen = await render(<LearnerProvider><Probe/></LearnerProvider>)
  await waitFor(() => expect(screen.getByText('Learner One')).toBeTruthy())
  let resolveLate!: (value: Awaited<ReturnType<typeof learnerApi.profile>>) => void
  jest.mocked(learnerApi.profile).mockImplementationOnce(() => new Promise(resolve => { resolveLate = resolve }))
  mockUser = { id: 'two', learner_id: 'learner-two' }
  await screen.rerender(<LearnerProvider><Probe/></LearnerProvider>)
  expect(screen.queryByText('Learner One')).toBeNull()
  expect(screen.getByText('No wallet')).toBeTruthy()
  mockUser = null
  await screen.rerender(<LearnerProvider><Probe/></LearnerProvider>)
  resolveLate({ display_name: 'Learner Two' } as Awaited<ReturnType<typeof learnerApi.profile>>)
  await waitFor(() => expect(screen.getByText('No profile')).toBeTruthy())
  expect(screen.queryByText('Learner Two')).toBeNull()
})
it('preserves the last backend wallet if refreshing it fails', async () => {
  const screen = await render(<LearnerProvider><Probe/></LearnerProvider>)
  await waitFor(() => expect(screen.getByText('155')).toBeTruthy())
  jest.mocked(learnerApi.wallet).mockRejectedValueOnce(new Error('Wallet unavailable'))
  await fireEvent.press(screen.getByText('Refresh account'))
  await waitFor(() => expect(screen.getByText('Wallet: Wallet unavailable')).toBeTruthy())
  expect(screen.getByText('155')).toBeTruthy()
})
