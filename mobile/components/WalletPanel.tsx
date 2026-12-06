import { MotionPressable as Pressable } from '@/components/Motion'
import { useCallback, useRef, useState } from 'react'
import { Text, View } from 'react-native'
import { useFocusEffect } from 'expo-router'
import { useAuth } from '@/contexts/AuthContext'
import { useLearner } from '@/contexts/LearnerContext'
import { learnerApi, type WalletEntry } from '@/services/learner'
import { LevelRewardCard } from './LevelRewardCard'
import { LevelProgress } from './LevelProgress'
import { LoadState, sectionStyles as s } from './SectionUI'

export function WalletPanel() {
  const { user } = useAuth()
  const account = useLearner()
  const wallet = account?.wallet
  const [history, setHistory] = useState(false)
  const [entries, setEntries] = useState<WalletEntry[]>([])
  const [next, setNext] = useState<number | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const generation = useRef(0)
  const load = useCallback(async (offset = 0) => {
    if (!user) return
    const id = ++generation.current
    setLoading(true); setError('')
    try {
      const result = await learnerApi.transactions(offset)
      if (id !== generation.current) return
      setEntries(old => offset ? [...old, ...result.items] : result.items); setNext(result.next_offset)
    } catch (reason) { if (id === generation.current) setError(reason instanceof Error ? reason.message : 'Could not load your XP history.') }
    finally { if (id === generation.current) setLoading(false) }
  }, [user?.id])
  useFocusEffect(useCallback(() => {
    setEntries([]); setNext(null); setError('')
    if (history) void load()
    return () => { generation.current++ }
  }, [load, history]))
  return <>
    {!wallet ? <LoadState loading={Boolean(account?.loading)} error={account?.errors.find(message => message.startsWith('Wallet:')) ?? ''} onRetry={() => void account?.refresh()}/> : <>
      <View style={{ marginBottom: 16 }}><LevelProgress wallet={wallet}/></View>
      <View style={[s.card, { backgroundColor: '#E8F5FE' }]}><Text style={s.kicker}>AVAILABLE XP</Text><Text style={[s.title, { fontSize: 42 }]}>{(wallet.xp?.available ?? wallet.available).toLocaleString()} <Text style={{ fontSize: 18 }}>XP</Text></Text><Text style={s.copy}>{wallet.reserved > 0 ? `${wallet.reserved} XP reserved for challenges` : 'Available for quizzes and duels'}</Text></View>
      <View style={{ flexDirection: 'row', gap: 10 }}><View style={[s.card, { flex: 1 }]}><Text style={s.copy}>Starter XP</Text><Text style={s.cardTitle}>{wallet.xp?.bonus_available ?? '—'}</Text></View><View style={[s.card, { flex: 1 }]}><Text style={s.copy}>Earned XP available</Text><Text style={s.cardTitle}>{wallet.xp?.claimable ?? '—'}</Text></View></View>
      <Text style={[s.cardTitle, { marginVertical: 14 }]}>Level rewards</Text>
      {!wallet.level_rewards.length ? <View style={s.card}><Text style={s.copy}>Keep learning to unlock your next level reward.</Text></View> : null}
      {wallet.level_rewards.map(reward => <LevelRewardCard key={reward.id} reward={reward}/>)}
    </>}
    {error ? <Text accessibilityRole="alert" style={s.error}>{error}</Text> : null}
    <Pressable accessibilityRole="button" onPress={() => setHistory(old => !old)} style={s.button}><Text style={s.buttonText}>{history ? 'Hide XP history' : 'View XP history'}</Text></Pressable>
    {history ? <View style={{ marginTop: 18 }}>
      <LoadState loading={loading && !entries.length} error={error} empty={!loading && !entries.length ? 'No XP transactions yet' : undefined} onRetry={() => void load()}/>
      {entries.map(item => <View key={item.id} style={s.card}><Text style={s.cardTitle}>{item.kind.replaceAll('_', ' ')}</Text><Text style={s.copy}>{item.balance_delta > 0 ? '+' : ''}{item.balance_delta} XP · {new Date(item.created_at).toLocaleString()}</Text><Text style={s.copy}>Reserved change: {item.reserved_delta} · Earned change: {item.earned_delta}</Text></View>)}
      {next != null ? <Pressable accessibilityRole="button" disabled={loading} onPress={() => void load(next)} style={s.button}><Text style={s.buttonText}>{loading ? 'Loading…' : 'Load more transactions'}</Text></Pressable> : null}
    </View> : null}
  </>
}
