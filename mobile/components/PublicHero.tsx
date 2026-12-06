import { MotionPressable as Pressable, Float, Reveal } from '@/components/Motion'
import { StyleSheet, Text, View } from 'react-native'
import { Icon } from './Icon'
import { LandingRobot } from './LandingRobot'

export function PublicHero({ onRegister, onExplore }: { onRegister: () => void; onExplore: () => void }) {
  return <Reveal style={styles.hero}>
    <Text style={styles.eyebrow}>FREE LEARNING FOR YOUR NEXT BIG STEP</Text>
    <Text style={styles.title}>Learn a skill. Build your <Text style={styles.blue}>next opportunity.</Text></Text>
    <Text style={styles.description}>Free cloud, coding, data and AI courses. Learn in small steps, practise as you go, and prepare for your next credential.</Text>
    <View style={styles.art} accessibilityRole="image" accessibilityLabel="A friendly robot helping with lessons and quizzes">
      <View style={styles.orbit} />
      <View style={styles.robot}><Float style={{ flex: 1 }}><LandingRobot /></Float></View>
      <View style={styles.bubble}><Text style={styles.bubbleText}>Hi! Ready to learn?  👋</Text></View>
    </View>
    <Pressable accessibilityRole="button" onPress={onRegister} style={({ pressed }) => [styles.primary, pressed && styles.pressed]}><Text style={styles.primaryText}>Create your free account</Text><Text style={styles.arrow}>→</Text></Pressable>
    <Pressable accessibilityRole="button" onPress={onExplore} style={({ pressed }) => [styles.secondary, pressed && styles.pressed]}><Text style={styles.secondaryText}>Explore all courses</Text><Icon name="book" size={20} color="#111217"/></Pressable>
    <View style={styles.benefits}>{([{ icon: 'book', text: 'Free guided learning' }, { icon: 'code', text: 'Lessons and practice' }, { icon: 'trophy', text: 'Track your progress' }] as const).map(benefit => <View key={benefit.text} style={styles.benefitItem}><Icon name={benefit.icon} size={17} color="#2795DF"/><Text style={styles.benefit}>{benefit.text}</Text></View>)}</View>
  </Reveal>
}
const styles = StyleSheet.create({
  hero: { paddingTop: 24, paddingBottom: 18 }, eyebrow: { color: '#17171D', fontWeight: '700', fontSize: 10, letterSpacing: 1.5, lineHeight: 17 },
  title: { color: '#111217', fontSize: 34, lineHeight: 40, fontWeight: '700', letterSpacing: -1.6, marginTop: 18 }, blue: { color: '#2795DF' },
  description: { color: '#56617A', fontSize: 15, lineHeight: 25, marginTop: 18 }, art: { width: '100%', aspectRatio: 1.8, marginVertical: 12, alignSelf: 'center', maxWidth: 480 }, robot: { flex: 1 },
  orbit: { position: 'absolute', top: '7%', left: '14%', width: '74%', aspectRatio: 1, borderRadius: 300, borderColor: '#CFDEF3', borderWidth: 1 },
  bubble: { position: 'absolute', top: 5, right: 0, backgroundColor: '#FFFFFF', paddingHorizontal: 15, paddingVertical: 13, borderRadius: 28 }, bubbleText: { color: '#111217', fontSize: 11, fontWeight: '800' },
  primary: { backgroundColor: '#24252B', borderRadius: 10, minHeight: 54, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 16 }, primaryText: { color: '#FFFFFF', fontWeight: '800', fontSize: 14 }, arrow: { color: '#FFFFFF', fontSize: 23 },
  secondary: { backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#D5DAE5', borderRadius: 10, minHeight: 54, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 14, marginTop: 11 }, secondaryText: { color: '#14151A', fontSize: 14, fontWeight: '800' }, book: { color: '#14151A', fontSize: 22 },
  benefitItem: { flexDirection: 'row', gap: 6, alignItems: 'center' },
  benefits: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 14, marginTop: 22 }, benefit: { color: '#343642', fontSize: 10 }, icon: { color: '#2795DF', fontSize: 16 }, pressed: { opacity: .8 },
})
