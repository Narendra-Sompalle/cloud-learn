import { MotionPressable as Pressable } from '@/components/Motion'
import type { ReactNode } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { palette as p } from '@/theme/palette'

/** Shared compact header for focused mobile sections. */
export function AssessmentHeader({ title, subtitle, onBack, action, centered = false, backLabel = 'Back', rounded = false, backDisabled = false }: { title: string; subtitle?: string; onBack: () => void; action?: ReactNode; centered?: boolean; backLabel?: string; rounded?: boolean; backDisabled?: boolean }) {
  return <View style={rounded && s.frame}><View style={[s.header, rounded && s.rounded]}><View style={[s.row, centered && { gap: 8 }]}>
    <Pressable accessibilityRole="button" accessibilityLabel={backLabel} disabled={backDisabled} onPress={onBack} style={[s.back, backDisabled && { opacity: .45 }]}><Text style={s.backText}>‹</Text></Pressable>
    <View style={s.titleWrap}><Text accessibilityRole="header" style={[s.title, centered && s.centered]}>{title}</Text>{subtitle ? <Text numberOfLines={2} style={s.subtitle}>{subtitle}</Text> : null}</View>
    {action}
  </View></View></View>
}
const s = StyleSheet.create({ frame: { backgroundColor: p.background }, rounded: { borderBottomLeftRadius: 22, borderBottomRightRadius: 22, overflow: 'hidden' }, header: { backgroundColor: p.primary, paddingHorizontal: 16, paddingVertical: 16 }, row: { flexDirection: 'row', alignItems: 'center', gap: 12 }, titleWrap: { flex: 1, minWidth: 0 }, title: { color: '#FFFFFF', fontSize: 20, lineHeight: 27, fontWeight: '700' }, centered: { textAlign: 'center', fontSize: 18, letterSpacing: -.3 }, subtitle: { color: '#D4EDFF', fontSize: 11, lineHeight: 17, marginTop: 3 }, back: { width: 44, height: 44, borderRadius: 16, backgroundColor: '#FFFFFF23', alignItems: 'center', justifyContent: 'center' }, backText: { color: '#FFFFFF', fontSize: 34, lineHeight: 37 } })
