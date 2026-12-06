import { useId, useMemo, useRef, useState } from 'react'
import { ActivityIndicator, PanResponder, StyleSheet, Text, View } from 'react-native'
import Svg, { Defs, Mask, Path, Rect } from 'react-native-svg'
import { learnerApi, type LevelReward } from '@/services/learner'
import { useLearner } from '@/contexts/LearnerContext'
import { Icon } from './Icon'
import { Reveal, MotionPressable as Pressable } from './Motion'
import { palette as p } from '@/theme/palette'

/** The cover contains no voucher secret. Only the authenticated reveal can return it. */
export function LevelRewardCard({ reward: original }: { reward: LevelReward }) {
  const account = useLearner()
  const [updated, setUpdated] = useState<LevelReward | null>(null)
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [drawing, setDrawing] = useState('')
  const reward = original.expired || original.revealed_at || !original.can_reveal ? original : updated ?? original
  const mask = useId().replace(/:/g, '')
  const geometry = useRef({ width: 300, height: 150 }), cells = useRef(new Set<string>()), line = useRef(''), pending = useRef(false)
  const available = !reward.expired && !reward.revealed_at && reward.can_reveal
  const reveal = async () => {
    if (!available || pending.current) return
    pending.current = true; setBusy(true); setError('')
    try { setUpdated(await learnerApi.revealReward(reward.id)); await account?.refresh() }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not reveal your reward. Try again.'); cells.current.clear(); line.current = ''; setDrawing('') }
    finally { pending.current = false; setBusy(false) }
  }
  const live = useRef({ available, reveal }); live.current = { available, reveal }
  const responder = useMemo(() => {
    const mark = (x: number, y: number, start: boolean) => {
      if (pending.current || !live.current.available) return
      const { width, height } = geometry.current
      const px = Math.max(0, Math.min(width, x)), py = Math.max(0, Math.min(height, y))
      cells.current.add(`${Math.min(6, Math.floor(px / width * 7))}:${Math.min(4, Math.floor(py / height * 5))}`)
      line.current += `${start ? ' M' : ' L'}${px.toFixed(1)} ${py.toFixed(1)}`; setDrawing(line.current)
    }
    return PanResponder.create({
      onStartShouldSetPanResponder: () => live.current.available && !pending.current,
      onMoveShouldSetPanResponder: () => live.current.available && !pending.current,
      onPanResponderGrant: event => mark(event.nativeEvent.locationX, event.nativeEvent.locationY, true),
      onPanResponderMove: event => mark(event.nativeEvent.locationX, event.nativeEvent.locationY, false),
      onPanResponderRelease: () => { if (cells.current.size >= 15) void live.current.reveal() },
      onPanResponderTerminationRequest: () => false,
    })
  }, [])
  return <Reveal style={[s.card, reward.expired && { opacity: .65 }]}>
    <View style={s.heading}><View style={s.gift}><Icon name={reward.outcome === 'xp' ? 'bolt' : 'gift'} color="#B0873C"/></View><View style={s.grow}><Text style={s.kicker}>LEVEL {reward.level} · {reward.zone.toUpperCase()}</Text><Text style={s.title}>{reward.outcome === 'xp' ? `${reward.xp_amount} bonus XP` : reward.merchant_name || 'Your learning reward'}</Text></View><Text style={s.status}>{reward.expired ? 'Expired' : reward.revealed_at || reward.outcome === 'xp' ? 'Unlocked' : 'Ready'}</Text></View>
    {reward.outcome === 'xp' ? <Text style={s.copy}>Added to your wallet for reaching this level. Keep going!</Text> : reward.expired ? <Text style={s.copy}>This voucher has expired. Future level rewards will appear here.</Text> : reward.revealed_at ? <View style={s.revealed}><Text style={s.kicker}>YOUR VOUCHER CODE</Text><Text selectable style={s.code}>{reward.voucher_code || 'Code unavailable. Refresh your rewards.'}</Text>{reward.voucher_instructions ? <Text style={s.copy}>{reward.voucher_instructions}</Text> : null}</View> : <>
      <View testID="scratch-reward-cover" {...responder.panHandlers} onLayout={event => { geometry.current = event.nativeEvent.layout }} style={s.scratch}>
        <View pointerEvents="none" style={s.coverText}><Icon name="gift" color="#648EAF" size={28}/><Text style={s.scratchTitle}>Scratch to reveal</Text><Text style={s.scratchCopy}>Rub the card to uncover your reward</Text></View>
        {drawing ? <Svg pointerEvents="none" width="100%" height="100%" style={StyleSheet.absoluteFill}><Defs><Mask id={mask}><Rect width="100%" height="100%" fill="white"/><Path d={drawing} stroke="black" strokeWidth={32} strokeLinecap="round" strokeLinejoin="round" fill="none"/></Mask></Defs><Rect width="100%" height="100%" rx="14" fill="#D7E9F7" mask={`url(#${mask})`}/></Svg> : null}
      </View>
      <Pressable accessibilityRole="button" accessibilityLabel="Reveal voucher" disabled={busy || !available} onPress={() => void reveal()} style={s.revealButton}>{busy ? <ActivityIndicator color={p.primary} size="small"/> : <Text style={s.revealText}>Or tap to reveal your voucher →</Text>}</Pressable>
    </>}
    {error ? <Text accessibilityRole="alert" style={s.error}>{error}</Text> : null}
    {reward.expires_at ? <Text style={s.expiry}>Expires {new Date(reward.expires_at).toLocaleString()}</Text> : null}
  </Reveal>
}
const s = StyleSheet.create({ card: { backgroundColor: p.surface, borderRadius: 20, borderWidth: 1, borderColor: p.border, padding: 16, marginBottom: 12 }, heading: { flexDirection: 'row', alignItems: 'center', gap: 10 }, grow: { flex: 1, minWidth: 0 }, gift: { width: 38, height: 40, borderRadius: 13, backgroundColor: '#FFF3D9', alignItems: 'center', justifyContent: 'center' }, kicker: { color: '#7D8B9C', fontSize: 9, lineHeight: 15, fontWeight: '700', letterSpacing: .6 }, title: { color: p.ink, fontSize: 16, lineHeight: 23, fontWeight: '700' }, status: { color: '#9D7A3D', backgroundColor: '#FBF4E6', paddingHorizontal: 8, paddingVertical: 5, borderRadius: 8, fontSize: 9, fontWeight: '600' }, copy: { color: p.muted, fontSize: 12, lineHeight: 20, marginTop: 9 }, scratch: { height: 150, backgroundColor: '#D7E9F7', borderWidth: 1, borderColor: '#C1D9EB', borderRadius: 14, marginTop: 16, overflow: 'hidden', touchAction: 'none' }, coverText: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 7 }, scratchTitle: { color: '#385A78', fontSize: 17, fontWeight: '700' }, scratchCopy: { color: '#7191AC', fontSize: 11 }, revealButton: { minHeight: 44, justifyContent: 'center', alignItems: 'center', marginTop: 6 }, revealText: { color: '#2786C8', fontWeight: '600', fontSize: 12 }, revealed: { backgroundColor: '#EFF8F3', borderRadius: 14, padding: 16, marginTop: 16 }, code: { fontSize: 22, fontWeight: '700', color: '#28725D', letterSpacing: 1, marginTop: 9 }, expiry: { color: '#8C99AA', fontSize: 10, lineHeight: 17, marginTop: 10 }, error: { color: p.danger, fontSize: 12, lineHeight: 19 } })
