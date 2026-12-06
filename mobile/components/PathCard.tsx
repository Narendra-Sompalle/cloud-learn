import { MotionPressable as Pressable, Reveal } from '@/components/Motion'
import { courseProgress } from '@/domain/course-progress'
import { StyleSheet, Text, View } from 'react-native'
import { CourseMark } from './CourseMark'
import type { CatalogPath } from '@/types/catalog'
import { pathHours, pathProvider, pathTitle, pathTopics, type LearnerProgress } from '@/services/api'

type Props = { path: CatalogPath; progress?: LearnerProgress; onPress: () => void; motionIndex?: number }

// Initialize styles before exporting the card; deferred press callbacks capture their values.
const styles = StyleSheet.create({
  courseStatus: { color: '#287FB8', fontSize: 11, fontWeight: '600', marginTop: 7 },
  card: { backgroundColor: '#FFFFFF', borderColor: '#E2E4EC', borderWidth: 1, borderRadius: 17, padding: 15, marginBottom: 12, shadowColor: '#18324F', shadowOpacity: 0.04, shadowRadius: 12, shadowOffset: { width: 0, height: 5 }, elevation: 2 },
  pressed: { opacity: 0.82, transform: [{ scale: 0.99 }] },
  topLine: { flexDirection: 'row', alignItems: 'center', gap: 13 },
  textBlock: { flex: 1, minWidth: 0, justifyContent: 'center' },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  level: { color: '#788398', backgroundColor: '#EFF2F8', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 7, fontSize: 10, fontWeight: '700', overflow: 'hidden' },
  title: { color: '#1D1B2F', fontSize: 16, lineHeight: 21, fontWeight: '800', flex: 1 },
  description: { color: '#788398', fontSize: 12, lineHeight: 17, marginTop: 4 },
  progressTrack: { height: 7, borderRadius: 5, backgroundColor: '#E3E5E8', overflow: 'hidden', marginTop: 13 },
  progressFill: { height: '100%', borderRadius: 5, backgroundColor: '#39A900' },
  footer: { borderTopColor: '#E2E4EC', borderTopWidth: 1, marginTop: 11, paddingTop: 10, flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 10 },
  meta: { color: '#788398', fontSize: 12, fontWeight: '600' },
  open: { color: '#2E95DF', fontSize: 13, fontWeight: '800', marginLeft: 'auto' },
})

export const PathCard = ({ path, onPress, progress, motionIndex = 0 }: Props) => {
  const cardStyle = styles.card
  const pressedStyle = styles.pressed
  const topicCount = path.topic_count ?? pathTopics(path).length
  const { completed, started, percent } = courseProgress(path, progress)
  return (
    <Reveal delay={Math.min(motionIndex, 4) * 36}><Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [cardStyle, pressed && pressedStyle]}>
      <View style={styles.topLine}>
        <CourseMark path={path} size={54} />
        <View style={styles.textBlock}>
          <View style={styles.titleRow}>
            <Text style={styles.title} numberOfLines={2}>{pathTitle(path)}</Text>
            {path.level ? <Text style={styles.level}>{path.level}</Text> : null}
          </View>
          {progress && started ? <Text style={[styles.courseStatus, completed && { color: '#21836C' }]}>{completed ? '✓ Completed' : `In progress · ${percent}%`}</Text> : null}
          {path.description ? <Text style={styles.description} numberOfLines={2}>{path.description}</Text> : null}
        </View>
      </View>
      {progress && started ? <View accessibilityLabel={`Course progress ${percent}%`} style={styles.progressTrack}><View style={[styles.progressFill, { width: `${Math.min(100, Math.max(0, percent))}%` }]} /></View> : null}
      <View style={styles.footer}>
        <Text style={styles.meta}>{topicCount} {topicCount === 1 ? 'topic' : 'topics'}</Text>
        {pathHours(path) > 0 ? <Text style={styles.meta}>{pathHours(path)} hours</Text> : null}
        <Text style={styles.open}>{progress && started ? 'View path' : 'Explore'}  ›</Text>
      </View>
    </Pressable></Reveal>
  )
}
