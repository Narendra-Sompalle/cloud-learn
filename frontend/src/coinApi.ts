import { apiRequest } from './api'

export type LevelVoucherReward = { id: string; level: number; zone: string; outcome: 'voucher' | 'xp'; xp_amount: number; merchant_name: string | null; voucher_code: string | null; voucher_instructions: string | null; assigned_at: string; expires_at: string | null; revealed_at: string | null; expired: boolean; can_reveal: boolean }
export type RewardNotification = { id: string; reward_id: string | null; kind: 'reward_granted' | 'voucher_expiring' | 'voucher_expiry_changed' | 'voucher_replaced'; title: string; message: string; created_at: string; read_at: string | null; deadline: string | null }
export type CoinWallet = { currency_version: 2; base_unit: 'xp'; xp: { available: number; reserved: number; total: number; earned: number; starter_bonus: number; login_bonus: number; claimable: number; claimable_total: number; bonus: number; bonus_available: number }; balance: number; reserved: number; available: number; earned: number; refund_debt: number; level: { name: string; number?: number; next: { name: string; number?: number; starts_at: number } | null }; xp_per_question: number; xp_challenge_stake: number; next_reward_at: number; level_rewards: LevelVoucherReward[] }
export type CoinEntry = { id: string; kind: string; balance_delta: number; reserved_delta: number; earned_delta: number; claimable_delta: number; created_at: string }
export type Leader = { avatar_url?: string | null; profile_key?: string | null; display_name: string; match_label: string | null; rank: number; score: number; earned: number; level: string; is_me: boolean; is_demo?: boolean; recipient_token: string | null }
export type LeaderboardPeriod = 'daily' | 'overall'
export type LeaderboardResult = { items: Leader[]; next_offset: number | null; my_rank: number | null; my_score: number; my_earned: number; metric: 'available_balance' | 'earned'; period: LeaderboardPeriod; scope: 'all_courses' | 'course'; course_id: string | null; date: string | null; timezone: string; window_start: string | null; window_end: string | null }
export type AdminReward = { learner_id: string; display_name: string; earned_threshold: number; status: string; gift_name: string | null; issued_at: string | null }
export type AdminVoucher = { id: string; merchant_name: string; code: string; expiry_days: number; status: 'available' | 'assigned' | 'retired'; assigned_learner_id: string | null; assigned_at: string | null; created_at: string }
export type AdminLevelReward = LevelVoucherReward & { display_name: string }
const base = '/api/v1/coins'
const post = (value: unknown) => ({ method: 'POST', body: JSON.stringify(value) })
export const coinApi = {
  adventureRewards: (pathId: string) => apiRequest<{ checkpoints: { topic_id: string; after_topics: number; eligible: boolean; claimed: boolean; xp: number }[] }>(`${base}/adventure/${encodeURIComponent(pathId)}`),
  claimAdventureReward: (pathId: string, topicId: string) => apiRequest<{ xp_awarded: number; already_claimed: boolean }>(`${base}/adventure/${encodeURIComponent(pathId)}/${encodeURIComponent(topicId)}/claim`, post({})),
  wallet: () => apiRequest<CoinWallet>(`${base}/wallet`),
  revealReward: (id: string) => apiRequest<LevelVoucherReward>(`${base}/rewards/${encodeURIComponent(id)}/reveal`, post({})),
  rewardNotifications: () => apiRequest<{ items: RewardNotification[]; unread_count: number }>(`${base}/reward-notifications?unread_only=true&limit=100`),
  readRewardNotification: (id: string) => apiRequest(`${base}/reward-notifications/${encodeURIComponent(id)}/read`, post({})),
  transactions: (offset = 0) => apiRequest<{ items: CoinEntry[]; next_offset: number | null }>(`${base}/transactions?offset=${offset}`),
  leaders: (courseId?: string, offset = 0, period: LeaderboardPeriod = 'overall', timezoneName = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC') => apiRequest<LeaderboardResult>(`${base}/leaderboard?${courseId ? `course_id=${encodeURIComponent(courseId)}&` : ''}offset=${offset}&period=${period}&timezone=${encodeURIComponent(timezoneName)}`),
  adminRewards: (status: string, offset = 0) => apiRequest<{ items: AdminReward[]; next_offset: number | null }>(`${base}/admin/rewards?status=${status}&offset=${offset}`),
  issueGift: (row: AdminReward, value: { gift_name: string; voucher_code: string; instructions: string }) => apiRequest(`${base}/admin/rewards/${encodeURIComponent(row.learner_id)}/${row.earned_threshold}`, post(value)),
  rewardSettings: () => apiRequest<{ default_expiry_days: number; minimum_expiry_days: number }>(`${base}/admin/reward-settings`),
  updateRewardSettings: (default_expiry_days: number) => apiRequest(`${base}/admin/reward-settings`, { method: 'PUT', body: JSON.stringify({ default_expiry_days }) }),
  adminVouchers: (status: string) => apiRequest<{ items: AdminVoucher[]; next_offset: number | null }>(`${base}/admin/vouchers?status=${status}&limit=200`),
  addVoucher: (value: { merchant_name: string; code: string; expiry_days?: number }) => apiRequest(`${base}/admin/vouchers`, post(value)),
  editVoucher: (id: string, value: Partial<Pick<AdminVoucher, 'merchant_name' | 'code' | 'expiry_days'>>) => apiRequest(`${base}/admin/vouchers/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(value) }),
  retireVoucher: (id: string) => apiRequest(`${base}/admin/vouchers/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  adminLevelRewards: () => apiRequest<{ items: AdminLevelReward[]; next_offset: number | null }>(`${base}/admin/level-rewards?limit=200`),
  changeRewardExpiry: (id: string, expiry_days: number) => apiRequest(`${base}/admin/level-rewards/${encodeURIComponent(id)}/expiry`, { method: 'PUT', body: JSON.stringify({ expiry_days }) }),
  replaceReward: (id: string) => apiRequest(`${base}/admin/level-rewards/${encodeURIComponent(id)}/revoke`, post({})),
}
export const coinsChanged = () => window.dispatchEvent(new Event('cloudpath:coins-changed'))
