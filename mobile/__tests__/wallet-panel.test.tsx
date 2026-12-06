import { fireEvent, render, waitFor } from '@testing-library/react-native'
import { WalletPanel } from '@/components/WalletPanel'
import { LevelRewardCard } from '@/components/LevelRewardCard'
import { learnerApi, type Wallet } from '@/services/learner'
const mockRefresh = jest.fn().mockResolvedValue(undefined)
const mockWallet = { available: 155, reserved: 25, xp: { available: 155, bonus_available: 40, claimable: 115 }, level_rewards: [{ id: 'reward', level: 8, zone: 'Bronze', outcome: 'voucher', merchant_name: 'Merchant', can_reveal: true, expired: false, revealed_at: null, voucher_code: null }] } as Wallet
jest.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'account', learner_id: 'learner' } }) }))
jest.mock('@/contexts/LearnerContext', () => ({ useLearner: () => ({ wallet: mockWallet, refresh: mockRefresh, loading: false, errors: [] }) }))
jest.mock('expo-router', () => ({ useFocusEffect: (effect: () => unknown) => require('react').useEffect(effect, [effect]) }))
jest.mock('@/services/learner', () => ({ learnerApi: { revealReward: jest.fn(), transactions: jest.fn() } }))
beforeEach(() => jest.clearAllMocks())
it('reveals a voucher only after the backend returns its code', async () => {
  let resolve!: (value: typeof mockWallet.level_rewards[number]) => void
  jest.mocked(learnerApi.revealReward).mockImplementationOnce(() => new Promise(done => { resolve = done }))
  const screen = await render(<WalletPanel/>)
  expect(screen.queryByText('SERVER-CODE')).toBeNull()
  await fireEvent.press(screen.getByRole('button', { name: 'Reveal voucher' }))
  await fireEvent.press(screen.getByRole('button', { name: 'Reveal voucher' }))
  expect(learnerApi.revealReward).toHaveBeenCalledTimes(1)
  expect(screen.queryByText('SERVER-CODE')).toBeNull()
  resolve({ ...mockWallet.level_rewards[0], revealed_at: '2026-11-25T00:00:00Z', can_reveal: false, voucher_code: 'SERVER-CODE' })
  await waitFor(() => expect(screen.getByText('SERVER-CODE')).toBeTruthy())
  expect(learnerApi.revealReward).toHaveBeenCalledTimes(1)
  expect(mockRefresh).toHaveBeenCalled()
})
it('keeps a failed reveal retryable and does not expose a code from the initial wallet', async () => {
  jest.mocked(learnerApi.revealReward).mockRejectedValueOnce(new Error('Reward service unavailable'))
  const screen = await render(<LevelRewardCard reward={{ ...mockWallet.level_rewards[0], voucher_code: 'MUST-NOT-APPEAR' }}/>)
  expect(screen.queryByText('MUST-NOT-APPEAR')).toBeNull()
  await fireEvent.press(screen.getByRole('button', { name: 'Reveal voucher' }))
  await waitFor(() => expect(screen.getByText('Reward service unavailable')).toBeTruthy())
  expect(screen.getByRole('button', { name: 'Reveal voucher' })).not.toBeDisabled()
})
it('never allows an expired reward to be revealed', async () => {
  const screen = await render(<LevelRewardCard reward={{ ...mockWallet.level_rewards[0], expired: true, can_reveal: false }}/>)
  expect(screen.getByText('Expired')).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Reveal voucher' })).toBeNull()
  expect(learnerApi.revealReward).not.toHaveBeenCalled()
})
