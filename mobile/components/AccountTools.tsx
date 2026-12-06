import { MotionPressable as Pressable } from '@/components/Motion'
import { StyleSheet, Text, View } from 'react-native'
import { useRouter } from 'expo-router'
import { Icon } from './Icon'
import { palette as p } from '@/theme/palette'
export function AccountTools({ followers, following }: { followers?: number | null; following?: number | null }) {
  const router = useRouter()
  return <View style={s.group}>{([
    { href: '/wallet', icon: 'bolt', title: 'Wallet & rewards', detail: 'Your XP, rewards, and transactions' },
    { href: '/connections', icon: 'user', title: 'Connections', detail: `${followers ?? '—'} followers · ${following ?? '—'} following` },
    { href: '/help', icon: 'chat', title: 'Help & support', detail: 'Find an answer or get in touch' },
  ] as const).map(item => <Pressable key={item.href} accessibilityRole="button" accessibilityLabel={item.title} onPress={() => router.push(item.href)} style={({ pressed }) => [s.row, pressed && { backgroundColor: p.primarySoft }]}><View style={s.icon}><Icon name={item.icon} color={p.primary} size={21}/></View><View style={s.copy}><Text style={s.title}>{item.title}</Text><Text style={s.detail}>{item.detail}</Text></View><Text style={s.arrow}>›</Text></Pressable>)}</View>
}
const s = StyleSheet.create({ group: { backgroundColor: p.surface, borderWidth: 1, borderColor: p.border, borderRadius: 20, overflow: 'hidden', marginTop: 3, marginBottom: 20 }, row: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16, minHeight: 76, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: p.border }, icon: { width: 40, height: 40, borderRadius: 13, backgroundColor: p.primarySoft, alignItems: 'center', justifyContent: 'center' }, copy: { flex: 1, minWidth: 0 }, title: { color: p.ink, fontSize: 15, fontWeight: '600' }, detail: { color: p.muted, fontSize: 11, lineHeight: 17, marginTop: 4 }, arrow: { color: p.muted, fontSize: 24 } })
