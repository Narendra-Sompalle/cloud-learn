import { useCallback, useMemo, useRef, useState } from 'react'
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native'
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router'
import { SafeAreaView } from 'react-native-safe-area-context'
import { accountScoped } from '@/components/accountScoped'
import { CourseMark } from '@/components/CourseMark'
import { MotionPressable as Pressable } from '@/components/Motion'
import { LearningRoad } from '@/components/LearningRoad'
import { ApiError, getCatalog, getLearnerCatalog, getProgress, pathProvider, pathTitle, pathTopics, setActivePath, type LearnerProgress } from '@/services/api'
import type { CatalogPath } from '@/types/catalog'
import { useAuth } from '@/contexts/AuthContext'

function PathDetailsScreen() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const { user } = useAuth()
  const [path, setPath] = useState<CatalogPath | null>(null)
  const [progress, setProgress] = useState<LearnerProgress | null>(null)
  const [error, setError] = useState('')
  const [working, setWorking] = useState(false)
  const loadedPath = useRef(id)

  useFocusEffect(useCallback(() => {
    let active = true
    setError('')
    // Keep the previous server snapshot on return from a lesson so the roadmap
    // can animate a newly unlocked stop when fresh progress arrives.
    if (loadedPath.current !== id) { setPath(null); setProgress(null); loadedPath.current = id }
    void (user ? getLearnerCatalog() : getCatalog()).then(paths => {
      if (active) { const found = paths.find(item => item.id === id) ?? null; setPath(found); if (!found) setError('This learning path is no longer available.') }
      if (active && user) void getProgress(user.learner_id).then(value => { if (active) setProgress(value) }).catch(reason => { if (active) setError(reason instanceof ApiError ? reason.message : 'Could not load your learning progress.') })
    }).catch(reason => {
      if (active) setError(reason instanceof ApiError ? reason.message : 'Could not load this learning path.')
    })
    return () => { active = false }
  }, [id, user]))

  const unlockedTopicIds = useMemo(() => {
    if (!path) return new Set<string>()
    const unlocked = new Set<string>()
    for (const topic of pathTopics(path)) {
      unlocked.add(topic.id)
      if (topic.is_required !== false && progress?.topic_status[`${path.id}:${topic.id}`] !== 'mastered') break
    }
    return unlocked
  }, [path, progress])

  const openTopic = async (topicId: string) => {
    if (!path || !user || !progress || working || !unlockedTopicIds.has(topicId)) return
    setWorking(true)
    try {
      if (progress?.active_path_id !== path.id) await setActivePath(user.learner_id, path.id)
      router.push({ pathname: '/lesson/[pathId]/[topicId]', params: { pathId: path.id, topicId } })
    } catch (reason) {
      setError(reason instanceof ApiError ? reason.message : 'Could not open this lesson.')
    } finally { setWorking(false) }
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      <ScrollView testID="learning-path-scroll" contentContainerStyle={styles.content}>
        <View testID="learning-path-header" style={styles.topBar}>
          <Pressable accessibilityRole="button" accessibilityLabel="All learning paths" onPress={() => router.replace('/learn')} style={styles.back}><Text style={styles.backArrow}>‹</Text></Pressable>
          {path ? <CourseMark path={path} size={32}/> : null}
          <View style={styles.topCopy}>{path ? <Text style={styles.provider}>{pathProvider(path)}</Text> : null}<Text accessibilityRole="header" numberOfLines={2} style={styles.topTitle}>{path ? pathTitle(path) : 'Learning path'}</Text></View>
        </View>
        {!path && !error ? <View style={styles.loading}><ActivityIndicator color="#2E95DF" /><Text style={styles.muted}>Loading path…</Text></View> : null}
        {error ? <View style={styles.card}><Text style={styles.title}>Could not open this path</Text><Text style={styles.muted}>{error}</Text></View> : null}
        {path ? <>
          {user ? progress ? <LearningRoad key={path.id} pathId={path.id} topics={pathTopics(path)} topicStatus={progress.topic_status} unlockedIds={unlockedTopicIds} onTopic={topicId => void openTopic(topicId)} /> : !error ? <View style={styles.loading}><ActivityIndicator color="#2E95DF"/><Text style={styles.muted}>Loading your learning path…</Text></View> : null : <Text style={styles.section}>Course overview</Text>}
          {pathTopics(path).length === 0 ? <View style={styles.note}><Text style={styles.noteText}>{user ? 'Lessons have not been published for this course yet.' : 'Sign in to see the course outline and start learning.'}</Text>{!user ? <Pressable accessibilityRole="button" onPress={() => router.push('/login')} style={styles.startButton}><Text style={styles.startButtonText}>Sign in to learn</Text></Pressable> : null}</View> : null}
        </> : null}
      </ScrollView>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#F7F9FC' }, content: { flexGrow: 1, paddingHorizontal: 16, paddingBottom: 16 },
  topBar: { flexDirection: 'row', alignItems: 'center', paddingVertical: 12, gap: 10 }, back: { width: 44, height: 44, justifyContent: 'center', alignItems: 'center', backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E5EAF2', borderRadius: 14 }, backArrow: { color: '#52647D', fontSize: 31, lineHeight: 33 }, topCopy: { flex: 1, minWidth: 0 }, topTitle: { color: '#202A3D', fontSize: 18, lineHeight: 24, fontWeight: '700', letterSpacing: -.3 }, provider: { color: '#6B8CAA', fontSize: 10, fontWeight: '600', marginBottom: 3 }, title: { color: '#202A3D', fontSize: 22, lineHeight: 29, fontWeight: '700', letterSpacing: -.5 },
  startButton: { backgroundColor: '#2E95DF', borderBottomWidth: 3, borderColor: '#2380BE', borderRadius: 15, minHeight: 50, paddingHorizontal: 12, paddingVertical: 13, alignItems: 'center', justifyContent: 'center', marginTop: 18 }, startButtonText: { color: '#FFFFFF', fontSize: 14, fontWeight: '700', textAlign: 'center' }, section: { color: '#27374C', fontSize: 17, fontWeight: '600', marginTop: 26, marginBottom: 12 }, note: { backgroundColor: '#FFFFFF', borderColor: '#E2EAF4', borderWidth: 1, borderRadius: 20, padding: 18, marginTop: 24 }, noteText: { color: '#7A8A9F', fontSize: 12, lineHeight: 20 }, loading: { flexDirection: 'row', gap: 10, alignItems: 'center', padding: 20 }, muted: { color: '#788398', fontSize: 13, marginTop: 8, lineHeight: 19 }, card: { backgroundColor: '#FFFFFF', borderRadius: 16, padding: 18 },
})
export default accountScoped(PathDetailsScreen)
