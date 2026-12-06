import { MotionPressable as Pressable } from '@/components/Motion'
import { courseProgress } from '@/domain/course-progress'
import { accountScoped } from '@/components/accountScoped'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ActivityIndicator, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native'
import { useFocusEffect, useRouter } from 'expo-router'
import { SafeAreaView } from 'react-native-safe-area-context'
import { PathCard } from '@/components/PathCard'
import { MobileHeader } from '@/components/MobileHeader'
import { PublicHero } from '@/components/PublicHero'
import { LearningHome } from '@/components/LearningHome'
import { ApiError, getCatalog, getLearnerCatalog, getProgress, pathProvider, pathTitle, type LearnerProgress } from '@/services/api'
import type { CatalogPath } from '@/types/catalog'
import { useLearner } from '@/contexts/LearnerContext'
import { useAuth } from '@/contexts/AuthContext'

function CatalogScreen({ learnOnly = false }: { learnOnly?: boolean } = {}) {
  const router = useRouter()
  const account = useLearner()
  const { user, ready, sessionError, refreshSession } = useAuth()
  const [view, setView] = useState<'learning' | 'courses'>('learning')
  const generation = useRef(0)
  const [paths, setPaths] = useState<CatalogPath[]>([])
  const [progress, setProgress] = useState<LearnerProgress | null>(null)
  const [progressError, setProgressError] = useState('')
  const [courseFilter, setCourseFilter] = useState<'all' | 'progress' | 'completed'>('all')
  const [search, setSearch] = useState('')
  const [providerFilter, setProviderFilter] = useState('All providers')
  const [levelFilter, setLevelFilter] = useState('All levels')
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState('')

  const load = useCallback(async (pull = false) => {
    const ticket = ++generation.current
    pull ? setRefreshing(true) : setLoading(true)
    if (pull) void account?.refresh()
    setError('')
    try {
      const nextPaths = user ? await getLearnerCatalog() : await getCatalog()
      if (ticket !== generation.current) return
      setPaths(nextPaths)
      if (user) {
        try {
          const nextProgress = await getProgress(user.learner_id)
          if (ticket !== generation.current) return
          setProgress(nextProgress); setProgressError('')
        } catch (reason) {
          if (ticket === generation.current) setProgressError(reason instanceof Error ? reason.message : 'Course progress could not refresh.')
        }
      } else { setProgress(null); setProgressError('') }

    } catch (reason) {
      if (ticket !== generation.current) return
      setError(reason instanceof ApiError ? reason.message : 'Could not load learning paths.')
    } finally {
      if (ticket === generation.current) { setLoading(false); setRefreshing(false) }
    }
  }, [user, account?.refresh])

  useFocusEffect(useCallback(() => { if (ready) void load(); return () => { generation.current++ } }, [load, ready]))

  const providers = useMemo(() => ['All providers', ...new Set(paths.map(pathProvider).filter(Boolean).sort((a, b) => a.localeCompare(b)))], [paths])
  const levels = useMemo(() => ['All levels', ...new Set(paths.map(path => path.level?.trim() ?? '').filter(Boolean).sort((a, b) => a.localeCompare(b)))], [paths])
  useEffect(() => { if (!providers.includes(providerFilter)) setProviderFilter('All providers'); if (!levels.includes(levelFilter)) setLevelFilter('All levels') }, [providers, levels, providerFilter, levelFilter])
  const visiblePaths = useMemo(() => {
    const term = search.trim().toLocaleLowerCase()
    return paths.filter(path => {
      const matchesSearch = !term || `${pathTitle(path)} ${pathProvider(path)} ${path.description ?? ''}`.toLocaleLowerCase().includes(term)
      const matchesProvider = providerFilter === 'All providers' || pathProvider(path) === providerFilter
      const matchesLevel = levelFilter === 'All levels' || path.level === levelFilter
      const state = courseProgress(path, progress)
      const matchesStatus = courseFilter === 'all' ? true : courseFilter === 'completed' ? state.completed : state.started && !state.completed
      return matchesSearch && matchesProvider && matchesLevel && matchesStatus
    })
  }, [paths, search, providerFilter, levelFilter, courseFilter, progress])

  const showCourses = !user || view === 'courses'
  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      <View style={styles.fixedHeader}><MobileHeader active="learn"/>{user ? <View accessibilityRole="tablist" style={styles.pageTabs}>{(['learning', 'courses'] as const).map(item => <Pressable key={item} accessibilityRole="tab" accessibilityState={{ selected: view === item }} onPress={() => setView(item)} style={[styles.pageTab, view === item && styles.pageTabActive]}><Text style={[styles.pageTabText, view === item && styles.pageTabTextActive]}>{item === 'learning' ? 'My learning' : 'Courses'}</Text></Pressable>)}</View> : null}</View>
      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void load(true)} tintColor="#2E95DF" />}
      >
        {ready && sessionError ? <View style={styles.sessionWarning}>
          <Text accessibilityRole="alert" style={styles.sessionWarningText}>Account sync is unavailable. Showing public learning data until your session can be verified. {sessionError}</Text>
          <Pressable accessibilityRole="button" onPress={() => void refreshSession()} style={styles.sessionRetry}><Text style={styles.sessionRetryText}>Retry account</Text></Pressable>
        </View> : null}
        {!user && !learnOnly ? <PublicHero onRegister={() => router.push('/login?mode=signup')} onExplore={() => router.push('/learn')} /> : null}
        {!showCourses && user && progress && !loading && !error ? <LearningHome paths={paths} progress={progress} name={account?.profile?.display_name || user.display_name || undefined} wallet={account?.wallet} onRewards={() => router.push('/wallet')} onContinue={path => router.push({ pathname: '/path/[id]', params: { id: path.id } })} onPath={id => router.push({ pathname: '/path/[id]', params: { id } })} onBrowse={() => setView('courses')} /> : null}
        {!showCourses && user && !progress && !loading && !error ? <View style={styles.messageCard}><Text style={styles.messageTitle}>Your learning progress is unavailable</Text><Text style={styles.messageText}>Pull down to refresh, or browse courses while we reconnect.</Text><Pressable accessibilityRole="button" onPress={() => setView('courses')} style={styles.retry}><Text style={styles.retryText}>Browse courses</Text></Pressable></View> : null}
        {user && progressError ? <Text accessibilityRole="alert" style={styles.syncNotice}>Some learning data could not be refreshed. Pull down to retry. {progressError}</Text> : null}
        {showCourses ? <>
        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>Explore All Courses</Text>
          <Pressable accessibilityRole="button" accessibilityLabel="Refresh paths" onPress={() => void load(true)} style={styles.refreshButton}><Text style={styles.refreshLabel}>↻</Text></Pressable>
        </View>
        <Text style={styles.sectionSub}>Choose a certification path and build your skills one lesson at a time.</Text>
        {user && progress && (courseFilter !== 'all' || paths.some(path => courseProgress(path, progress).started)) ? <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterRow}>{(['all', 'progress', 'completed'] as const).map(value => <Pressable key={value} accessibilityRole="button" accessibilityState={{ selected: courseFilter === value }} onPress={() => setCourseFilter(value)} style={[styles.filterChip, courseFilter === value && styles.filterChipSelected]}><Text style={[styles.filterText, courseFilter === value && styles.filterTextSelected]}>{value === 'all' ? 'All courses' : value === 'progress' ? 'In progress' : 'Completed'}</Text></Pressable>)}</ScrollView> : null}
        <View style={styles.filters}>
        <TextInput
          accessibilityLabel="Search learning paths"
          placeholder="Search paths or providers"
          placeholderTextColor="#8996A8"
          value={search}
          onChangeText={setSearch}
          style={styles.search}
          returnKeyType="search"
        />
        {paths.length > 0 ? <>
          {providers.length > 2 ? <><Text style={styles.filterLabel}>PROVIDER</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterRow}>
            {providers.map(provider => <Pressable key={provider} accessibilityRole="button" accessibilityLabel={`Filter by provider ${provider}`} accessibilityState={{ selected: providerFilter === provider }} onPress={() => setProviderFilter(provider)} style={[styles.filterChip, providerFilter === provider && styles.filterChipSelected]}><Text style={[styles.filterText, providerFilter === provider && styles.filterTextSelected]}>{provider}</Text></Pressable>)}
          </ScrollView>
          </> : null}
          {levels.length > 2 ? <><Text style={styles.filterLabel}>LEVEL</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterRow}>
            {levels.map(level => <Pressable key={level} accessibilityRole="button" accessibilityLabel={`Filter by level ${level}`} accessibilityState={{ selected: levelFilter === level }} onPress={() => setLevelFilter(level)} style={[styles.filterChip, levelFilter === level && styles.filterChipSelected]}><Text style={[styles.filterText, levelFilter === level && styles.filterTextSelected]}>{level}</Text></Pressable>)}
          </ScrollView></> : null}
        </> : null}

        </View>
        </> : null}
        {!ready || loading ? <View style={styles.state}><ActivityIndicator color="#2E95DF" /><Text style={styles.stateText}>{ready ? 'Loading paths…' : 'Checking your account…'}</Text></View> : null}
        {!loading && error ? (
          <View style={styles.messageCard}>
            <Text style={styles.messageTitle}>Can’t connect right now</Text>
            <Text style={styles.messageText}>{error}</Text>
            <Pressable accessibilityRole="button" onPress={() => void load()} style={styles.retry}><Text style={styles.retryText}>Try again</Text></Pressable>
          </View>
        ) : null}
        {showCourses && !loading && !error && visiblePaths.map((path, index) => (
          <PathCard motionIndex={index} key={path.id} path={path} progress={progress ?? undefined} onPress={() => router.push({ pathname: '/path/[id]', params: { id: path.id } })} />
        ))}
        {showCourses && !loading && !error && !visiblePaths.length ? (
          <View style={styles.messageCard}><Text style={styles.messageTitle}>{paths.length ? 'No matching paths' : 'No paths published yet'}</Text><Text style={styles.messageText}>{paths.length ? 'Try another search, provider, or course status.' : 'Published learning paths will appear here.'}</Text></View>
        ) : null}
        <Text style={styles.footer}>{user ? 'Your progress is saved to your Cloud Learning account.' : 'Free guided learning. Lessons and practice. Track your progress.'}</Text>
      </ScrollView>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  navigation: { gap: 22, borderBottomWidth: 1, borderColor: '#E2E4EC', marginBottom: 6 },
  navItem: { paddingVertical: 14, minHeight: 48 }, navText: { color: '#56617A', fontSize: 13, fontWeight: '700' },
  navActive: { paddingVertical: 14, borderBottomWidth: 3, borderColor: '#2E95DF' }, navActiveText: { color: '#1D1B2F', fontSize: 13, fontWeight: '800' },
  filters: { padding: 12, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E2E4EC', borderRadius: 12, marginBottom: 16 },
  roadmaps: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 20, padding: 16, backgroundColor: '#EAF4FD', borderRadius: 17 }, roadmapTitle: { color: '#306F9C', fontSize: 14, fontWeight: '600' }, roadmapCopy: { color: '#6C8BA4', fontSize: 11, lineHeight: 17, marginTop: 4 }, roadmapArrow: { color: '#388DC8', fontSize: 25 },
  fixedHeader: { paddingHorizontal: 20, backgroundColor: '#FFFFFF', borderBottomWidth: 1, borderColor: '#E2E4EC', width: '100%', maxWidth: 760, alignSelf: 'center' },
  pageTabs: { flexDirection: 'row', gap: 24 }, pageTab: { minHeight: 46, paddingHorizontal: 4, alignItems: 'center', justifyContent: 'center', borderBottomWidth: 3, borderColor: 'transparent' }, pageTabActive: { borderColor: '#2E95DF' }, pageTabText: { color: '#788398', fontSize: 15, fontWeight: '800' }, pageTabTextActive: { color: '#1D78BD' },
  safe: { flex: 1, backgroundColor: '#F7F9FC' },
  content: { paddingHorizontal: 20, paddingBottom: 36, width: '100%', maxWidth: 760, alignSelf: 'center' },
  brandRow: { flexDirection: 'row', alignItems: 'center', gap: 9, paddingVertical: 16 },
  accountButton: { marginLeft: 'auto', backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#2E95DF', paddingHorizontal: 13, minHeight: 42, justifyContent: 'center', borderRadius: 12 },
  accountLabel: { color: '#2E95DF', fontSize: 12, fontWeight: '800' },
  sessionWarning: { backgroundColor: '#FFF3DC', borderColor: '#F2D7A4', borderWidth: 1, borderRadius: 14, padding: 13, marginBottom: 14 },
  sessionWarningText: { color: '#805814', fontSize: 12, lineHeight: 18 },
  sessionRetry: { alignSelf: 'flex-start', paddingVertical: 8 },
  sessionRetryText: { color: '#805814', fontSize: 12, fontWeight: '700' },
  sectionHeader: { marginTop: 24, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 13 },
  sectionTitle: { color: '#1D1B2F', fontSize: 24, fontWeight: '800', letterSpacing: -.5, flexShrink: 1 },
  sectionSub: { color: '#788398', fontSize: 13, lineHeight: 20, marginBottom: 16 },
  refreshButton: { width: 42, height: 42, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#D5DAE5', borderRadius: 9 },
  refreshLabel: { color: '#1D1B2F', fontSize: 24 },
  search: { backgroundColor: 'white', color: '#1D1B2F', borderWidth: 1, borderColor: '#E2E4EC', borderRadius: 14, paddingHorizontal: 15, paddingVertical: 13, fontSize: 14, marginBottom: 14 },
  filterLabel: { color: '#8492A6', fontSize: 9, fontWeight: '700', letterSpacing: 1.1, marginTop: 3, marginBottom: 7 },
  filterRow: { flexDirection: 'row', gap: 7, paddingBottom: 10 },
  filterChip: { backgroundColor: 'white', borderColor: '#E2E4EC', borderWidth: 1, paddingHorizontal: 11, paddingVertical: 8, borderRadius: 20 },
  filterChipSelected: { backgroundColor: '#E8EEF8', borderColor: '#C7D2FA' },
  filterText: { color: '#788398', fontSize: 11, fontWeight: '700' },
  filterTextSelected: { color: '#1D78BD' },
  state: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, padding: 30 },
  stateText: { color: '#788398', fontSize: 14 },
  messageCard: { padding: 20, backgroundColor: 'white', borderRadius: 18, borderColor: '#E2E4EC', borderWidth: 1, marginTop: 4 },
  messageTitle: { color: '#1D1B2F', fontWeight: '800', fontSize: 16 },
  messageText: { color: '#788398', fontSize: 13, lineHeight: 19, marginTop: 6 },
  retry: { alignSelf: 'flex-start', marginTop: 14, paddingHorizontal: 14, paddingVertical: 10, backgroundColor: '#2E95DF', borderRadius: 12 },
  retryText: { color: 'white', fontWeight: '800', fontSize: 13 },
  footer: { color: '#8996A8', textAlign: 'center', fontSize: 11, lineHeight: 17, marginTop: 12, paddingHorizontal: 20 },
  syncNotice: { color: '#A36B19', fontSize: 11, lineHeight: 17, backgroundColor: '#FFF3DC', borderRadius: 10, padding: 10, marginTop: 12 },
})

export default accountScoped<{ learnOnly?: boolean }>(CatalogScreen)
