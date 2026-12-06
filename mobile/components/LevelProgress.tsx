import { StyleSheet, Text, View } from 'react-native'
import type { Wallet } from '@/services/learner'
import { Icon } from './Icon'
import { ProgressFill, MotionPressable as Pressable } from './Motion'
import { palette as p } from '@/theme/palette'
export function LevelProgress({ wallet, onRewards }: { wallet?: Wallet | null; onRewards?: () => void }) {
  if (!wallet?.level) return null
  const earned = wallet.xp?.earned ?? wallet.earned
  const next = wallet.level.next
  const ready = wallet.level_rewards?.filter(item => item.outcome === 'voucher' && item.can_reveal && !item.expired).length ?? 0
  return <View style={s.card}>
    <View style={s.row}><View style={s.badge}><Icon name="trophy" size={20} color="#AA7723"/></View><View style={s.copy}><Text style={s.title}>{wallet.level.number ? `Level ${wallet.level.number} · ` : ''}{wallet.level.name}</Text><Text style={s.detail}>{next ? `${Math.max(0, next.starts_at - earned).toLocaleString()} XP to ${next.number ? `Level ${next.number}` : next.name}` : 'Your learning keeps growing'}</Text></View>{onRewards ? <Pressable accessibilityRole="button" accessibilityLabel="View level rewards" onPress={onRewards} style={s.reward}><Icon name="gift" size={18} color="#AB7734"/><Text style={s.rewardText}>{ready ? `${ready} ready` : 'Rewards'}</Text></Pressable> : null}</View>
    {next && Number.isFinite(earned) ? <View style={s.progressRow}><View accessible accessibilityRole="progressbar" accessibilityLabel="Total earned XP toward next level" accessibilityValue={{ min: 0, max: next.starts_at, now: Math.max(0, Math.min(earned, next.starts_at)) }} style={s.track}><ProgressFill fraction={earned / Math.max(1, next.starts_at)} color="#CBAC63"/></View><Text style={s.numbers}>{earned.toLocaleString()} / {next.starts_at.toLocaleString()} XP</Text></View> : null}
  </View>
}
const s = StyleSheet.create({ card: { backgroundColor: '#FFFBF3', borderWidth: 1, borderColor: '#F0E6D2', borderRadius: 18, padding: 14 }, row: { flexDirection: 'row', alignItems: 'center', gap: 10 }, badge: { width: 38, height: 40, borderRadius: 13, backgroundColor: '#F8ECCD', alignItems: 'center', justifyContent: 'center' }, copy: { flex: 1, minWidth: 0 }, title: { color: '#72552D', fontSize: 13, fontWeight: '700', lineHeight: 19 }, detail: { color: '#96856E', fontSize: 10, lineHeight: 16, marginTop: 2 }, reward: { minHeight: 44, paddingLeft: 6, alignItems: 'center', justifyContent: 'center', gap: 3 }, rewardText: { color: '#967138', fontSize: 9, fontWeight: '600' }, progressRow: { flexDirection: 'row', gap: 10, alignItems: 'center', marginTop: 12 }, track: { height: 4, borderRadius: 4, backgroundColor: '#EEE5D4', flex: 1, overflow: 'hidden' }, fill: { height: '100%', backgroundColor: '#CBAC63', borderRadius: 4 }, numbers: { fontSize: 9, color: p.muted } })
