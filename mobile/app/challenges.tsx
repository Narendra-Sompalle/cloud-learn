import { useCallback, useEffect, useRef, useState } from 'react'
import { ActivityIndicator, AppState, BackHandler, FlatList, Keyboard, KeyboardAvoidingView, Modal, Platform, RefreshControl, ScrollView, StatusBar, StyleSheet, Text, TextInput, View } from 'react-native'
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router'
import { SafeAreaView } from 'react-native-safe-area-context'
import { AccountRequired } from '@/components/AccountRequired'
import { accountScoped } from '@/components/accountScoped'
import { Icon } from '@/components/Icon'
import { Reveal, MotionPressable as Pressable } from '@/components/Motion'
import { ChallengeAction, ChallengeAvatar, ChallengeEmpty, ChallengeHeader, Matchup, c } from '@/components/challenges/ChallengeUI'
import { useAuth } from '@/contexts/AuthContext'
import { useLearner } from '@/contexts/LearnerContext'
import { useReducedMotion } from '@/hooks/useReducedMotion'
import { sharedChallengeCourses, challengeStudyStatus } from '@/domain/challenge-course'
import { useFocusedLearning } from '@/contexts/NavigationContext'
import { palette as p } from '@/theme/palette'
import { challengesApi, challengeRequestId, type Challenge, type SharedChallengeCourse, type ChallengeMode, type ChallengePerson, type ChallengeRecommendations } from '@/services/challenges'

type Stage = 'opponents' | 'matchup' | 'history'
function ChallengesScreen() {
  const { user } = useAuth(), account = useLearner(), router = useRouter()
  const params = useLocalSearchParams<{ mode?: string }>()
  const [mode, setMode] = useState<ChallengeMode>(params.mode === 'live' ? 'live' : 'quiz')
  const [stage, setStage] = useState<Stage>('opponents')
  const [course, setCourse] = useState<SharedChallengeCourse | null>(null)
  const [choosing, setChoosing] = useState<ChallengePerson | null>(null), [chosenCourseId, setChosenCourseId] = useState('')
  const reduced = useReducedMotion()
  const [peopleRevision, setPeopleRevision] = useState(0)
  const [people, setPeople] = useState<ChallengeRecommendations | null>(null), [selected, setSelected] = useState<ChallengePerson | null>(null)
  const [history, setHistory] = useState<Challenge[]>([]), [next, setNext] = useState<number | null>(null)
  const [searchOpen, setSearchOpen] = useState(false)
  const [query, setQuery] = useState(''), [search, setSearch] = useState(''), [limit, setLimit] = useState(100)
  const [loading, setLoading] = useState(false), [finding, setFinding] = useState(false), [busy, setBusy] = useState(false)
  const [error, setError] = useState(''), [peopleError, setPeopleError] = useState(''), [startError, setStartError] = useState('')
  const generation = useRef(0), peopleGeneration = useRef(0), creating = useRef(false)
  const requestKey = useRef<{ key: string; id: string } | null>(null)
  useFocusedLearning(true)
  useEffect(() => { const timer = setTimeout(() => setSearch(query.trim()), 300); return () => clearTimeout(timer) }, [query])
  const load = useCallback(async (offset = 0) => {
    if (!user) return
    const ticket = ++generation.current; setLoading(true); setError('')
    try {
      const rows = mode === 'quiz' ? await challengesApi.history('all', offset) : []
      if (ticket !== generation.current) return
      setHistory(old => offset ? [...old, ...rows.filter(row => !old.some(existing => existing.id === row.id))] : rows); setNext(rows.length === 50 ? offset + 50 : null)
    } catch (reason) { if (ticket === generation.current) setError(reason instanceof Error ? reason.message : 'Could not refresh challenge history.') }
    finally { if (ticket === generation.current) setLoading(false) }

  }, [user?.id, mode])
  useFocusEffect(useCallback(() => { void load(); return () => { generation.current++ } }, [load]))
  const findPeople = useCallback(async (background = false) => {
    if (!user) return
    const ticket = ++peopleGeneration.current
    if (!background) setFinding(true)
    try {
      if (mode === 'live') await challengesApi.presence()
      const result = await challengesApi.recommendations(mode, '', search, mode === 'live' ? 48 : limit)
      if (ticket === peopleGeneration.current) { setPeople(result); setPeopleError(''); if (!background) setPeopleRevision(value => value + 1) }
    } catch (reason) { if (ticket === peopleGeneration.current) setPeopleError(reason instanceof Error ? reason.message : 'Could not find opponents. Try again.') }
    finally { if (ticket === peopleGeneration.current) setFinding(false) }
  }, [user?.id, mode, search, limit])
  useFocusEffect(useCallback(() => {
    if (stage !== 'opponents' || choosing) return
    void findPeople()
    const timer = mode === 'live' ? setInterval(() => { if (AppState.currentState === 'active') void findPeople(true) }, 15000) : undefined
    const subscription = AppState.addEventListener('change', state => { if (state === 'active') void findPeople(true) })
    return () => { peopleGeneration.current++; if (timer) clearInterval(timer); subscription.remove() }
  }, [stage, Boolean(choosing), findPeople]))
  const back = useCallback(() => {
    if (creating.current) return
    setStartError('')
    if (stage === 'opponents' && searchOpen) { setSearchOpen(false); setQuery(''); setSearch(''); Keyboard.dismiss() }
    else if (stage === 'matchup') { setSelected(null); setStage('opponents') }
    else if (stage === 'history') setStage('opponents')
    else router.replace('/practice')
  }, [stage, searchOpen, router])
  useFocusEffect(useCallback(() => { const subscription = BackHandler.addEventListener('hardwareBackPress', () => { back(); return true }); return () => subscription.remove() }, [stage, back]))
  const changeMode = (value: ChallengeMode) => {
    if (value === mode) return
    generation.current++; peopleGeneration.current++; setMode(value); setCourse(null); setSelected(null); setPeople(null); setHistory([]); setChoosing(null); setChosenCourseId(''); setQuery(''); setSearch(''); setSearchOpen(false); setLimit(100); setStartError('')
  }
  const pickPerson = (person: ChallengePerson) => { Keyboard.dismiss(); setChoosing(person); setChosenCourseId(''); setStartError('') }
  const confirmCourse = () => {
    if (!choosing) return
    const shared = sharedChallengeCourses(choosing).find(item => item.id === chosenCourseId)
    if (!shared) return
    setSelected(choosing); setCourse(shared); setChoosing(null); setStage('matchup')
  }
  const create = async () => {
    if (!selected || !course || creating.current || !people?.can_challenge || selected.challenge_eligible === false) return
    creating.current = true; setBusy(true); setStartError('')
    const key = `${mode}:${course.id}:${selected.selection_key ?? selected.selection_token}`
    if (requestKey.current?.key !== key) requestKey.current = { key, id: challengeRequestId() }
    try {
      const result = await challengesApi.create(mode, course.id, course.selection_token, requestKey.current.id)
      requestKey.current = null
      await account?.refresh()
      router.push({ pathname: '/challenge/[id]', params: { id: result.id, mode } })
    } catch (reason) { setStartError(reason instanceof Error ? reason.message : 'Could not start. Check your connection and try again.') }
    finally { creating.current = false; setBusy(false) }
  }
  const visible = (people?.users ?? []).filter(person => sharedChallengeCourses(person).length > 0)
  const eligible = visible.filter(person => person.challenge_eligible !== false)
  const me = { name: account?.profile?.display_name || user?.display_name || 'You', avatar: account?.profile?.profile_key ? `/api/v1/learner-profiles/${account.profile.profile_key}/avatar` : undefined, detail: account?.wallet?.level ? `${account.wallet.level.number ? `Level ${account.wallet.level.number} · ` : ''}${account.wallet.level.name}` : 'You' }
  return <SafeAreaView style={[c.safe, stage === 'opponents' && s.pickerSafe]} edges={stage === 'opponents' ? ['top', 'left', 'right'] : ['top', 'bottom', 'left', 'right']}>
    <StatusBar barStyle="light-content"/>
    {stage === 'opponents' ? <ChallengeHeader title="Select Opponent" centered backLabel="Back to Practice" onBack={() => router.replace('/practice')} action={<Pressable accessibilityRole="button" accessibilityLabel={searchOpen ? 'Close search' : 'Search opponents'} accessibilityState={{ expanded: searchOpen }} onPress={() => { setSearchOpen(value => !value); if (searchOpen) { setQuery(''); setSearch(''); Keyboard.dismiss() } }} style={s.searchToggle}>{searchOpen ? <Text style={s.searchClose}>×</Text> : <Icon name="search" color="#FFFFFF" size={24}/>}</Pressable>}/> : <ChallengeHeader title={stage === 'matchup' ? 'Ready to challenge?' : mode === 'live' ? 'Live invitations' : 'Your challenges'} subtitle={stage === 'history' ? undefined : `${course?.name ?? ''} · ${mode === 'live' ? 'Online challenge' : 'Offline challenge'}`} onBack={back}/>}
    <KeyboardAvoidingView style={[{ flex: 1 }, stage === 'opponents' && s.pickerBody]} behavior={Platform.OS === 'ios' ? 'padding' : undefined}><AccountRequired>
    {stage === 'opponents' ? <>
      <View accessibilityRole="tablist" style={s.modeTabs}>{(['live', 'quiz'] as const).map(value => <Pressable key={value} accessibilityRole="tab" accessibilityLabel={value === 'live' ? 'Online' : 'Offline'} accessibilityHint={value === 'live' ? 'Play together now. Both players join the same timed match.' : 'Take turns over the internet. Your opponent can answer later.'} accessibilityState={{ selected: value === mode }} aria-selected={value === mode} onPress={() => changeMode(value)} style={[s.modeTab, value === mode && s.modeSelected]}><Text style={[s.modeTitle, value === mode && s.modeTitleSelected]}>{value === 'live' ? 'Online' : 'Offline'}</Text><Text style={s.modeDetail}>{value === 'live' ? 'Live match' : 'Take turns'}</Text></Pressable>)}</View>
      {searchOpen ? <View style={s.searchRow}><Icon name="search" size={18} color="#8AA2B9"/><TextInput autoFocus accessibilityLabel="Search learners" placeholder="Search opponents by name" placeholderTextColor="#94A3B6" value={query} onChangeText={value => { setQuery(value); setPeopleError('') }} maxLength={80} onSubmitEditing={() => setSearch(query.trim())} returnKeyType="search" style={s.search}/>{query ? <Pressable accessibilityRole="button" accessibilityLabel="Clear search" onPress={() => { setQuery(''); setSearch('') }} style={s.clear}><Text style={s.arrow}>×</Text></Pressable> : null}</View> : null}
      <View style={s.pickerBar}><Text style={s.pickerCaption}>{mode === 'live' ? 'ONLINE PLAYERS' : 'ALL PLAYERS'}</Text><Pressable accessibilityRole="button" accessibilityLabel={mode === 'live' ? 'Live invitations and results' : 'Your challenges'} onPress={() => mode === 'live' ? router.push('/notifications') : setStage('history')} style={s.historyShortcut}><Icon name="trophy" size={16} color={p.primaryDark}/><Text style={s.historyShortcutText}>{mode === 'live' ? 'Invitations' : 'History'}</Text></Pressable></View>
      <Reveal replayKey={peopleRevision} testID="challenge-players-motion" style={{ flex: 1 }}><FlatList testID="opponent-list" data={visible} keyExtractor={person => person.selection_key ?? person.selection_token} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" initialNumToRender={14} contentContainerStyle={s.players} refreshControl={<RefreshControl refreshing={finding} onRefresh={() => void findPeople()}/>} ListHeaderComponent={<>
        {peopleError ? <View style={{ padding: 16 }}><Text accessibilityRole="alert" style={c.error}>{peopleError}</Text><ChallengeAction label="Refresh players" secondary onPress={() => void findPeople()}/></View> : null}
        {people?.challenge_block_reason ? <View style={{ padding: 16 }}><Text accessibilityRole="alert" style={c.error}>{people.challenge_block_reason}</Text></View> : null}
        {finding && !people ? <ActivityIndicator accessibilityLabel="Finding opponents" color={p.primary} style={{ margin: 30 }}/> : null}
      </>} renderItem={({ item: person }) => <Pressable testID="opponent-row" accessibilityRole="button" accessibilityLabel={`Challenge ${person.display_name}${person.match_label ? `, ${person.match_label}` : ''}`} disabled={!people?.can_challenge || person.challenge_eligible === false || finding} onPress={() => pickPerson(person)} style={({ pressed }) => [s.person, pressed && { backgroundColor: '#EDF6FD' }, (!people?.can_challenge || person.challenge_eligible === false) && { opacity: .55 }]}><ChallengeAvatar name={person.display_name} uri={person.avatar_url} size={42} online={person.status === 'active'}/><View style={c.grow}><Text numberOfLines={1} style={s.personName}>{person.display_name}</Text><Text numberOfLines={1} style={s.personDetail}>{person.challenge_eligible === false ? person.required_xp ? `Needs ${person.required_xp} available XP` : 'Unavailable to challenge' : `${sharedChallengeCourses(person).length} shared ${sharedChallengeCourses(person).length === 1 ? 'course' : 'courses'}${person.status === 'active' ? ' · Online now' : ''}`}{person.match_label ? ` · ${person.match_label}` : ''}</Text></View>{typeof person.xp === 'number' ? <Text style={s.xpBadge}>{person.xp.toLocaleString()} XP</Text> : null}</Pressable>} ListEmptyComponent={!finding && !peopleError ? <ChallengeEmpty title={query ? 'No matching players' : mode === 'live' ? 'No players online just now' : 'Your next opponent is on the way'} message={query ? 'Try a different name or clear your search.' : mode === 'live' ? 'Try again in a moment, or choose Offline to take turns.' : 'Learners who share a course with you will appear here.'}/> : undefined} ListFooterComponent={people?.has_more && mode === 'quiz' && limit < 500 ? <View style={{ padding: 14 }}><ChallengeAction secondary label="Show more players" onPress={() => setLimit(value => Math.min(500, value + 100))}/></View> : undefined}/></Reveal>
      <SafeAreaView edges={['bottom']} style={s.pickerFooter}><ChallengeAction label="Random opponent" disabled={finding || !people?.can_challenge || !eligible.length} onPress={() => pickPerson(eligible[Math.floor(Math.random() * eligible.length)])}/></SafeAreaView>
    </> : stage === 'matchup' && selected && course ? <>
      <ScrollView contentContainerStyle={c.content}><Reveal><Matchup me={me} opponent={{ name: selected.display_name, avatar: selected.avatar_url, detail: typeof selected.xp === 'number' ? `${selected.xp.toLocaleString()} earned XP` : selected.match_label ?? undefined }}/></Reveal><View style={s.matchCourse}><Text style={s.matchMode}>{mode === 'live' ? 'ONLINE · LIVE MATCH' : 'OFFLINE · TAKE TURNS'}</Text><Text style={s.matchCourseName}>{course.name}</Text><Text style={c.copy}>5 questions · 10 seconds per question</Text></View><View style={c.note}><Text style={c.copy}>{mode === 'live' ? 'We’ll send a live invitation. The duel starts when both players enter. Correct and incorrect answers affect XP according to the match rules.' : 'You answer first. The invitation is sent after you submit, and XP is reserved until the challenge is settled.'}</Text>{selected.required_xp != null ? <Text style={[c.copy, { fontWeight: '600', marginTop: 7 }]}>{selected.required_xp} available XP required</Text> : null}</View>{startError ? <><Text accessibilityRole="alert" style={c.error}>{startError}</Text><ChallengeAction label="Choose another opponent" secondary onPress={() => { setStage('opponents'); setSelected(null) }}/></> : null}</ScrollView>
      <View style={c.footer}><ChallengeAction label={mode === 'live' ? 'Invite & play' : 'Start challenge'} working={busy} onPress={() => void create()}/><Text style={s.footerHint}>{mode === 'live' ? 'Stay here while your opponent joins' : 'Your answers are checked by Cloud Learning'}</Text></View>
    </> : <ScrollView contentContainerStyle={c.content} refreshControl={<RefreshControl refreshing={loading} onRefresh={() => void load()}/>}>
      {error ? <Text accessibilityRole="alert" style={c.error}>{error}</Text> : null}
      {history.map(item => <Pressable key={item.id} accessibilityRole="button" accessibilityLabel={`Open challenge with ${item.opponent.display_name}`} onPress={() => router.push({ pathname: '/challenge/[id]', params: { id: item.id, mode: item.active_duel ? 'live' : 'quiz' } })} style={c.card}><View style={c.row}><ChallengeAvatar name={item.opponent.display_name}/><View style={c.grow}><Text style={s.personName}>{item.opponent.display_name}</Text><Text style={s.personDetail}>{item.course_name}</Text></View><Text style={s.historyStatus}>{item.status === 'draft' ? 'Your turn' : item.status === 'pending' ? item.direction === 'sent' ? 'Waiting' : 'Invited' : item.status === 'accepted' ? item.my_submitted ? 'Waiting' : 'Your turn' : item.status}</Text></View>{item.results ? <Text style={s.historyResult}>{item.results.my_score} : {item.results.opponent_score} · {item.results.outcome === 'won' ? 'You won' : item.results.outcome === 'lost' ? 'Good practice' : item.results.outcome === 'tie' ? 'A draw' : 'Unfinished'}</Text> : null}</Pressable>)}
      {!loading && !history.length ? <ChallengeEmpty title="Your first challenge is waiting" message="Choose a course and another learner to start. Invitations and finished challenges will appear here."/> : null}
      {next != null ? <ChallengeAction secondary label="Load more challenges" onPress={() => void load(next)} working={loading}/> : null}
    </ScrollView>}
    </AccountRequired></KeyboardAvoidingView>
    <Modal visible={Boolean(choosing)} transparent animationType={reduced ? 'none' : 'fade'} onRequestClose={() => setChoosing(null)}>
      <View style={s.modalOverlay}><View testID="shared-course-dialog" accessibilityViewIsModal style={s.modalCard}>
        <View style={c.row}><View style={s.courseIcon}><Icon name="book" color={p.primary}/></View><View style={c.grow}><Text accessibilityRole="header" style={c.sectionTitle}>Choose a shared course</Text><Text style={[c.copy, { marginTop: 4 }]}>{choosing?.display_name}</Text></View></View>
        <Text style={[c.copy, { marginTop: 13, marginBottom: 16 }]}>Select a course you both study or have completed. This course determines the challenge questions.</Text>
        <ScrollView style={s.modalCourses} contentContainerStyle={{ gap: 10 }}>
          {choosing ? sharedChallengeCourses(choosing).map(item => <Pressable key={item.id} accessibilityRole="radio" accessibilityLabel={item.name} accessibilityState={{ checked: chosenCourseId === item.id }} aria-checked={chosenCourseId === item.id} onPress={() => setChosenCourseId(item.id)} style={[s.sharedCourse, chosenCourseId === item.id && s.sharedCourseSelected]}><View style={[s.radio, chosenCourseId === item.id && s.radioSelected]}/><View style={c.grow}><Text style={s.courseTitle}>{item.name}</Text><Text style={s.courseDetail}>You: {challengeStudyStatus(item.status)} · Opponent: {challengeStudyStatus(item.opponent_status)}</Text></View></Pressable>) : null}
          {choosing && !sharedChallengeCourses(choosing).length ? <Text style={c.copy}>Shared courses are unavailable. Refresh the players and choose again.</Text> : null}
        </ScrollView>
        <View style={{ marginTop: 18, gap: 8 }}><ChallengeAction label="Continue" disabled={!chosenCourseId} onPress={confirmCourse}/><ChallengeAction label="Cancel" secondary onPress={() => setChoosing(null)}/></View>
      </View></View>
    </Modal>
  </SafeAreaView>
}
const s = StyleSheet.create({
  pickerSafe: { backgroundColor: p.primary }, pickerBody: { backgroundColor: p.background },
  searchToggle: { width: 44, height: 44, borderRadius: 22, backgroundColor: '#FFFFFF30', alignItems: 'center', justifyContent: 'center' }, searchClose: { color: '#FFFFFF', fontSize: 30 },
  modeTabs: { flexDirection: 'row', backgroundColor: '#E8EFF7', padding: 4, marginHorizontal: 12, marginTop: 8, marginBottom: 6, borderRadius: 15 },
  modeTab: { flex: 1, minHeight: 46, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12, paddingVertical: 5, borderRadius: 11 }, modeSelected: { backgroundColor: '#FFFFFF' },
  modeTitle: { fontSize: 14, fontWeight: '700', color: p.muted }, modeTitleSelected: { color: p.primaryDark }, modeDetail: { color: p.muted, fontSize: 10, lineHeight: 14, marginTop: 2 },
  pickerBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingLeft: 16, paddingRight: 8, minHeight: 36, backgroundColor: p.background }, pickerCaption: { color: '#6A8095', fontSize: 10, letterSpacing: .6, fontWeight: '700' }, historyShortcut: { minHeight: 40, paddingHorizontal: 8, flexDirection: 'row', alignItems: 'center', gap: 6 }, historyShortcutText: { color: p.primaryDark, fontSize: 11, fontWeight: '600' },
  searchRow: { flexDirection: 'row', alignItems: 'center', paddingLeft: 16, gap: 10, borderBottomWidth: 1, borderColor: p.border, minHeight: 48 }, search: { flex: 1, minWidth: 0, paddingVertical: 13, paddingRight: 12, fontSize: 14, color: p.ink }, clear: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }, arrow: { color: '#8FA9BF', fontSize: 24 },
  players: { flexGrow: 1, paddingTop: 4, paddingBottom: 6 }, person: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 62, paddingVertical: 9, paddingHorizontal: 12, borderWidth: 1, borderColor: p.border, borderRadius: 16, marginHorizontal: 12, marginBottom: 6, backgroundColor: '#FFFFFF' }, personName: { color: p.ink, fontSize: 15, lineHeight: 21, fontWeight: '500' }, personDetail: { color: '#7B8CA0', fontSize: 10, lineHeight: 15, marginTop: 2 }, xpBadge: { color: '#FFFFFF', backgroundColor: p.primaryDark, minWidth: 55, textAlign: 'center', paddingHorizontal: 7, paddingVertical: 4, borderRadius: 4, fontSize: 10, fontWeight: '700' },
  pickerFooter: { paddingHorizontal: 12, paddingTop: 8, paddingBottom: 10, backgroundColor: p.background }, footerHint: { color: '#94A0AF', fontSize: 9, lineHeight: 15, textAlign: 'center' },
  modalOverlay: { flex: 1, padding: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: '#182B4666' }, modalCard: { width: '100%', maxWidth: 460, maxHeight: '88%', borderRadius: 24, padding: 20, backgroundColor: '#FFFFFF' }, modalCourses: { flexGrow: 0 }, sharedCourse: { flexDirection: 'row', alignItems: 'center', gap: 11, minHeight: 78, borderWidth: 1, borderColor: p.border, backgroundColor: '#FAFCFE', borderRadius: 15, padding: 13 }, sharedCourseSelected: { borderColor: p.primary, backgroundColor: '#EDF6FD' }, radio: { width: 19, height: 19, borderRadius: 10, borderWidth: 1.5, borderColor: '#C0D0DE' }, radioSelected: { borderWidth: 5, borderColor: p.primary }, courseIcon: { height: 46, width: 46, backgroundColor: '#EAF4FD', borderRadius: 15, alignItems: 'center', justifyContent: 'center' }, courseTitle: { color: p.ink, fontSize: 15, lineHeight: 22, fontWeight: '700' }, courseDetail: { color: p.muted, fontSize: 11, lineHeight: 18, marginTop: 4 },
  matchCourse: { alignItems: 'center', gap: 10, marginBottom: 12 }, matchMode: { color: '#2D95DE', backgroundColor: '#E4F2FD', fontWeight: '700', fontSize: 9, letterSpacing: .8, borderRadius: 7, paddingHorizontal: 12, paddingVertical: 7 }, matchCourseName: { color: p.ink, fontSize: 22, lineHeight: 29, fontWeight: '700', textAlign: 'center' }, historyStatus: { color: '#7495AF', backgroundColor: '#EEF5FB', fontSize: 10, paddingHorizontal: 8, paddingVertical: 5, borderRadius: 7, textTransform: 'capitalize' }, historyResult: { color: '#5287AD', fontSize: 12, fontWeight: '600', marginTop: 15, textAlign: 'right' },
})
export default accountScoped(ChallengesScreen)
