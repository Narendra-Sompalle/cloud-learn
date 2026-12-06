import { useCallback, useRef, useState } from 'react'
import { ActivityIndicator, BackHandler, FlatList, Image, Modal, RefreshControl, ScrollView, StatusBar, StyleSheet, Text, TextInput, View } from 'react-native'
import { useFocusEffect, useRouter } from 'expo-router'
import { SafeAreaView } from 'react-native-safe-area-context'
import { accountScoped } from '@/components/accountScoped'
import { AccountRequired } from '@/components/AccountRequired'
import { AssessmentHeader } from '@/components/AssessmentHeader'
import { Icon } from '@/components/Icon'
import { Reveal, MotionPressable as Pressable } from '@/components/Motion'
import { LoadState } from '@/components/SectionUI'
import { useAuth } from '@/contexts/AuthContext'
import { useFocusedLearning } from '@/contexts/NavigationContext'
import { useReducedMotion } from '@/hooks/useReducedMotion'
import { palette as p } from '@/theme/palette'
import { assetUrl, getLeaderboard, getLeaderboardCourses, type Leader, type Leaderboard, type LeaderboardCourse } from '@/services/api'

type Section = 'today' | 'total' | 'courses'
const sections = [{ id: 'today', label: 'Today' }, { id: 'total', label: 'Total' }, { id: 'courses', label: 'Course wise' }] as const
function LeaderboardScreen() {
  const { user, ready } = useAuth(), router = useRouter(), reduced = useReducedMotion()
  const [section, setSection] = useState<Section>('today')
  const [course, setCourse] = useState(''), [courses, setCourses] = useState<LeaderboardCourse[]>([])
  const [coursesReady, setCoursesReady] = useState(false), [coursesLoading, setCoursesLoading] = useState(false)
  const [courseError, setCourseError] = useState(''), [choosing, setChoosing] = useState(false), [query, setQuery] = useState('')
  const [revision, setRevision] = useState(0)
  const [data, setData] = useState<Leaderboard | null>(null), [loading, setLoading] = useState(true), [more, setMore] = useState(false), [error, setError] = useState('')
  const sequence = useRef(0), courseSequence = useRef(0), paging = useRef(false)
  const list = useRef<FlatList<Leader>>(null)
  useFocusedLearning(false)
  const period = section === 'today' ? 'daily' : 'overall'
  const allowed = ready && (section === 'today' || Boolean(user)) && (section !== 'courses' || coursesReady && Boolean(course))
  const loadCourses = useCallback(async () => {
    if (!user) return
    const ticket = ++courseSequence.current
    setCoursesLoading(true); setCoursesReady(false); setCourseError('')
    try {
      const items = await getLeaderboardCourses()
      if (ticket !== courseSequence.current) return
      setCourses(items); setCourse(current => items.some(item => item.id === current) ? current : items[0]?.id ?? ''); setCoursesReady(true)
    } catch (reason) { if (ticket === courseSequence.current) setCourseError(reason instanceof Error ? reason.message : 'Could not load your courses.') }
    finally { if (ticket === courseSequence.current) setCoursesLoading(false) }
  }, [user?.id])
  useFocusEffect(useCallback(() => {
    if (ready && user && section === 'courses') void loadCourses()
    return () => { courseSequence.current++ }
  }, [ready, user?.id, section === 'courses', loadCourses]))
  const load = useCallback(async (offset = 0) => {
    if (!allowed || offset && paging.current) return
    const ticket = ++sequence.current
    if (offset) { paging.current = true; setMore(true) }
    else { paging.current = false; setLoading(true); setMore(false); setData(null) }
    setError('')
    try {
      const result = await getLeaderboard(Boolean(user), period, offset, section === 'courses' ? course : undefined)
      if (ticket !== sequence.current) return
      if (!offset) setRevision(value => value + 1)
      setData(current => {
        if (!offset || !current) return result
        const existing = new Set(current.items.flatMap(item => item.profile_key ? [item.profile_key] : []))
        return { ...result, items: [...current.items, ...result.items.filter(item => !item.profile_key || !existing.has(item.profile_key))] }
      })
    } catch (reason) { if (ticket === sequence.current) setError(reason instanceof Error ? reason.message : 'Could not load the leaderboard.') }
    finally { if (ticket === sequence.current) { setLoading(false); setMore(false); paging.current = false } }
  }, [allowed, user?.id, period, section, course])
  useFocusEffect(useCallback(() => {
    setData(null); setError(''); setLoading(allowed); setMore(false); paging.current = false
    list.current?.scrollToOffset({ offset: 0, animated: false })
    if (allowed) void load()
    return () => { sequence.current++ }
  }, [allowed, load]))
  const back = useCallback(() => { if (choosing) setChoosing(false); else router.replace('/learn') }, [choosing, router])
  useFocusEffect(useCallback(() => { const subscription = BackHandler.addEventListener('hardwareBackPress', () => { back(); return true }); return () => subscription.remove() }, [back]))
  const changeSection = (value: Section) => {
    if (value === section) return
    sequence.current++; paging.current = false; setData(null); setError(''); setMore(false)
    if (value === 'courses') setCoursesReady(false)
    setSection(value)
  }
  const selectedCourse = courses.find(item => item.id === course)
  const metric = section === 'today' ? 'XP today' : data?.metric === 'available_balance' ? 'XP available' : 'XP earned'
  const visibleCourses = courses.filter(item => item.name.toLowerCase().includes(query.trim().toLowerCase()))
  const courseBlocked = section === 'courses' && Boolean(user) && !allowed
  return <SafeAreaView style={s.safe} edges={['top', 'left', 'right']}>
    <StatusBar barStyle="light-content"/>
    <AssessmentHeader rounded title="Leaderboard" centered backLabel="Back to Learn" onBack={back} action={<Pressable accessibilityRole="button" accessibilityLabel="Refresh leaderboard" disabled={!allowed || loading || more} onPress={() => void load()} style={[s.headerAction, (!allowed || loading || more) && s.disabled]}><Icon name="refresh" color="#FFFFFF" size={22}/></Pressable>}/>
    <View style={s.body}>
      <View accessibilityRole="tablist" style={s.tabs}>{sections.map(item => <Pressable key={item.id} accessibilityRole="tab" accessibilityLabel={item.label} accessibilityState={{ selected: section === item.id }} aria-selected={section === item.id} onPress={() => changeSection(item.id)} style={[s.tab, section === item.id && s.selectedTab]}><Text style={[s.tabText, section === item.id && s.selectedTabText]}>{item.label}</Text></Pressable>)}</View>
      {section !== 'today' && !user ? <AccountRequired><View/></AccountRequired> : <>
        {section === 'courses' ? <Pressable testID="leaderboard-course-picker" accessibilityRole="button" accessibilityLabel="Choose leaderboard course" disabled={!coursesReady || !courses.length} onPress={() => { setQuery(''); setChoosing(true) }} style={s.coursePicker}><View style={s.courseIcon}><Icon name="book" size={19} color={p.primary}/></View><View style={s.grow}><Text style={s.caption}>COURSE</Text><Text numberOfLines={2} style={s.courseName}>{selectedCourse?.name ?? 'Choose a course'}</Text></View><Text style={s.chevron}>⌄</Text></Pressable> : null}
        {courseBlocked ? <View style={s.blocked}>
          {coursesLoading ? <ActivityIndicator accessibilityLabel="Loading leaderboard courses" color={p.primary} style={{ margin: 24 }}/> : courseError ? <><Text accessibilityRole="alert" style={s.error}>{courseError}</Text><Pressable accessibilityRole="button" onPress={() => void loadCourses()} style={s.retry}><Text style={s.retryText}>Retry courses</Text></Pressable></> : coursesReady ? <View style={s.empty}><Icon name="book" size={30} color={p.primary}/><Text style={s.emptyTitle}>Join your course leaderboard</Text><Text style={s.copy}>Start a course to compare your progress with learners studying the same subject.</Text><Pressable accessibilityRole="button" onPress={() => router.replace('/learn')} style={s.retry}><Text style={s.retryText}>Explore courses</Text></Pressable></View> : null}
        </View> : <>
          <View style={s.listBar}><Text style={s.caption}>{section === 'today' ? 'TODAY' : section === 'total' ? 'ALL TIME' : 'COURSE · ALL TIME'}</Text><Text style={s.metric}>{loading ? 'XP' : metric.toUpperCase()}</Text></View>
          <Reveal replayKey={revision} testID="leaderboard-motion" style={{ flex: 1 }}><FlatList ref={list} testID="leaderboard-list" data={loading ? [] : data?.items ?? []} keyExtractor={(person, index) => person.profile_key || `${person.rank}-${person.display_name}-${index}`} initialNumToRender={14} contentContainerStyle={s.list} refreshControl={<RefreshControl refreshing={loading} onRefresh={() => void load()} tintColor={p.primary}/>} ListHeaderComponent={<LoadState loading={!ready || loading} error={!data ? error : ''} onRetry={() => void load()}/>} ListEmptyComponent={ready && !loading && !error ? <View style={s.empty}><Icon name="trophy" size={30} color={p.primary}/><Text style={s.emptyTitle}>No learners on this leaderboard yet</Text><Text style={s.copy}>{section === 'today' ? 'Earn XP today to get started.' : 'Keep learning. Progress will appear here.'}</Text></View> : undefined} renderItem={({ item: person }) => <View testID="leaderboard-row" accessible accessibilityLabel={`Rank ${person.rank}, ${person.display_name}${person.is_me ? ', you' : ''}, ${person.score ?? person.earned ?? 'unavailable'} ${metric}`} style={[s.row, person.is_me && s.me]}><View style={s.rankWrap}><Text style={[s.rank, person.rank <= 3 && s.topRank]}>{person.rank}</Text></View><Avatar name={person.display_name} url={person.avatar_url}/><View style={s.grow}><Text numberOfLines={1} style={[s.name, person.is_me && s.myName]}>{person.display_name}{person.is_me ? ' (you)' : ''}</Text>{person.level || person.match_label ? <Text numberOfLines={1} style={s.detail}>{[person.level, person.match_label].filter(Boolean).join(' · ')}</Text> : null}</View><Text style={s.xp}>{typeof (person.score ?? person.earned) === 'number' ? (person.score ?? person.earned).toLocaleString() : '—'}<Text style={s.xpUnit}> XP</Text></Text></View>} ListFooterComponent={data && (error || data.next_offset != null) ? <View style={s.pageFooter}>{error ? <Text accessibilityRole="alert" style={s.error}>{error}</Text> : null}{data.next_offset != null ? <Pressable accessibilityRole="button" disabled={more} onPress={() => void load(data.next_offset!)} style={[s.retry, more && s.disabled]}><Text style={s.retryText}>{more ? 'Loading…' : 'Load more learners'}</Text></Pressable> : null}</View> : undefined}/></Reveal>
        </>}
      </>}
      <View style={s.safeFooter}>{user && data && !loading && allowed ? <Reveal replayKey={revision}><View testID="leaderboard-my-rank" style={s.myRankRow}><View style={s.myRankIcon}><Icon name="trophy" color={p.primaryDark} size={23}/></View><View style={s.grow}><Text style={s.myRank}>{data.my_rank != null ? `Your rank: #${data.my_rank}` : 'Not ranked yet'}</Text><Text style={s.detail}>{section === 'today' ? 'Today' : selectedCourse && section === 'courses' ? selectedCourse.name : 'All time'}</Text></View><View style={s.myScore}><Text style={s.myScoreNumber}>{data.my_score != null ? data.my_score.toLocaleString() : '—'}</Text><Text style={s.detail}>{metric}</Text></View></View></Reveal> : null}</View>
    </View>
    <Modal visible={choosing} transparent animationType={reduced ? 'none' : 'fade'} onRequestClose={() => setChoosing(false)}>
      <View style={s.overlay}><View testID="leaderboard-course-dialog" accessibilityViewIsModal style={s.dialog}><Text accessibilityRole="header" style={s.dialogTitle}>Choose a course</Text><Text style={[s.copy, { textAlign: 'left', marginTop: 6 }]}>Your studying and completed courses.</Text>{courses.length > 5 ? <TextInput accessibilityLabel="Search leaderboard courses" value={query} onChangeText={setQuery} placeholder="Search your courses" style={s.courseSearch}/> : null}<ScrollView style={s.dialogList} contentContainerStyle={{ paddingVertical: 12 }}>{visibleCourses.map(item => <Pressable key={item.id} accessibilityRole="radio" accessibilityLabel={item.name} accessibilityState={{ checked: item.id === course }} aria-checked={item.id === course} onPress={() => { if (item.id !== course) { sequence.current++; setData(null); setCourse(item.id) } setChoosing(false) }} style={[s.courseOption, item.id === course && s.courseSelected]}><Icon name="book" color={p.primary} size={20}/><Text style={[s.courseName, s.grow]}>{item.name}</Text>{item.id === course ? <Text style={s.check}>✓</Text> : null}</Pressable>)}{!visibleCourses.length ? <Text style={s.copy}>No matching courses.</Text> : null}</ScrollView><Pressable accessibilityRole="button" onPress={() => setChoosing(false)} style={s.retry}><Text style={s.retryText}>Cancel</Text></Pressable></View></View>
    </Modal>
  </SafeAreaView>
}
function Avatar({ name, url }: { name: string; url?: string | null }) {
  const uri = assetUrl(url), [failed, setFailed] = useState<string>()
  return <View style={s.avatar}>{uri && failed !== uri ? <Image accessibilityLabel={`${name}'s avatar`} source={{ uri }} style={StyleSheet.absoluteFill} onError={() => setFailed(uri)}/> : <Text style={s.initial}>{name.trim().slice(0, 1).toUpperCase() || '?'}</Text>}</View>
}
const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: p.primary }, body: { flex: 1, backgroundColor: p.background }, grow: { flex: 1, minWidth: 0 }, disabled: { opacity: .5 }, headerAction: { width: 44, height: 44, borderRadius: 22, backgroundColor: '#FFFFFF30', alignItems: 'center', justifyContent: 'center' },
  tabs: { flexDirection: 'row', backgroundColor: '#E8EFF7', borderRadius: 15, padding: 4, marginHorizontal: 12, marginTop: 8, marginBottom: 6 }, tab: { flex: 1, minHeight: 40, paddingHorizontal: 5, paddingVertical: 10, alignItems: 'center', justifyContent: 'center', borderRadius: 11 }, selectedTab: { backgroundColor: '#FFFFFF' }, tabText: { color: p.muted, fontSize: 13, fontWeight: '700' }, selectedTabText: { color: p.primaryDark },
  coursePicker: { flexDirection: 'row', gap: 11, alignItems: 'center', paddingHorizontal: 16, paddingVertical: 9, minHeight: 64, borderWidth: 1, borderColor: p.border, borderRadius: 16, backgroundColor: '#FFFFFF', marginHorizontal: 12, marginBottom: 6 }, courseIcon: { width: 36, height: 36, borderRadius: 12, backgroundColor: p.primarySoft, alignItems: 'center', justifyContent: 'center' }, caption: { color: '#6A8095', fontSize: 10, lineHeight: 15, fontWeight: '700', letterSpacing: .5 }, courseName: { color: p.ink, fontSize: 14, lineHeight: 20, fontWeight: '600' }, chevron: { color: p.primary, fontSize: 23 },
  listBar: { minHeight: 36, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, backgroundColor: p.background }, metric: { color: p.muted, fontSize: 9, fontWeight: '600' }, list: { flexGrow: 1, paddingTop: 4, paddingBottom: 8 }, row: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 62, paddingVertical: 9, paddingLeft: 8, paddingRight: 12, borderWidth: 1, borderColor: p.border, borderRadius: 16, marginHorizontal: 12, marginBottom: 6, backgroundColor: '#FFFFFF' }, me: { backgroundColor: p.primarySoft, borderColor: '#80BCE8' }, rankWrap: { minWidth: 23, alignItems: 'center' }, rank: { color: p.muted, fontSize: 13, fontWeight: '700' }, topRank: { color: p.primaryDark }, avatar: { width: 40, height: 40, borderRadius: 20, backgroundColor: '#E8EEF8', overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }, initial: { color: p.primary, fontSize: 17, fontWeight: '800' }, name: { color: p.ink, fontSize: 14, lineHeight: 20, fontWeight: '500' }, myName: { fontWeight: '700' }, detail: { color: p.muted, fontSize: 10, lineHeight: 16 }, xp: { color: p.primaryDark, fontSize: 13, fontWeight: '700' }, xpUnit: { color: p.muted, fontSize: 9, fontWeight: '500' },
  safeFooter: { backgroundColor: p.background, paddingHorizontal: 12, paddingVertical: 6 }, myRankRow: { minHeight: 62, paddingHorizontal: 14, paddingVertical: 10, flexDirection: 'row', gap: 11, alignItems: 'center', backgroundColor: p.primarySoft, borderWidth: 1, borderRadius: 18, borderColor: '#CCE2F4' }, myRankIcon: { width: 36, height: 36, borderRadius: 12, backgroundColor: '#D9EBFB', alignItems: 'center', justifyContent: 'center' }, myRank: { color: p.ink, fontSize: 14, fontWeight: '700' }, myScore: { alignItems: 'flex-end' }, myScoreNumber: { color: p.primaryDark, fontSize: 18, fontWeight: '800' },
  blocked: { flex: 1 }, empty: { paddingHorizontal: 24, paddingVertical: 36, alignItems: 'center', gap: 12 }, emptyTitle: { color: p.ink, fontSize: 17, fontWeight: '700', textAlign: 'center' }, copy: { color: p.muted, fontSize: 12, lineHeight: 20, textAlign: 'center' }, error: { color: p.danger, fontSize: 12, lineHeight: 20, margin: 16 }, pageFooter: { padding: 14 }, retry: { minHeight: 44, borderRadius: 12, paddingVertical: 12, paddingHorizontal: 18, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: p.border, backgroundColor: '#FFFFFF' }, retryText: { color: p.primaryDark, fontSize: 13, fontWeight: '700' },
  overlay: { flex: 1, backgroundColor: '#182B4666', padding: 20, alignItems: 'center', justifyContent: 'center' }, dialog: { width: '100%', maxWidth: 460, maxHeight: '85%', backgroundColor: '#FFFFFF', padding: 20, borderRadius: 22 }, dialogTitle: { color: p.ink, fontSize: 20, fontWeight: '700' }, dialogList: { flexGrow: 0, marginVertical: 12 }, courseSearch: { marginTop: 14, borderWidth: 1, borderColor: p.border, borderRadius: 12, padding: 12, color: p.ink }, courseOption: { minHeight: 62, flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, borderColor: p.border, borderRadius: 13, padding: 12, marginBottom: 9 }, courseSelected: { backgroundColor: p.primarySoft, borderColor: p.primary }, check: { color: p.primaryDark, fontWeight: '700' },
})
export default accountScoped(LeaderboardScreen)
