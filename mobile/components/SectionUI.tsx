import { MotionPressable as Pressable } from '@/components/Motion'
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native'
export const sectionStyles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#F7F9FC' }, content: { width: '100%', maxWidth: 760, alignSelf: 'center', paddingHorizontal: 20, paddingBottom: 40 },
  kicker: { color: '#788398', fontSize: 10, letterSpacing: 1.2, fontWeight: '700', marginTop: 24 }, title: { color: '#202A3D', fontSize: 28, fontWeight: '700', letterSpacing: -.8, marginTop: 10 }, subtitle: { color: '#788398', fontSize: 14, lineHeight: 22, marginTop: 10, marginBottom: 20 },
  card: { backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E2E4EC', borderRadius: 20, padding: 18, marginBottom: 12 }, cardTitle: { color: '#202A3D', fontSize: 18, lineHeight: 25, fontWeight: '700' }, copy: { color: '#788398', fontSize: 13, lineHeight: 21, marginTop: 7 },
  chips: { flexDirection: 'row', gap: 8, paddingBottom: 15 }, chip: { paddingHorizontal: 14, paddingVertical: 12, borderRadius: 11, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E2E4EC', minHeight: 44 }, selected: { borderColor: '#2E95DF', backgroundColor: '#EAF4FD' }, chipText: { color: '#56617A', fontSize: 12, fontWeight: '700' }, selectedText: { color: '#1D78BD' },
  button: { backgroundColor: '#2E95DF', paddingHorizontal: 16, paddingVertical: 14, borderRadius: 14, alignItems: 'center', marginTop: 12, minHeight: 46 }, buttonText: { color: '#FFFFFF', fontSize: 13, fontWeight: '700' }, input: { backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#D9DFEA', borderRadius: 11, padding: 14, color: '#202A3D', fontSize: 14, marginBottom: 16 }, error: { color: '#B13D3D', fontSize: 13, lineHeight: 20 },
})
export function LoadState({ loading, error, empty, onRetry }: { loading: boolean; error: string; empty?: string; onRetry: () => void }) {
  if (loading) return <View style={{ padding: 30 }}><ActivityIndicator accessibilityLabel="Loading section" color="#2E95DF"/></View>
  if (error) return <View style={sectionStyles.card}><Text accessibilityRole="alert" style={sectionStyles.error}>{error}</Text><Pressable accessibilityRole="button" onPress={onRetry} style={sectionStyles.button}><Text style={sectionStyles.buttonText}>Try again</Text></Pressable></View>
  return empty ? <View style={sectionStyles.card}><Text style={sectionStyles.cardTitle}>{empty}</Text><Text style={sectionStyles.copy}>Pull down to refresh or try another filter.</Text></View> : null
}
