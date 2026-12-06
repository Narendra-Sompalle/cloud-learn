import { MotionPressable as Pressable } from '@/components/Motion'
import { accountScoped } from '@/components/accountScoped'
import { useCallback, useRef, useState } from 'react'
import { RefreshControl, ScrollView, Text, View } from 'react-native'
import { useFocusEffect, useRouter } from 'expo-router'
import { SafeAreaView } from 'react-native-safe-area-context'
import { MobileHeader } from '@/components/MobileHeader'
import { AccountRequired } from '@/components/AccountRequired'
import { LoadState, sectionStyles as s } from '@/components/SectionUI'
import { useAuth } from '@/contexts/AuthContext'
import { useLearner } from '@/contexts/LearnerContext'
import { learnerApi, type ChallengeNotification, type NotificationInbox, type RewardNotification } from '@/services/learner'
function NotificationsScreen() {
  const { user } = useAuth()
  const account = useLearner()
  const router = useRouter()
  const [inbox, setInbox] = useState<NotificationInbox | null>(null)
  const [rewards, setRewards] = useState<RewardNotification[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const generation = useRef(0)
  const load = useCallback(async (offset = 0) => {
    if (!user) return
    const id = ++generation.current
    setLoading(true); setError('')
    const results = await Promise.allSettled([learnerApi.notifications(offset), learnerApi.rewardNotifications()])
    if (id !== generation.current) return
    if (results[0].status === 'fulfilled') { const value = results[0].value; setInbox(old => offset && old ? { ...value, items: [...old.items, ...value.items] } : value) }
    if (results[1].status === 'fulfilled') setRewards(results[1].value.items)
    setError(results.flatMap(result => result.status === 'rejected' ? [result.reason instanceof Error ? result.reason.message : 'Some notifications could not load.'] : []).join(' ')); setLoading(false)
  }, [user?.id])
  useFocusEffect(useCallback(() => { setInbox(null); setRewards([]); void load(); return () => { generation.current++ } }, [load]))
  const act = async (task: () => Promise<unknown>) => {
    if (busy) return
    setBusy(true); setError('')
    try { await task(); await Promise.all([load(), account?.refresh()]) }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not update notifications.') }
    finally { setBusy(false) }
  }
  const open = (item: ChallengeNotification) => void act(async () => {
    if (!item.read_at) await learnerApi.readNotification(item.id)
    if (item.profile_key) router.push('/connections')
    else if (item.challenge_id) router.push({ pathname: '/challenge/[id]', params: { id: item.challenge_id, mode: item.active_duel ? 'live' : 'quiz' } })
  })
  return <SafeAreaView style={s.safe} edges={['top', 'bottom']}><ScrollView contentContainerStyle={s.content} refreshControl={<RefreshControl refreshing={loading} onRefresh={() => void load()}/>}><MobileHeader notifications={false}/><Text style={s.title}>Notifications</Text><Text style={s.subtitle}>Challenge invitations, follow requests and learning rewards.</Text><AccountRequired>
    <LoadState loading={loading && !inbox} error={error} onRetry={() => void load()}/>
    {inbox?.unread_count ? <Pressable accessibilityRole="button" disabled={busy} onPress={() => void act(learnerApi.readAll)} style={s.button}><Text style={s.buttonText}>Mark all challenge and connection updates read</Text></Pressable> : null}
    {rewards.map(item => <View key={item.id} style={s.card}><Text style={s.cardTitle}>{item.title}</Text><Text style={s.copy}>{item.message}</Text><Pressable accessibilityRole="button" disabled={busy} onPress={() => void act(async () => { await learnerApi.readReward(item.id); router.push('/wallet') })} style={s.button}><Text style={s.buttonText}>View reward</Text></Pressable></View>)}
    {inbox?.items.map(item => <Pressable accessibilityRole="button" disabled={busy} key={item.id} onPress={() => open(item)} style={[s.card, !item.read_at && { borderColor: '#2E95DF', backgroundColor: '#E8F5FE' }]}><Text style={s.cardTitle}>{item.title}</Text><Text style={s.copy}>{item.course_name || item.opponent_name}</Text><Text style={s.copy}>{new Date(item.created_at).toLocaleString()} · {item.read_at ? 'Read' : 'Unread'}</Text></Pressable>)}
    {!loading && !error && inbox && !inbox.items.length && !rewards.length ? <Text style={s.copy}>You’re all caught up.</Text> : null}
    {inbox?.next_offset != null ? <Pressable accessibilityRole="button" disabled={loading} onPress={() => void load(inbox.next_offset!)} style={s.button}><Text style={s.buttonText}>Load more notifications</Text></Pressable> : null}
  </AccountRequired></ScrollView></SafeAreaView>
}

export default accountScoped(NotificationsScreen)
