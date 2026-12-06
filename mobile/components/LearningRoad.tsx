import { useEffect, useMemo, useRef, useState } from 'react'
import { Animated, Easing, Platform, StyleSheet, Text, View } from 'react-native'
import Svg, { G, Path, Rect } from 'react-native-svg'
import { Icon } from './Icon'
import { Reveal, Pulse, useMotionEnabled, MotionPressable as Pressable } from './Motion'
import type { CatalogTopic } from '@/types/catalog'

type Props = { pathId: string; topics: CatalogTopic[]; topicStatus: Record<string, string>; unlockedIds: Set<string>; onTopic: (topicId: string) => void }
type RowLayout = { y: number; height: number }
export function LearningRoad({ pathId, topics, topicStatus, unlockedIds, onTopic }: Props) {
  const [size, setSize] = useState({ width: 340, height: 0 })
  const [rows, setRows] = useState<Record<string, RowLayout>>({})
  const mastered = topics.filter(topic => topicStatus[`${pathId}:${topic.id}`] === 'mastered').length
  const currentIndex = topics.findIndex(topic => unlockedIds.has(topic.id) && topicStatus[`${pathId}:${topic.id}`] !== 'mastered')
  const road = useMemo(() => {
    const points = topics.map((topic, index) => ({ x: index % 2 ? size.width - 38 : 38, y: rows[topic.id] ? rows[topic.id].y + rows[topic.id].height / 2 : 94 + index * 144 }))
    if (!points.length) return ''
    let d = `M${points[0].x} 0 L${points[0].x} ${points[0].y}`
    for (let index = 1; index < points.length; index++) {
      const previous = points[index - 1], point = points[index], middle = (previous.y + point.y) / 2
      d += ` C${previous.x} ${middle} ${point.x} ${middle} ${point.x} ${point.y}`
    }
    return d + ` L${points.at(-1)!.x} ${size.height}`
  }, [topics, rows, size])
  if (!topics.length) return <View style={s.empty}><Text style={s.title}>Your learning path</Text><Text style={s.copy}>Lessons will appear when this course is published.</Text></View>
  return <View style={s.panel}>
    <View testID="learning-path-progress" style={s.heading}><Text style={s.progressCopy}>{mastered} of {topics.length} lessons mastered</Text><Text style={s.percent}>{Math.round(mastered / topics.length * 100)}%</Text></View>
    <View testID="learning-road" style={s.scene} onLayout={event => { const { width, height } = event.nativeEvent.layout; setSize(old => old.width === width && old.height === height ? old : { width, height }) }}>
      {size.height > 0 ? <Svg width="100%" height={size.height} viewBox={`0 0 ${size.width} ${size.height}`} style={StyleSheet.absoluteFill} pointerEvents="none">
        <Rect width={size.width} height={size.height} fill="#EFF5EC"/>
        <Path d={`M${size.width + 12} 0 Q${size.width - 15} ${size.height / 2} ${size.width + 18} ${size.height}`} stroke="#D9E9E8" strokeWidth="38" fill="none"/>
        {topics.map((topic, index) => <G key={topic.id} transform={`translate(${index % 2 ? 14 : size.width - 20} ${(rows[topic.id]?.y ?? index * 160) + 24})`}><Path d="M0-9-7 5H7Z" fill="#A5BE9F"/><Path d="M0-2-9 13H9Z" fill="#83A17E"/></G>)}
        <Path d={road} fill="none" stroke="#DEE7D8" strokeWidth="38"/><Path d={road} fill="none" stroke="#788A83" strokeWidth="25"/><Path d={road} fill="none" stroke="#F3E6AD" strokeWidth="2" strokeDasharray="6 9"/>
      </Svg> : null}
      {topics.map((topic, index) => {
        const done = topicStatus[`${pathId}:${topic.id}`] === 'mastered', unlocked = unlockedIds.has(topic.id)
        const prerequisite = topics.slice(0, index).find(item => item.is_required !== false && topicStatus[`${pathId}:${item.id}`] !== 'mastered')
        return <LessonStop key={`${pathId}:${topic.id}`} topic={topic} index={index} done={done} unlocked={unlocked} current={index === currentIndex} started={['learning', 'needs_review'].includes(topicStatus[`${pathId}:${topic.id}`])} prerequisite={prerequisite?.title} onTopic={onTopic} onLayout={layout => setRows(old => old[topic.id]?.y === layout.y && old[topic.id]?.height === layout.height ? old : { ...old, [topic.id]: layout })}/>
      })}
    </View>
  </View>
}

function LessonStop({ topic, index, done, unlocked, current, started, prerequisite, onTopic, onLayout }: {
  topic: CatalogTopic; index: number; done: boolean; unlocked: boolean; current: boolean; started: boolean; prerequisite?: string; onTopic: (id: string) => void; onLayout: (layout: RowLayout) => void
}) {
  const previous = useRef(unlocked), [celebrating, setCelebrating] = useState(false)
  useEffect(() => {
    if (unlocked && !previous.current && !done) setCelebrating(true)
    if (!unlocked || done) setCelebrating(false)
    previous.current = unlocked
  }, [unlocked, done])
  useEffect(() => {
    if (!celebrating) return
    const timer = setTimeout(() => setCelebrating(false), 4000)
    return () => clearTimeout(timer)
  }, [celebrating])
  const status = done ? 'Completed' : current ? 'Up next' : unlocked ? 'Available' : 'Locked'
  const requirement = prerequisite ? `Complete ${prerequisite} to unlock` : 'Not available yet'
  return <View testID={`lesson-row-${index}`} onLayout={event => onLayout(event.nativeEvent.layout)} style={[s.row, current && s.currentRow, index % 2 === 1 && s.reverse]}>
    <Pulse active={current} testID={`learning-node-${index}`} accessible={false} style={[s.node, done ? s.doneNode : unlocked ? s.currentNode : s.lockedNode]}>
      {celebrating ? <UnlockRing/> : null}
      {done ? <Text style={s.nodeText}>✓</Text> : unlocked ? <Icon name="book" size={21} color="#FFFFFF"/> : <Icon name="lock" size={18} color="#8B99A6"/>}
    </Pulse>
    <Reveal when={celebrating} variant="scale" style={s.cardWrap}>
      <Pressable testID={`lesson-stop-${index}`} accessibilityRole="button" accessibilityLabel={`${topic.title}. ${status}`} accessibilityHint={!unlocked ? requirement : done ? 'Review this completed lesson' : 'Open this topic and its quiz'} accessibilityState={{ disabled: !unlocked }} disabled={!unlocked} onPress={() => onTopic(topic.id)} style={({ pressed }) => [s.card, current && s.currentCard, pressed && s.pressed]}>
        <Text style={[s.kicker, done && s.doneText, current && s.currentText]}>{done ? 'COMPLETED' : `${current ? 'UP NEXT · ' : ''}LESSON ${String(index + 1).padStart(2, '0')}`}</Text>
        <Text style={s.title}>{topic.title}</Text>
        {unlocked ? <>
          {celebrating ? <Text testID={`lesson-unlocked-${index}`} accessibilityLiveRegion="polite" style={s.unlockText}>New lesson unlocked!</Text> : null}
          {!done ? <Text style={s.copy}>{topic.duration_minutes ? `${topic.duration_minutes} min · ` : ''}Lesson + quiz</Text> : null}
          <View style={s.actionRow}><Text style={[s.action, done && s.doneText]}>{done ? 'Review' : started ? 'Continue' : 'Start'}</Text><Text style={[s.action, done && s.doneText]}>→</Text></View>
        </> : <Text style={s.requirement}>{requirement}</Text>}
      </Pressable>
    </Reveal>
  </View>
}

/** Brief halo on a real locked → available transition; never on first load. */
function UnlockRing() {
  const enabled = useMotionEnabled(), value = useRef(new Animated.Value(1)).current
  useEffect(() => {
    if (!enabled) { value.setValue(1); return }
    value.setValue(0)
    const animation = Animated.timing(value, { toValue: 1, duration: 900, easing: Easing.out(Easing.cubic), isInteraction: false, useNativeDriver: Platform.OS !== 'web' })
    animation.start()
    return () => animation.stop()
  }, [enabled, value])
  if (!enabled) return null
  return <Animated.View testID="lesson-unlock-ring" pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[s.unlockRing, { opacity: value.interpolate({ inputRange: [0, 1], outputRange: [.65, 0] }), transform: [{ scale: value.interpolate({ inputRange: [0, 1], outputRange: [1, 1.45] }) }] }]}/>
}
const s = StyleSheet.create({ panel: { flexGrow: 1, marginTop: 4 }, heading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: 16 }, progressCopy: { color: '#7B8897', fontSize: 11, lineHeight: 17, flex: 1 }, percent: { color: '#2B89CA', fontSize: 19, fontWeight: '700' }, scene: { flexGrow: 1, borderRadius: 24, overflow: 'hidden', paddingVertical: 16, backgroundColor: '#EFF5EC' }, row: { flexGrow: 1, flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 126, paddingHorizontal: 12, paddingVertical: 14 }, currentRow: { minHeight: 156 }, reverse: { flexDirection: 'row-reverse' }, node: { width: 52, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center', borderWidth: 4, borderColor: '#FFFFFF', flexShrink: 0 }, doneNode: { backgroundColor: '#2B9B7F' }, currentNode: { backgroundColor: '#2E95DF', boxShadow: '0 0 0 5px rgba(46,149,223,0.14)' }, lockedNode: { backgroundColor: '#E5EBE7' }, nodeText: { color: '#FFFFFF', fontSize: 25, fontWeight: '700' }, cardWrap: { flex: 1, minWidth: 0 }, card: { backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E1E8DD', borderRadius: 18, padding: 14, minWidth: 0 }, currentCard: { borderColor: '#95C8EC', borderBottomWidth: 3 }, pressed: { opacity: .8, transform: [{ scale: .98 }] }, kicker: { color: '#849382', fontSize: 9, fontWeight: '700', letterSpacing: .8 }, title: { color: '#202A3D', fontSize: 15, lineHeight: 21, fontWeight: '700', marginTop: 6 }, copy: { color: '#7B8897', fontSize: 11, lineHeight: 17, marginTop: 6 }, actionRow: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 12 }, action: { color: '#2388CE', fontSize: 12, fontWeight: '700' }, doneText: { color: '#21836C' }, currentText: { color: '#2388CE' }, requirement: { color: '#758575', fontSize: 11, lineHeight: 17, marginTop: 8 }, unlockText: { color: '#21836C', fontSize: 11, lineHeight: 17, fontWeight: '600', marginTop: 7 }, unlockRing: { position: 'absolute', top: -4, left: -4, width: 52, height: 52, borderRadius: 26, borderWidth: 2, borderColor: '#2E95DF' }, empty: { padding: 22, backgroundColor: '#FFFFFF', borderRadius: 16, marginTop: 20 } })
