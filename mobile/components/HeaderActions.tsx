import { useCallback, useEffect, useState } from 'react'
import { ActivityIndicator, Modal, ScrollView, StyleSheet, Text, View } from 'react-native'
import { useFocusEffect, useRouter } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useAuth } from '@/contexts/AuthContext'
import { useLearner } from '@/contexts/LearnerContext'
import { useReducedMotion } from '@/hooks/useReducedMotion'
import { localDateKey, weeklyStreak } from '@/domain/streak'
import { Icon } from './Icon'
import { MotionPressable as Pressable, Reveal, SelectionPop } from './Motion'
import { palette as p } from '@/theme/palette'

/** Shared by headers with a notification bell; focused assessments keep their tools. */
export function HeaderActions({ inverse = false }: { inverse?: boolean }) {
  const { user } = useAuth(), learner = useLearner(), router = useRouter()
  if (!user) return null
  return <View testID="learner-header-actions" style={s.actions}>
    <StreakControl key={user.id} inverse={inverse}/>
    <Pressable accessibilityRole="button" accessibilityLabel="Open notifications" onPress={() => router.push('/notifications')} style={[s.icon, inverse && s.inverseIcon]}><Icon name="bell" size={22} color={inverse ? '#FFFFFF' : p.primary}/>{learner?.inbox?.unread_count ? <View style={s.badge}><Text style={s.badgeText}>{learner.inbox.unread_count > 9 ? '9+' : learner.inbox.unread_count}</Text></View> : null}</Pressable>
  </View>
}

function StreakControl({ inverse }: { inverse: boolean }) {
  const learner = useLearner(), router = useRouter(), insets = useSafeAreaInsets(), reduced = useReducedMotion()
  const [open, setOpen] = useState(false), [today, setToday] = useState(localDateKey)
  const week = weeklyStreak(learner?.dashboard?.weekly_streak), count = week?.current_streak_days
  const error = learner?.errors.find(item => item.startsWith('Study streak:'))
  const refresh = learner?.refresh
  useFocusEffect(useCallback(() => () => setOpen(false), []))
  useEffect(() => {
    if (!open) return
    let timer: ReturnType<typeof setTimeout>
    const schedule = () => {
      const midnight = new Date(); midnight.setHours(24, 0, 0, 0)
      timer = setTimeout(() => { setToday(localDateKey()); void refresh?.(); schedule() }, midnight.getTime() - Date.now() + 50)
    }
    schedule()
    return () => clearTimeout(timer)
  }, [open, refresh])
  const show = () => { setToday(localDateKey()); setOpen(true); void refresh?.() }
  const goal = () => { setOpen(false); router.push('/profile?tab=study') }
  const staleWeek = Boolean(week && !week.days.some(day => day.date === today))
  return <>
    <Pressable testID="study-streak-button" accessibilityRole="button" accessibilityLabel="Open study streak" accessibilityHint={count == null ? 'View your weekly learning activity' : `${count} ${count === 1 ? 'day' : 'days'} in your current streak. View weekly activity`} accessibilityState={{ expanded: open }} aria-expanded={open} onPress={show} style={[s.streakButton, inverse && s.inverseIcon]}>
      <SelectionPop active={open}><Icon name="flame" size={18} color={inverse ? '#FFE0C2' : '#D36B35'}/></SelectionPop><Text numberOfLines={1} style={[s.streakCount, inverse && { color: '#FFFFFF' }]}>{count == null ? '—' : count.toLocaleString()}</Text>
    </Pressable>
    <Modal testID="study-streak-modal" visible={open} transparent animationType={reduced ? 'none' : 'fade'} onRequestClose={() => setOpen(false)}>
      <View style={s.overlay}>
        <Pressable testID="streak-backdrop" feedback="none" accessible={false} focusable={false} onPress={() => setOpen(false)} style={StyleSheet.absoluteFill}/>
        <Reveal testID="study-streak-popup" when={open} variant="scale" accessibilityViewIsModal style={[s.sheet, { paddingBottom: Math.max(20, insets.bottom + 12) }]}>
          <View style={s.heading}><Text accessibilityRole="header" style={s.title}>Your study streak</Text><Pressable accessibilityRole="button" accessibilityLabel="Close streak" onPress={() => setOpen(false)} style={s.close}><Text style={s.closeText}>×</Text></Pressable></View>
          <ScrollView contentContainerStyle={s.content} showsVerticalScrollIndicator={false}>
            {week ? <>
              <View style={s.hero}><SelectionPop active={open} style={s.fire}><Icon name="flame" size={32} color="#D36B35"/></SelectionPop><View style={s.grow}><Text testID="streak-popup-count" style={s.heroCount}>{count?.toLocaleString()} <Text style={s.heroUnit}>{count === 1 ? 'day' : 'days'}</Text></Text><Text style={s.copy}>Current learning streak</Text></View></View>
              <Text style={s.encouragement}>{week.days.some(day => day.date === today && day.is_active) ? 'You made time to learn today. Keep it going!' : 'A little learning today can build your momentum.'}</Text>
              <View style={s.weekHeading}><View style={s.grow}><Text accessibilityRole="header" style={s.weekTitle}>This week</Text><Text testID="streak-week-count" style={s.copy}>{week.active_days_count} of {week.goal_days} active days</Text></View><Pressable accessibilityRole="button" accessibilityLabel="Manage study goal" onPress={goal} style={s.goal}><Text style={s.link}>Study goal</Text><Text style={s.link}>›</Text></Pressable></View>
              <View testID="streak-week-days" style={s.days}>{week.days.map(day => {
                const date = new Date(`${day.date}T12:00:00`), isToday = day.date === today
                return <View key={day.date} accessible accessibilityLabel={`${date.toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' })}, ${day.is_active ? 'studied' : day.date > today ? 'upcoming' : 'no recorded activity'}${isToday ? ', today' : ''}`} style={s.day}>
                  <Text style={[s.dayLabel, isToday && { color: p.primaryDark }]}>{date.toLocaleDateString(undefined, { weekday: 'narrow' })}</Text><View style={[s.dayCircle, isToday && s.today, day.is_active && s.activeDay]}><Text style={[s.dayMark, day.is_active && { color: '#FFFFFF' }]}>{day.is_active ? '✓' : '·'}</Text></View>
                </View>
              })}</View>
              {staleWeek ? <Text style={s.notice}>Showing the last available week. Refresh to see this week.</Text> : null}
            </> : learner?.loading ? <View style={s.state}><ActivityIndicator accessibilityLabel="Loading study streak" color={p.primary}/><Text style={s.copy}>Loading your activity…</Text></View> : <View style={s.state}><Icon name="flame" size={32} color="#D36B35"/><Text style={s.weekTitle}>Study activity is unavailable</Text><Text style={s.copy}>Refresh to get your streak from your account.</Text></View>}
            {error ? <Text accessibilityRole="alert" style={s.notice}>{week ? 'Could not refresh. Showing your last saved activity.' : 'Could not load your study activity. Please try again.'}</Text> : null}
            {learner?.loading && week ? <View style={s.refreshing}><ActivityIndicator size="small" color={p.primary}/><Text style={s.copy}>Refreshing activity…</Text></View> : null}
            <Text style={s.footnote}>Your activity stays synced with your Cloud Learning account.</Text>
          </ScrollView>
          <Pressable accessibilityRole="button" accessibilityLabel="Refresh study streak" disabled={Boolean(learner?.loading)} onPress={() => void refresh?.()} style={[s.refresh, learner?.loading && { opacity: .5 }]}><Icon name="refresh" size={16} color={p.primaryDark}/><Text style={s.link}>Refresh activity</Text></Pressable>
        </Reveal>
      </View>
    </Modal>
  </>
}

const s = StyleSheet.create({
  actions: { flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 0 }, icon: { width: 44, height: 44, borderRadius: 15, backgroundColor: p.primarySoft, justifyContent: 'center', alignItems: 'center' }, inverseIcon: { backgroundColor: '#FFFFFF26' }, streakButton: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, minWidth: 50, maxWidth: 90, minHeight: 44, paddingHorizontal: 8, borderRadius: 15, backgroundColor: '#FFF0E5' }, streakCount: { color: '#A75A2F', fontSize: 13, fontWeight: '700', flexShrink: 1 }, badge: { position: 'absolute', right: 2, top: 1, minWidth: 16, height: 16, paddingHorizontal: 3, alignItems: 'center', justifyContent: 'center', backgroundColor: p.primary, borderRadius: 8, borderWidth: 2, borderColor: '#FFFFFF' }, badgeText: { color: '#FFFFFF', fontSize: 8, fontWeight: '700' },
  overlay: { flex: 1, justifyContent: 'center', paddingHorizontal: 14, backgroundColor: '#182B4677' }, sheet: { width: '100%', maxWidth: 480, maxHeight: '88%', alignSelf: 'center', borderRadius: 25, paddingTop: 12, backgroundColor: p.surface, borderWidth: 1, borderColor: p.border, overflow: 'hidden' }, heading: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingLeft: 20, paddingRight: 12, paddingBottom: 8 }, title: { flex: 1, minWidth: 0, color: p.ink, fontSize: 21, fontWeight: '700' }, close: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 15, backgroundColor: '#F0F4F9' }, closeText: { color: p.text, fontSize: 26 }, content: { paddingHorizontal: 20, paddingBottom: 12 }, grow: { flex: 1, minWidth: 0 }, hero: { flexDirection: 'row', alignItems: 'center', gap: 15, marginTop: 10 }, fire: { width: 62, height: 62, borderRadius: 22, backgroundColor: '#FFF0E5', alignItems: 'center', justifyContent: 'center' }, heroCount: { color: p.ink, fontSize: 34, fontWeight: '700', lineHeight: 42 }, heroUnit: { fontSize: 18, color: p.text, fontWeight: '600' }, copy: { color: p.muted, fontSize: 12, lineHeight: 19, marginTop: 3 }, encouragement: { color: p.text, fontSize: 13, lineHeight: 21, marginTop: 16, marginBottom: 20 }, weekHeading: { flexDirection: 'row', alignItems: 'center', gap: 10 }, weekTitle: { color: p.ink, fontSize: 17, fontWeight: '700' }, goal: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 10 }, link: { color: p.primaryDark, fontSize: 12, fontWeight: '600' }, days: { flexDirection: 'row', marginTop: 18, marginBottom: 10 }, day: { flex: 1, minWidth: 0, alignItems: 'center', gap: 8 }, dayLabel: { color: p.muted, fontSize: 11 }, dayCircle: { width: 30, height: 32, borderRadius: 12, borderWidth: 1.5, borderColor: 'transparent', backgroundColor: '#F0F4F9', alignItems: 'center', justifyContent: 'center' }, today: { borderColor: p.primary }, activeDay: { backgroundColor: p.primary }, dayMark: { color: '#A5B3C6', fontSize: 20, fontWeight: '600' }, notice: { color: p.warning, fontSize: 12, lineHeight: 19, backgroundColor: '#FFF8E9', borderRadius: 12, padding: 11, marginTop: 12 }, state: { alignItems: 'center', gap: 12, paddingVertical: 30 }, refreshing: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 8 }, footnote: { color: p.muted, fontSize: 11, lineHeight: 18, marginTop: 17 }, refresh: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderTopWidth: 1, borderColor: p.border, marginTop: 4 },
})
