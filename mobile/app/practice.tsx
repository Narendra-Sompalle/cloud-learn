import { ScrollView, StyleSheet, Text, View } from 'react-native'
import { useRouter } from 'expo-router'
import { SafeAreaView } from 'react-native-safe-area-context'
import { HeaderBar } from '@/components/HeaderBar'
import { Icon } from '@/components/Icon'
import { Float, Reveal, MotionPressable as Pressable } from '@/components/Motion'
import { PracticeArtwork } from '@/components/PracticeArtwork'
import { palette as p } from '@/theme/palette'

const activities = [
  { id: 'tests', title: 'Practice Tests', tag: 'YOUR OWN PACE', description: 'Prepare for your exam. Review your answers and learn from explanations.', action: 'Explore tests', route: '/practice-tests' },
  { id: 'challenges', title: 'Challenges', tag: 'A LITTLE FRIENDLY COMPETITION', description: 'Find a learner, pick a shared course, and put your knowledge to the test.', action: 'Find an opponent', route: '/challenges' },
] as const

export default function PracticeHub() {
  const router = useRouter()
  return <SafeAreaView style={s.safe} edges={['top', 'left', 'right']}>
    <HeaderBar active="practice"/>
    <ScrollView contentContainerStyle={s.content} showsVerticalScrollIndicator={false}>
      <Text accessibilityRole="header" style={s.title}>Practice</Text>
      <Text style={s.subtitle}>Build confidence, one question at a time.</Text>
      {activities.map((activity, index) => <Reveal delay={index * 60} key={activity.id} style={s.reveal}>
        <Pressable accessibilityRole="button" accessibilityLabel={activity.title} accessibilityHint={activity.description} onPress={() => router.push(activity.route)} style={({ pressed }) => [s.card, pressed && s.pressed]}>
          <View accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" pointerEvents="none" style={[s.art, activity.id === 'challenges' && s.challengeArt]}>
            <Float><PracticeArtwork kind={activity.id}/></Float>
            <View style={s.tag}><Text style={[s.tagText, activity.id === 'challenges' && s.challengeTag]}>{activity.tag}</Text></View>
          </View>
          <View style={s.cardContent}>
            <View style={s.row}><Text style={s.cardTitle}>{activity.title}</Text><View style={[s.arrow, activity.id === 'challenges' && s.challengeArrow]}><Text style={s.arrowText}>→</Text></View></View>
            <Text style={s.description}>{activity.description}</Text>
            <View style={s.actionRow}><Text style={s.action}>{activity.action}</Text>{activity.id === 'challenges' ? <Text style={s.modes}>Online · Offline</Text> : <Icon name="book" size={17} color={p.primary}/>}</View>
          </View>
        </Pressable>
      </Reveal>)}
      <Text style={s.encouragement}>Small steps. Stronger skills.</Text>
    </ScrollView>
  </SafeAreaView>
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: p.background }, content: { padding: 20, paddingBottom: 24 },
  title: { color: p.ink, fontSize: 29, lineHeight: 36, fontWeight: '800', letterSpacing: -.7 },
  subtitle: { color: p.muted, fontSize: 14, lineHeight: 21, marginTop: 5, marginBottom: 23 },
  reveal: { marginBottom: 20 }, card: { borderRadius: 23, backgroundColor: p.surface, borderWidth: 1, borderColor: p.border, overflow: 'hidden' },
  pressed: { opacity: .88, transform: [{ scale: .985 }] }, art: { backgroundColor: '#E9F5FD', height: 138, overflow: 'hidden' }, challengeArt: { backgroundColor: '#152846' },
  tag: { position: 'absolute', top: 12, left: 14, right: 14 }, tagText: { color: '#266493', fontSize: 8, fontWeight: '800', letterSpacing: 1 }, challengeTag: { color: '#B0DFFF' },
  cardContent: { paddingHorizontal: 18, paddingTop: 13, paddingBottom: 16 }, row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  cardTitle: { flex: 1, color: p.ink, fontSize: 22, fontWeight: '700', letterSpacing: -.4 },
  arrow: { width: 32, height: 32, borderRadius: 12, backgroundColor: p.primarySoft, alignItems: 'center', justifyContent: 'center' }, challengeArrow: { backgroundColor: '#F1ECFD' }, arrowText: { color: p.primaryDark, fontSize: 20 },
  description: { color: p.muted, fontSize: 12, lineHeight: 19, marginTop: 5 }, actionRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginTop: 13 }, action: { color: p.primaryDark, fontWeight: '700', fontSize: 12 }, modes: { color: '#7888A0', fontSize: 10, fontWeight: '600' }, encouragement: { color: '#8B9AAF', textAlign: 'center', fontSize: 11, lineHeight: 18 },
})
