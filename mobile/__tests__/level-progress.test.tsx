import { fireEvent, render } from '@testing-library/react-native'
import { LevelProgress } from '@/components/LevelProgress'
import type { Wallet } from '@/services/learner'
it('shows the server level, earned XP threshold and available rewards', async () => {
  const onRewards = jest.fn()
  const wallet = { earned: 3520, level: { name: 'Bronze', number: 8, next: { name: 'Bronze', number: 9, starts_at: 4000 } }, level_rewards: [{ outcome: 'voucher', can_reveal: true, expired: false }, { outcome: 'voucher', can_reveal: false, expired: true }] } as Wallet
  const screen = await render(<LevelProgress wallet={wallet} onRewards={onRewards}/>)
  expect(screen.getByText('Level 8 · Bronze')).toBeTruthy()
  expect(screen.getByText('480 XP to Level 9')).toBeTruthy()
  expect(screen.getByText('1 ready')).toBeTruthy()
  expect(screen.getByRole('progressbar').props.accessibilityValue).toEqual({ min: 0, max: 4000, now: 3520 })
  await fireEvent.press(screen.getByRole('button', { name: 'View level rewards' }))
  expect(onRewards).toHaveBeenCalled()
})
it('does not invent a level before the wallet is loaded', async () => {
  const screen = await render(<LevelProgress wallet={null} onRewards={jest.fn()}/>)
  expect(screen.queryByText(/Level/)).toBeNull()
})
