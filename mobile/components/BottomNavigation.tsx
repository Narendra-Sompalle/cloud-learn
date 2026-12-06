import { MotionPressable as Pressable, SelectionPop } from '@/components/Motion'
import { StyleSheet, Text, View } from 'react-native'
import { usePathname, useRouter } from 'expo-router'
import { SafeAreaView } from 'react-native-safe-area-context'
import { Icon } from './Icon'
import { useLearningNavigation } from '@/contexts/NavigationContext'
const items = [
  { label: 'Learn', href: '/learn', icon: 'book', matches: ['/', '/learn', '/path/'] },
  { label: 'Practice', href: '/practice', icon: 'code', matches: ['/practice', '/practice-tests', '/challenges'] },
  { label: 'Community', href: '/discussions', icon: 'chat', matches: ['/discussions', '/community', '/discussion/'] },
  { label: 'Leaderboard', href: '/leaderboard', icon: 'trophy', matches: ['/leaderboard'] },
  { label: 'Profile', href: '/profile', icon: 'user', matches: ['/profile', '/wallet', '/notifications', '/connections', '/learner/', '/help'] },
] as const
export function BottomNavigation() {
  const path = usePathname()
  const router = useRouter()
  const context = useLearningNavigation()
  if (context?.focused || /^\/(login|lesson|quiz|challenge|final-exam)(\/|$)/.test(path)) return null
  return <SafeAreaView edges={['bottom', 'left', 'right']} style={styles.safe}><View accessibilityRole="tablist" style={styles.row}>
    {items.map(item => { const selected = item.matches.some(match => match.endsWith('/') && match !== '/' ? path.startsWith(match) : path === match); return <Pressable key={item.href} accessibilityRole="tab" accessibilityLabel={item.label} accessibilityState={{ selected }} onPress={() => { if (path !== item.href) router.navigate(item.href) }} style={({ pressed }) => [styles.item, pressed && { opacity: .65 }]}><SelectionPop active={selected} testID={`tab-icon-${item.label.toLowerCase()}`} style={[styles.icon, selected && styles.selected]}><Icon name={item.icon} size={22} color={selected ? '#238FD7' : '#8490A4'}/></SelectionPop><Text style={[styles.label, selected && styles.labelSelected]}>{item.label}</Text></Pressable> })}
  </View></SafeAreaView>
}
const styles = StyleSheet.create({ safe: { backgroundColor: '#FFFFFF', borderTopWidth: 1, borderColor: '#E5E8F0' }, row: { flexDirection: 'row', width: '100%', maxWidth: 760, alignSelf: 'center', paddingHorizontal: 6, paddingTop: 5, paddingBottom: 4 }, item: { flex: 1, minHeight: 60, alignItems: 'center', justifyContent: 'center', gap: 3 }, icon: { width: 48, height: 31, alignItems: 'center', justifyContent: 'center', borderRadius: 16 }, selected: { backgroundColor: '#E8F4FD' }, label: { color: '#8490A4', fontSize: 10, lineHeight: 14, textAlign: 'center', fontWeight: '600' }, labelSelected: { color: '#238FD7', fontWeight: '800' } })
