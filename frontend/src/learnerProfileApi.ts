import { apiRequest } from './api'

export type LearnerProfile = {
  profile_key: string; display_name: string; is_me: boolean; xp: number | null; level: string | null
  can_view_profile: boolean; can_view_connections: boolean; follows_you: boolean
  followers_count: number | null; following_count: number | null; relationship: 'none' | 'pending' | 'accepted'
  incoming_request: boolean; can_follow: boolean
}
export type FollowRequests = { items: { profile_key: string; display_name: string }[]; next_offset: number | null }
export type ConnectionKind = 'followers' | 'following'
export type LearnerConnection = { profile_key: string; display_name: string; relationship: 'none' | 'pending' | 'accepted'; follows_you: boolean }
export type OwnConnections = { items: LearnerConnection[]; total_count: number; next_offset: number | null }
const base = '/api/v1/learner-profiles'
const path = (key: string) => `${base}/${encodeURIComponent(key)}`
export const learnerProfileApi = {
  get: (key = 'me', signal?: AbortSignal) => apiRequest<LearnerProfile>(path(key), { signal }),
  updateName: (display_name: string) => apiRequest<LearnerProfile>(`${base}/me`, { method: 'PATCH', body: JSON.stringify({ display_name }) }),
  requests: (offset = 0, signal?: AbortSignal) => apiRequest<FollowRequests>(`${base}/requests?offset=${offset}`, { signal }),
  connections: (kind: ConnectionKind, offset = 0, signal?: AbortSignal) => apiRequest<OwnConnections>(`${base}/me/${kind}?offset=${offset}`, { signal }),
  profileConnections: (key: string, kind: ConnectionKind, offset = 0, signal?: AbortSignal) => apiRequest<OwnConnections>(`${path(key)}/${kind}?offset=${offset}`, { signal }),
  follow: (key: string) => apiRequest<LearnerProfile>(`${path(key)}/follow`, { method: 'POST' }),
  unfollow: (key: string) => apiRequest<LearnerProfile>(`${path(key)}/follow`, { method: 'DELETE' }),
  respond: (key: string, accept: boolean) => apiRequest<LearnerProfile>(`${path(key)}/respond`, { method: 'POST', body: JSON.stringify({ accept }), headers: { 'Content-Type': 'application/json' } }),
}
export function followsChanged() {
  window.dispatchEvent(new Event('cloudpath:follows-changed'))
  window.dispatchEvent(new Event('cloudpath:challenge-updated'))
}

export function followNotificationsReceived(profileKeys: string[]) {
  if (profileKeys.length) window.dispatchEvent(new CustomEvent('cloudpath:follow-notification', { detail: { profileKeys } }))
}
