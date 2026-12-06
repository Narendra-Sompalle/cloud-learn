import { MotionPressable as Pressable } from '@/components/Motion'
import { StyleSheet, Text } from 'react-native'
import { useRouter } from 'expo-router'
import { palette as p } from '@/theme/palette'
export function ContextBack({ label, to }: { label: string; to: '/profile' | '/learn' | '/practice' }) {
  const router = useRouter()
  return <Pressable accessibilityRole="button" accessibilityLabel={`Back to ${label}`} onPress={() => router.navigate(to)} style={s.back}><Text style={s.arrow}>‹</Text><Text style={s.label}>{label}</Text></Pressable>
}
const s = StyleSheet.create({ back: { flexDirection: 'row', alignItems: 'center', gap: 10, alignSelf: 'flex-start', minHeight: 48, paddingVertical: 10, marginTop: 4 }, arrow: { color: p.primary, fontSize: 28, lineHeight: 30 }, label: { color: p.text, fontSize: 14, fontWeight: '600' } })
