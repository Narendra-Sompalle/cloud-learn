import { MotionPressable as Pressable } from '@/components/Motion'
import { useCallback, useState } from 'react'
import { Modal, ScrollView, StyleSheet, Text, View } from 'react-native'
import { useFocusEffect, useRouter } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useAuth } from '@/contexts/AuthContext'
import { useLearner } from '@/contexts/LearnerContext'
import { useReducedMotion } from '@/hooks/useReducedMotion'
import { palette as p } from '@/theme/palette'
import { CloudLearningMark, CloudLearningWordmark } from './CloudLearningMark'
import { HeaderActions } from './HeaderActions'
import { useAppWidth } from '@/hooks/useAppWidth'
import { Icon } from './Icon'

type Section = 'learn' | 'leaderboard' | 'discuss' | 'challenges' | 'practice'
const publicLinks = [
  { id: 'learn', label: 'Learn', href: '/learn' },
  { id: 'leaderboard', label: 'Leaderboard', href: '/leaderboard' },
  { id: 'discuss', label: 'Discuss', href: '/discussions' },
] as const
export function MobileHeader({ active, notifications = true }: { active?: Section; notifications?: boolean }) {
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const reduced = useReducedMotion(), width = useAppWidth()
  const { user } = useAuth()
  const learner = useLearner()
  const refresh = learner?.refresh
  const [menu, setMenu] = useState(false)
  useFocusEffect(useCallback(() => { if (user) void refresh?.(); return undefined }, [user?.id, refresh]))
  return <View style={s.header}>
    <View style={s.row}>
      <Pressable accessibilityRole="link" accessibilityLabel="Cloud Learning home" onPress={() => router.push(user ? '/learn' : '/')} style={s.brand}><CloudLearningMark size={32}/><CloudLearningWordmark compact size={width < 360 ? 15 : 18}/></Pressable>
      {user ? notifications ? <HeaderActions/> : null : <View style={s.publicActions}>
        <Pressable accessibilityRole="button" accessibilityLabel="Log in" onPress={() => router.push('/login')} style={s.login}><Text style={s.loginText}>Log in</Text></Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="Open all sections" onPress={() => setMenu(true)} style={s.icon}><Icon name="menu" size={21} color={p.text}/></Pressable>
      </View>}
    </View>
    {user && learner?.errors.length ? <Pressable accessibilityRole="button" onPress={() => void learner.refresh()} style={s.retry}><Text accessibilityRole="alert" style={s.retryText}>Account data could not refresh. Tap to retry.</Text></Pressable> : null}
    {!user ? <Modal visible={menu} transparent animationType={reduced ? 'none' : 'slide'} onRequestClose={() => setMenu(false)}><View style={s.overlay}><Pressable accessibilityRole="button" accessibilityLabel="Close navigation" onPress={() => setMenu(false)} style={StyleSheet.absoluteFill}/><View accessibilityViewIsModal style={[s.sheet, { paddingBottom: Math.max(20, insets.bottom + 12) }]}><Text style={s.sheetTitle}>Explore Cloud Learning</Text><ScrollView>{publicLinks.map(item => <Pressable key={item.id} accessibilityRole="link" accessibilityState={{ selected: active === item.id }} onPress={() => { setMenu(false); router.push(item.href) }} style={s.link}><Text style={[s.linkText, active === item.id && { color: p.primary }]}>{item.label}</Text></Pressable>)}<Pressable accessibilityRole="link" onPress={() => { setMenu(false); router.push('/login?mode=signup') }} style={s.link}><Text style={s.loginText}>Create a free account</Text></Pressable></ScrollView><Pressable accessibilityRole="button" onPress={() => setMenu(false)} style={s.close}><Text style={s.linkText}>Close</Text></Pressable></View></View></Modal> : null}
  </View>
}
const s = StyleSheet.create({ header: { flexShrink: 0 }, row: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 66, paddingVertical: 9 }, brand: { flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1, minWidth: 0 }, publicActions: { flexDirection: 'row', alignItems: 'center', gap: 5 }, icon: { width: 44, height: 44, borderRadius: 15, backgroundColor: p.primarySoft, justifyContent: 'center', alignItems: 'center' }, badge: { position: 'absolute', right: 2, top: 1, minWidth: 16, height: 16, paddingHorizontal: 3, alignItems: 'center', justifyContent: 'center', backgroundColor: p.primary, borderRadius: 8, borderWidth: 2, borderColor: p.surface }, badgeText: { color: p.surface, fontSize: 8, fontWeight: '700' }, login: { minHeight: 44, paddingHorizontal: 8, justifyContent: 'center' }, loginText: { color: p.primary, fontWeight: '700', fontSize: 13 }, retry: { paddingBottom: 8 }, retryText: { color: p.warning, fontSize: 11, lineHeight: 17 }, overlay: { flex: 1, justifyContent: 'flex-end', backgroundColor: '#151A2D66' }, sheet: { width: '100%', maxWidth: 520, maxHeight: '85%', alignSelf: 'center', padding: 24, backgroundColor: p.surface, borderTopLeftRadius: 28, borderTopRightRadius: 28 }, sheetTitle: { fontSize: 23, fontWeight: '700', color: p.ink, marginBottom: 16 }, link: { minHeight: 52, paddingVertical: 17, borderBottomWidth: 1, borderColor: p.border }, linkText: { color: p.text, fontSize: 15, fontWeight: '600' }, close: { minHeight: 44, padding: 13, alignItems: 'center', marginTop: 8 } })
