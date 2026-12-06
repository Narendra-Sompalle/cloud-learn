import { useEffect, useRef } from 'react'
import { Animated, Easing, Platform, StyleSheet, Text, View } from 'react-native'
import { useMotionEnabled } from './Motion'
import { Explorer } from './Explorer'
import { Icon } from './Icon'

/** A brief, contained celebration shown only after the server has graded a quiz. */
export function LessonCelebration({ passed, score, total, passPercent, xp }: { passed: boolean; score: number; total: number; passPercent: number; xp: number }) {
  const enabled = useMotionEnabled()
  const burst = useRef(new Animated.Value(1)).current, pop = useRef(new Animated.Value(1)).current
  useEffect(() => {
    if (!enabled || !passed) { burst.setValue(1); pop.setValue(1); return }
    burst.setValue(0); pop.setValue(.75)
    const animation = Animated.parallel([
      Animated.timing(burst, { toValue: 1, duration: 1200, easing: Easing.out(Easing.cubic), useNativeDriver: Platform.OS !== 'web' }),
      Animated.spring(pop, { toValue: 1, speed: 12, bounciness: 9, useNativeDriver: Platform.OS !== 'web' }),
    ])
    animation.start()
    return () => { animation.stop(); burst.setValue(1); pop.setValue(1) }
  }, [passed, enabled, burst, pop])
  return <View testID="lesson-celebration" style={[s.card, !passed && s.retry]}>
    {passed && enabled ? <View testID="lesson-celebration-confetti" pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={StyleSheet.absoluteFill}>{['#86C9E8', '#EDC366', '#7ABEA4', '#AEA3D8', '#EFBC82', '#81BCD7'].map((color, i) => <Animated.View key={color} style={[s.spark, { backgroundColor: color, opacity: burst.interpolate({ inputRange: [0, .6, 1], outputRange: [0, 1, 0] }), transform: [{ translateX: burst.interpolate({ inputRange: [0, 1], outputRange: [0, (i - 2.5) * 40] }) }, { translateY: burst.interpolate({ inputRange: [0, 1], outputRange: [0, i % 2 ? -56 : 58] }) }, { rotate: burst.interpolate({ inputRange: [0, 1], outputRange: ['0deg', `${i * 75}deg`] }) }] }]}/>)}</View> : null}
    <View style={s.copy}><Text style={s.kicker}>{passed ? 'ANOTHER STEP FORWARD' : 'YOU’RE STILL MAKING PROGRESS'}</Text><Text accessibilityRole="header" style={s.title}>{passed ? 'Topic mastered' : 'Keep practicing'}</Text><Text style={s.detail}>{score} of {total} correct · {passPercent}% needed to pass</Text>{xp > 0 ? <View style={s.xp}><Icon name="bolt" size={15} color="#38866B"/><Text style={s.xpText}>+{xp} XP earned</Text></View> : <Text style={s.detail}>{passed ? 'Your progress is saved.' : 'Review the explanations and try again.'}</Text>}</View>
    <Animated.View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ transform: [{ scale: pop }], marginLeft: 8 }}><Explorer size={59} celebrate={passed}/></Animated.View>
  </View>
}
const s = StyleSheet.create({ card: { backgroundColor: '#EDF8F1', borderWidth: 1, borderColor: '#D7EBDD', borderRadius: 23, padding: 18, marginTop: 18, overflow: 'hidden', flexDirection: 'row', alignItems: 'center' }, retry: { backgroundColor: '#F3F5FC', borderColor: '#E0E6F2' }, copy: { flex: 1, minWidth: 0 }, kicker: { color: '#719A83', fontSize: 8, lineHeight: 14, fontWeight: '700', letterSpacing: .8 }, title: { color: '#2B5946', fontSize: 21, lineHeight: 28, fontWeight: '700', marginTop: 5 }, detail: { color: '#7A9083', fontSize: 11, lineHeight: 18, marginTop: 6 }, xp: { backgroundColor: '#DFF0E6', paddingHorizontal: 9, paddingVertical: 7, borderRadius: 10, alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 12 }, xpText: { color: '#38866B', fontSize: 12, fontWeight: '700' }, spark: { position: 'absolute', left: '50%', top: '50%', width: 5, height: 9, borderRadius: 2 } })
