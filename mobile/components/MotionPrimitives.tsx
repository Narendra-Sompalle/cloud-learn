import { createContext, forwardRef, useContext, useEffect, useMemo, useRef, useState, type ComponentRef, type ReactNode } from 'react'
import { Animated, Easing, Platform, Pressable, StyleSheet, Text, View, type PressableProps, type StyleProp, type ViewProps, type ViewStyle } from 'react-native'
import { useReducedMotion } from '@/hooks/useReducedMotion'
import { useAppActive } from '@/hooks/useAppActive'

export const motion = { press: 90, enter: 260, progress: 420, stagger: 36, maxDelay: 144 } as const
export const MotionVisibility = createContext(true)
const native = Platform.OS !== 'web'
export function useMotionEnabled() {
  const reduced = useReducedMotion(), active = useAppActive(), visible = useContext(MotionVisibility)
  return !reduced && active && visible
}

/** Immediate actions and a spring release, with no wrapper changing hit areas. */
const AnimatedPressable = Animated.createAnimatedComponent(Pressable)
export const MotionPressable = forwardRef<ComponentRef<typeof Pressable>, PressableProps & { feedback?: 'scale' | 'none' }>(function MotionPressable({ style, disabled, feedback = 'scale', onPressIn, onPressOut, onHoverIn, onHoverOut, onBlur, ...props }, ref) {
  const enabled = useMotionEnabled() && feedback !== 'none' && !disabled
  const value = useRef(new Animated.Value(0)).current
  const [pressed, setPressed] = useState(false)
  const [hovered, setHovered] = useState(false)
  const animation = useRef<Animated.CompositeAnimation | null>(null)
  const scale = useMemo(() => value.interpolate({ inputRange: [0, 1], outputRange: [1, .975] }), [value])
  const release = () => {
    animation.current?.stop()
    if (!enabled) { value.setValue(0); return }
    animation.current = Animated.spring(value, { toValue: 0, speed: 30, bounciness: 5, isInteraction: false, useNativeDriver: native })
    animation.current.start()
  }
  useEffect(() => {
    if (!enabled) { animation.current?.stop(); value.setValue(0); setPressed(false) }
    return () => animation.current?.stop()
  }, [enabled, value])
  const resolved = typeof style === 'function' ? style({ pressed, hovered }) : style
  const baseline = typeof style === 'function' ? style({ pressed: false, hovered }) : style
  const transform = StyleSheet.flatten(baseline)?.transform
  return <AnimatedPressable {...props} ref={ref} disabled={disabled} onPressIn={event => {
    setPressed(true)
    if (enabled) { animation.current?.stop(); animation.current = Animated.timing(value, { toValue: 1, duration: motion.press, easing: Easing.out(Easing.quad), isInteraction: false, useNativeDriver: native }); animation.current.start() }
    onPressIn?.(event)
  }} onPressOut={event => { setPressed(false); release(); onPressOut?.(event) }} onHoverIn={event => { setHovered(true); onHoverIn?.(event) }} onHoverOut={event => { setHovered(false); onHoverOut?.(event) }} onBlur={event => { setPressed(false); release(); onBlur?.(event) }} style={[resolved, typeof transform !== 'string' && { transform: [...(transform ?? []), { scale: enabled ? scale : 1 }] }]}/>
})

export function Reveal({ children, style, replayKey, testID, delay = 0, variant = 'rise', when = true, ...props }: ViewProps & { replayKey?: string | number; delay?: number; variant?: 'rise' | 'scale' | 'fade'; when?: boolean }) {
  const enabled = useMotionEnabled() && when
  const value = useRef(new Animated.Value(1)).current
  const baseOpacity = StyleSheet.flatten(style)?.opacity
  const opacity = useMemo(() => Animated.multiply(value, typeof baseOpacity === 'number' ? baseOpacity : 1), [value, baseOpacity])
  useEffect(() => {
    if (!enabled) { value.setValue(1); return }
    value.setValue(0)
    const animation = Animated.timing(value, { toValue: 1, delay: Math.max(0, Math.min(delay, motion.maxDelay)), duration: motion.enter, easing: Easing.out(Easing.cubic), isInteraction: false, useNativeDriver: native })
    animation.start()
    return () => animation.stop()
  }, [enabled, value, replayKey, delay])
  return <Animated.View {...props} testID={testID} style={[style, { opacity, transform: variant === 'fade' ? [] : variant === 'scale' ? [{ scale: value.interpolate({ inputRange: [0, 1], outputRange: [.96, 1] }) }] : [{ translateY: value.interpolate({ inputRange: [0, 1], outputRange: [10, 0] }) }] }]}>{children}</Animated.View>
}

export function Float({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const enabled = useMotionEnabled(), value = useRef(new Animated.Value(0)).current
  useEffect(() => {
    if (!enabled) { value.setValue(0); return }
    const animation = Animated.loop(Animated.sequence([
      Animated.timing(value, { toValue: -5, duration: 1800, easing: Easing.inOut(Easing.sin), isInteraction: false, useNativeDriver: native }),
      Animated.timing(value, { toValue: 0, duration: 1800, easing: Easing.inOut(Easing.sin), isInteraction: false, useNativeDriver: native }),
    ]))
    animation.start()
    return () => { animation.stop(); value.setValue(0) }
  }, [enabled, value])
  return <Animated.View testID="floating-mascot" style={[style, { transform: [{ translateY: value }] }]}>{children}</Animated.View>
}

/** Only an available current lesson breathes; locked lessons remain still. */
export function Pulse({ active = true, children, style, ...props }: ViewProps & { active?: boolean }) {
  const enabled = useMotionEnabled() && active, value = useRef(new Animated.Value(0)).current
  useEffect(() => {
    if (!enabled) { value.setValue(0); return }
    const animation = Animated.loop(Animated.sequence([
      Animated.timing(value, { toValue: 1, duration: 1100, easing: Easing.inOut(Easing.sin), isInteraction: false, useNativeDriver: native }),
      Animated.timing(value, { toValue: 0, duration: 1100, easing: Easing.inOut(Easing.sin), isInteraction: false, useNativeDriver: native }),
    ]))
    animation.start()
    return () => { animation.stop(); value.setValue(0) }
  }, [enabled, value])
  return <Animated.View {...props} style={[style, { transform: [{ scale: value.interpolate({ inputRange: [0, 1], outputRange: [1, 1.035] }) }] }]}>{children}</Animated.View>
}

export function SelectionPop({ active, children, style, ...props }: ViewProps & { active: boolean }) {
  const enabled = useMotionEnabled(), value = useRef(new Animated.Value(1)).current
  useEffect(() => {
    if (!enabled || !active) { value.setValue(1); return }
    value.setValue(.88)
    const animation = Animated.spring(value, { toValue: 1, speed: 22, bounciness: 9, isInteraction: false, useNativeDriver: native })
    animation.start()
    return () => animation.stop()
  }, [active, enabled, value])
  return <Animated.View {...props} style={[style, { transform: [{ scale: value }] }]}>{children}</Animated.View>
}

export function ProgressFill({ fraction, color }: { fraction: number; color: string }) {
  const target = Number.isFinite(fraction) ? Math.max(0, Math.min(1, fraction)) : 0, enabled = useMotionEnabled()
  const value = useRef(new Animated.Value(target)).current
  useEffect(() => {
    if (!enabled) { value.setValue(target); return }
    const animation = Animated.timing(value, { toValue: target, duration: motion.progress, easing: Easing.out(Easing.cubic), isInteraction: false, useNativeDriver: false })
    animation.start()
    return () => animation.stop()
  }, [target, enabled, value])
  return <Animated.View testID="animated-progress-fill" style={{ height: '100%', borderRadius: 6, backgroundColor: color, width: value.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] }) }}/>
}

export function ThinkingDots() {
  const enabled = useMotionEnabled(), value = useRef(new Animated.Value(0)).current
  useEffect(() => {
    if (!enabled) { value.setValue(0); return }
    const animation = Animated.loop(Animated.timing(value, { toValue: 1, duration: 1200, easing: Easing.linear, isInteraction: false, useNativeDriver: native }))
    animation.start()
    return () => { animation.stop(); value.setValue(0) }
  }, [enabled, value])
  return <View accessible accessibilityLabel="AI tutor is thinking" style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}><Text style={{ color: '#788398', fontSize: 12, marginRight: 3 }}>Thinking…</Text>{[0, 1, 2].map(index => <Animated.View key={index} style={{ width: 5, height: 5, borderRadius: 3, backgroundColor: '#8874BC', opacity: enabled ? value.interpolate({ inputRange: [0, .15 + index * .15, .35 + index * .15, .6 + index * .15, 1], outputRange: [.4, .4, 1, .4, .4] }) : .6 }}/>)}</View>
}
