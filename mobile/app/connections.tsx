import { MotionPressable as Pressable } from '@/components/Motion'
import { accountScoped } from '@/components/accountScoped'
import { useCallback, useRef, useState } from 'react'
import { RefreshControl, ScrollView, Text, View } from 'react-native'
import { useFocusEffect, useRouter } from 'expo-router'
import { SafeAreaView } from 'react-native-safe-area-context'
import { ContextBack } from '@/components/ContextBack'
import { LearnerAvatar } from '@/components/LearnerAvatar'
import { AccountRequired } from '@/components/AccountRequired'
import { LoadState, sectionStyles as s } from '@/components/SectionUI'
import { useAuth } from '@/contexts/AuthContext'
import { useLearner } from '@/contexts/LearnerContext'
import { learnerApi, type Connection } from '@/services/learner'
function ConnectionsScreen() {
  const { user } = useAuth()
  const account = useLearner()
  const router = useRouter()
  const [tab, setTab] = useState<'followers' | 'following' | 'requests'>('requests')
  const [items, setItems] = useState<Connection[]>([])
  const [next, setNext] = useState<number | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState('')
  const sequence = useRef(0)
  const load = useCallback(async (offset = 0) => {
    if (!user) return
    const id = ++sequence.current
    setLoading(true); setError('')
    try {
      const result = tab === 'requests' ? await learnerApi.requests(offset) : await learnerApi.connections(tab, offset)
      if (id !== sequence.current) return
      setItems(old => offset ? [...old, ...result.items] : result.items); setNext(result.next_offset)
    } catch (reason) { if (id === sequence.current) setError(reason instanceof Error ? reason.message : 'Could not load connections.') }
    finally { if (id === sequence.current) setLoading(false) }
  }, [user?.id, tab])
  useFocusEffect(useCallback(() => { setItems([]); setNext(null); void load(); return () => { sequence.current++ } }, [load]))
  const act = async (item: Connection, accept: boolean) => {
    if (busy) return
    setBusy(item.profile_key); setError('')
    try { await learnerApi.respond(item.profile_key, accept); await Promise.all([load(), account?.refresh()]) }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not update this request.') }
    finally { setBusy('') }
  }
  return <SafeAreaView style={s.safe} edges={['top', 'bottom']}><ScrollView contentContainerStyle={s.content} refreshControl={<RefreshControl refreshing={loading} onRefresh={() => void load()}/>}><ContextBack label="Profile" to="/profile"/><Text style={s.title}>Your connections</Text><Text style={s.subtitle}>Manage your learning community and follow requests.</Text><AccountRequired>
    <View style={s.chips}>{(['followers', 'following', 'requests'] as const).map(value => <Pressable key={value} accessibilityRole="tab" accessibilityState={{ selected: tab === value }} onPress={() => setTab(value)} style={[s.chip, tab === value && s.selected]}><Text style={s.chipText}>{value === 'requests' ? 'Requests' : value === 'followers' ? 'Followers' : 'Following'}</Text></Pressable>)}</View>
    <LoadState loading={loading && !items.length} error={error} empty={!loading && !items.length ? 'No connections here yet' : undefined} onRetry={() => void load()}/>
    {items.map(item => <View key={item.profile_key} style={s.card}><Pressable accessibilityRole="button" onPress={() => router.push({ pathname: '/learner/[key]', params: { key: item.profile_key } })} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}><LearnerAvatar profileKey={item.profile_key} name={item.display_name}/><Text style={[s.cardTitle, { flex: 1 }]}>{item.display_name}</Text></Pressable>{tab === 'requests' ? <View style={{ flexDirection: 'row', gap: 8 }}><Pressable accessibilityRole="button" disabled={Boolean(busy)} onPress={() => void act(item, true)} style={[s.button, { flex: 1 }]}><Text style={s.buttonText}>Accept</Text></Pressable><Pressable accessibilityRole="button" disabled={Boolean(busy)} onPress={() => void act(item, false)} style={[s.button, { flex: 1, backgroundColor: '#56617A' }]}><Text style={s.buttonText}>Decline</Text></Pressable></View> : <Text style={s.copy}>{item.follows_you ? 'Follows you' : item.relationship === 'pending' ? 'Follow requested' : ''}</Text>}</View>)}
    {next != null ? <Pressable accessibilityRole="button" disabled={loading} onPress={() => void load(next)} style={s.button}><Text style={s.buttonText}>Load more connections</Text></Pressable> : null}
  </AccountRequired></ScrollView></SafeAreaView>
}

export default accountScoped(ConnectionsScreen)
