import { apiRequest } from './api'
export type LevelReward = { id: string; level: number; zone: string; outcome: 'voucher' | 'xp'; xp_amount: number; merchant_name: string | null; voucher_code: string | null; voucher_instructions: string | null; assigned_at: string; expires_at: string | null; revealed_at: string | null; expired: boolean; can_reveal: boolean }
export type Wallet = { xp: { available: number; reserved: number; total: number; earned: number; claimable: number; bonus_available: number }; available: number; reserved: number; earned: number; level: { name: string; number?: number; next: { name: string; number?: number; starts_at: number } | null }; level_rewards: LevelReward[] }
export type AdventureCheckpoint = { topic_id: string; after_topics: number; eligible: boolean; claimed: boolean; xp: number }
export type WalletEntry = { id: string; kind: string; balance_delta: number; reserved_delta: number; earned_delta: number; created_at: string }
export type LearnerProfile = { profile_key: string; display_name: string; is_me: boolean; xp: number | null; level: string | null; can_view_profile: boolean; can_view_connections: boolean; followers_count: number | null; following_count: number | null; relationship: 'none' | 'pending' | 'accepted'; incoming_request: boolean; can_follow: boolean; follows_you: boolean }
export type Connection = { profile_key: string; display_name: string; relationship?: string; follows_you?: boolean }
export type ChallengeNotification = { id: string; challenge_id: string | null; profile_key?: string | null; active_duel?: boolean; kind: string; title: string; opponent_name: string; challenge_status: string; course_name: string; created_at: string; read_at: string | null }
export type NotificationInbox = { unread_count: number; items: ChallengeNotification[]; next_offset: number | null }
export type RewardNotification = { id: string; reward_id: string | null; kind: string; title: string; message: string; created_at: string; read_at: string | null; deadline: string | null }
const post = (value?: unknown) => ({ method: 'POST', ...(value === undefined ? {} : { body: JSON.stringify(value) }) })
export const learnerApi = {
  adventure: (path: string) => apiRequest<{ checkpoints: AdventureCheckpoint[] }>(`/api/v1/coins/adventure/${encodeURIComponent(path)}`),
  claimAdventure: (path: string, topic: string) => apiRequest<{ xp_awarded: number; already_claimed: boolean }>(`/api/v1/coins/adventure/${encodeURIComponent(path)}/${encodeURIComponent(topic)}/claim`, post({})),
  wallet: () => apiRequest<Wallet>('/api/v1/coins/wallet'),
  transactions: (offset = 0) => apiRequest<{ items: WalletEntry[]; next_offset: number | null }>(`/api/v1/coins/transactions?offset=${offset}`),
  revealReward: (id: string) => apiRequest<LevelReward>(`/api/v1/coins/rewards/${encodeURIComponent(id)}/reveal`, post()),
  rewardNotifications: () => apiRequest<{ items: RewardNotification[] }>('/api/v1/coins/reward-notifications?unread_only=true&limit=100'),
  readReward: (id: string) => apiRequest(`/api/v1/coins/reward-notifications/${encodeURIComponent(id)}/read`, post()),
  profile: (key = 'me') => apiRequest<LearnerProfile>(`/api/v1/learner-profiles/${encodeURIComponent(key)}`),
  updateName: (display_name: string) => apiRequest<LearnerProfile>('/api/v1/learner-profiles/me', { method: 'PATCH', body: JSON.stringify({ display_name }) }),
  requests: (offset = 0) => apiRequest<{ items: Connection[]; next_offset: number | null }>(`/api/v1/learner-profiles/requests?offset=${offset}`),
  connections: (kind: 'followers' | 'following', offset = 0) => apiRequest<{ items: Connection[]; total_count: number; next_offset: number | null }>(`/api/v1/learner-profiles/me/${kind}?offset=${offset}`),
  follow: (key: string, follow: boolean) => apiRequest<LearnerProfile>(`/api/v1/learner-profiles/${encodeURIComponent(key)}/follow`, { method: follow ? 'POST' : 'DELETE' }),
  respond: (key: string, accept: boolean) => apiRequest<LearnerProfile>(`/api/v1/learner-profiles/${encodeURIComponent(key)}/respond`, post({ accept })),
  notifications: (offset = 0) => apiRequest<NotificationInbox>(`/api/v1/quiz-challenges/notifications?limit=30&offset=${offset}`),
  readNotification: (id: string) => apiRequest(`/api/v1/quiz-challenges/notifications/${encodeURIComponent(id)}/read`, post()),
  readAll: () => apiRequest('/api/v1/quiz-challenges/notifications/read-all', post()),
}
