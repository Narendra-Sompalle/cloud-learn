import { useCallback, useEffect, useRef, useState } from 'react'
import { ActivityIndicator, AppState, BackHandler, FlatList, RefreshControl, StatusBar, StyleSheet, Text, TextInput, View } from 'react-native'
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router'
import { SafeAreaView } from 'react-native-safe-area-context'
import { accountScoped } from '@/components/accountScoped'
import { AssessmentHeader } from '@/components/AssessmentHeader'
import { Icon } from '@/components/Icon'
import { Reveal, MotionPressable as Pressable } from '@/components/Motion'
import { CommunityComposer, HelpfulButton, PostAuthor, TagChips, community as c } from '@/components/community/CommunityUI'
import { useAuth } from '@/contexts/AuthContext'
import { useFocusedLearning } from '@/contexts/NavigationContext'
import { addDiscussionAnswer, getDiscussion, getDiscussionAnswerPage, voteDiscussion, type DiscussionAnswer, type DiscussionQuestion } from '@/services/api'
import { palette as p } from '@/theme/palette'
function DiscussionDetailScreen() {
  const params = useLocalSearchParams<{ id: string }>(), id = typeof params.id === 'string' ? params.id : ''
  const { user, ready } = useAuth(), router = useRouter()
  const [question, setQuestion] = useState<DiscussionQuestion | null>(null), [answers, setAnswers] = useState<DiscussionAnswer[]>([]), [next, setNext] = useState<number | null>(null)
  const [sort, setSort] = useState<'votes' | 'newest'>('votes'), [draft, setDraft] = useState(''), [compose, setCompose] = useState(false)
  const [loading, setLoading] = useState(true), [refreshing, setRefreshing] = useState(false), [more, setMore] = useState(false), [working, setWorking] = useState(false)
  const [error, setError] = useState(''), [formError, setFormError] = useState(''), [notice, setNotice] = useState(''), [revision, setRevision] = useState(0)
  const sequence = useRef(0), mutation = useRef(false), paging = useRef(false)
  useFocusedLearning(true)
  useEffect(() => { sequence.current++; setQuestion(null); setAnswers([]); setNext(null); setDraft(''); setCompose(false); setNotice(''); setError('') }, [id])
  const load = useCallback(async (refresh = false, offset = 0, background = false) => {
    if (!ready || offset && paging.current) return
    if (!id) { setError('This discussion is unavailable.'); setLoading(false); return }
    const ticket = ++sequence.current
    if (offset) { paging.current = true; setMore(true) }
    else { paging.current = false; setMore(false); if (!background) refresh ? setRefreshing(true) : setLoading(true) }
    setError('')
    try {
      const [detail, page] = await Promise.all([offset ? Promise.resolve(null) : getDiscussion(id, Boolean(user)), getDiscussionAnswerPage(id, Boolean(user), sort, offset)])
      if (ticket !== sequence.current) return
      if (detail) setQuestion(detail)
      setAnswers(old => offset ? [...old, ...page.items.filter(item => !item.id || !old.some(existing => existing.id === item.id))] : page.items)
      setNext(page.next_offset ?? null)
      if (!offset && !background) setRevision(value => value + 1)
    } catch (reason) { if (ticket === sequence.current) setError(reason instanceof Error ? reason.message : 'Could not load this discussion.') }
    finally { if (ticket === sequence.current) { setLoading(false); setRefreshing(false); setMore(false); paging.current = false } }
  }, [ready, id, user?.id, sort])
  useFocusEffect(useCallback(() => {
    void load()
    const subscription = AppState.addEventListener('change', state => { if (state === 'active' && !mutation.current) void load(true, 0, true) })
    return () => { sequence.current++; subscription.remove() }
  }, [load]))
  const back = useCallback(() => { if (working) return; if (compose) setCompose(false); else router.navigate('/discussions') }, [working, compose, router])
  useFocusEffect(useCallback(() => { const subscription = BackHandler.addEventListener('hardwareBackPress', () => { back(); return true }); return () => subscription.remove() }, [back]))
  const openComposer = () => { if (!user) router.push('/login'); else if (!working) { setFormError(''); setCompose(true) } }
  const post = async () => {
    if (!user || mutation.current) return
    const clean = draft.trim()
    if (clean.length < 2 || clean.length > 10000) { setFormError('Use between 2 and 10,000 characters.'); return }
    mutation.current = true; setWorking(true); setFormError('')
    try {
      await addDiscussionAnswer(id, clean)
      setDraft(''); setCompose(false); setNotice('Answer posted.')
      if (sort !== 'newest') setSort('newest'); else void load(true)
    } catch (reason) { setFormError(reason instanceof Error ? reason.message : 'Could not post your answer. Your draft is kept for retry.') }
    finally { mutation.current = false; setWorking(false) }
  }
  const vote = async (answer?: DiscussionAnswer) => {
    if (!user) { router.push('/login'); return }
    if (mutation.current || (answer ? answer.is_owner : question?.is_owner)) return
    if (answer && !answer.id) { setError('This answer is unavailable. Refresh the discussion.'); return }
    mutation.current = true; setWorking(true); setError('')
    try { await voteDiscussion(id, !(answer ? answer.voted : question?.voted), answer?.id); await load(true, 0, true) }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not update your vote.') }
    finally { mutation.current = false; setWorking(false) }
  }
  return <SafeAreaView style={c.safe} edges={['top', 'left', 'right']}>
    <StatusBar barStyle="light-content"/>
    <AssessmentHeader rounded centered title="Discussion" backLabel="Back to Community" backDisabled={working} onBack={back} action={<Pressable accessibilityRole="button" accessibilityLabel="Refresh discussion" disabled={working || loading} onPress={() => void load(true)} style={[c.headerAction, (working || loading) && c.disabled]}><Icon name="refresh" color="#FFFFFF" size={21}/></Pressable>}/>
    <View style={c.body}><Reveal replayKey={revision} testID="community-discussion-motion" style={{ flex: 1 }}><FlatList testID="community-answer-list" data={answers} keyExtractor={(item, index) => item.id ?? `${item.created_at}-${index}`} initialNumToRender={8} contentContainerStyle={s.content} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void load(true)} tintColor={p.primary}/>} ListHeaderComponent={<>
      {notice ? <Text accessibilityRole="alert" style={c.notice}>{notice}</Text> : null}
      {error ? <View style={s.errorWrap}><Text accessibilityRole="alert" style={c.error}>{error}</Text><Pressable accessibilityRole="button" onPress={() => void load(true)} style={c.secondary}><Text style={c.secondaryText}>Retry discussion</Text></Pressable></View> : null}
      {!question && loading ? <ActivityIndicator accessibilityLabel="Loading discussion" color={p.primary} style={{ margin: 30 }}/> : null}
      {question ? <>
        <View testID="community-question-card" style={c.card}><PostAuthor name={question.author_name} date={question.created_at} avatar={question.avatar_url} mine={question.is_owner}/><Text accessibilityRole="header" style={s.questionTitle}>{question.title}</Text><Text style={s.questionBody}>{question.body}</Text>{!user ? <Text style={c.helper}>Sign in to read full posts and join the conversation.</Text> : null}{question.course?.name || question.course_name ? <Text style={s.course}>{question.course?.name ?? question.course_name}</Text> : null}<TagChips tags={question.tags} onPress={tag => router.push({ pathname: '/discussions', params: { tag } })}/><View style={c.footerRow}><HelpfulButton votes={question.votes ?? 0} voted={question.voted} disabled={working || question.is_owner} onPress={() => void vote()}/><View style={c.stat}><Icon name="chat" size={17} color={p.muted}/><Text style={c.statText}>{question.answer_count} {question.answer_count === 1 ? 'answer' : 'answers'}</Text></View></View>{question.is_owner ? <Text style={c.helper}>You cannot vote on your own question.</Text> : null}</View>
        <View style={s.answerHeading}><Text accessibilityRole="header" style={s.answerTitle}>Answers ({question.answer_count})</Text>{question.answer_count > 0 ? <View accessibilityRole="tablist" style={s.sortTabs}>{(['votes', 'newest'] as const).map(value => <Pressable key={value} accessibilityRole="tab" accessibilityLabel={value === 'votes' ? 'Helpful answers' : 'Newest answers'} accessibilityState={{ selected: sort === value }} aria-selected={sort === value} onPress={() => setSort(value)} style={[s.sortTab, sort === value && s.selectedTab]}><Text style={[s.sortLabel, sort === value && { color: p.primaryDark }]}>{value === 'votes' ? 'Helpful' : 'Newest'}</Text></Pressable>)}</View> : null}</View>
      </> : null}
    </>} ListEmptyComponent={question && !loading && !error ? <View style={[c.card, c.empty]}><Icon name="chat" size={29} color={p.primary}/><Text style={c.emptyTitle}>Be the first to help</Text><Text style={[c.copy, { textAlign: 'center' }]}>Share an explanation or an example that makes it click.</Text></View> : undefined} renderItem={({ item }) => <View testID="community-answer-card" style={c.card}><PostAuthor name={item.author_name} date={item.created_at} avatar={item.avatar_url} mine={item.is_owner}/><Text style={s.answerBody}>{item.body}</Text><View style={s.answerActions}><HelpfulButton votes={item.votes ?? 0} voted={item.voted} disabled={working || item.is_owner || Boolean(user && !item.id)} label={`Mark answer by ${item.author_name} helpful`} onPress={() => void vote(item)}/></View>{item.is_owner ? <Text style={c.helper}>You cannot vote on your own answer.</Text> : null}</View>} ListFooterComponent={next != null ? <View style={{ padding: 12 }}><Pressable accessibilityRole="button" disabled={more} onPress={() => void load(false, next)} style={[c.secondary, more && c.disabled]}><Text style={c.secondaryText}>{more ? 'Loading…' : 'Load more answers'}</Text></Pressable></View> : undefined}/></Reveal>
      {question ? <SafeAreaView edges={['bottom']} style={s.footer}><Pressable accessibilityRole="button" accessibilityLabel={user ? 'Write an answer' : 'Sign in to answer'} disabled={working} onPress={openComposer} style={({ pressed }) => [c.primary, working && c.disabled, pressed && c.pressed]}><Icon name="chat" color="#FFFFFF" size={19}/><Text style={c.primaryText}>{user ? 'Write an answer' : 'Sign in to answer'}</Text></Pressable></SafeAreaView> : null}
    </View>
    <CommunityComposer visible={compose} title="Write an answer" working={working} onClose={() => setCompose(false)} onSubmit={() => void post()} canSubmit={draft.trim().length >= 2} submitLabel="Post answer" error={formError}>
      <Text numberOfLines={2} style={s.replyContext}>{question?.title}</Text><Text style={c.label}>Your explanation</Text><TextInput accessibilityLabel="Your answer" editable={!working} value={draft} onChangeText={value => { setDraft(value); setFormError('') }} placeholder="Share a clear explanation or a useful example…" style={[c.input, s.answerInput]} multiline textAlignVertical="top" maxLength={10000}/><Text style={c.helper}>{draft.trim().length.toLocaleString()}/10,000 · At least 2 characters</Text>
    </CommunityComposer>
  </SafeAreaView>
}
const s = StyleSheet.create({ content: { flexGrow: 1, paddingTop: 12, paddingBottom: 16 }, errorWrap: { marginHorizontal: 12, marginBottom: 10 }, questionTitle: { color: p.ink, fontSize: 21, lineHeight: 29, fontWeight: '700', marginTop: 13 }, questionBody: { color: p.text, fontSize: 14, lineHeight: 23, marginTop: 10 }, course: { color: p.muted, fontSize: 11, marginTop: 10 }, answerHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginHorizontal: 16, marginTop: 5, marginBottom: 12 }, answerTitle: { color: p.ink, fontSize: 17, fontWeight: '700' }, sortTabs: { flexDirection: 'row', padding: 3, borderRadius: 12, backgroundColor: '#E8EFF7' }, sortTab: { minHeight: 40, paddingHorizontal: 10, alignItems: 'center', justifyContent: 'center', borderRadius: 9 }, selectedTab: { backgroundColor: '#FFFFFF' }, sortLabel: { color: p.muted, fontSize: 11, fontWeight: '600' }, answerBody: { color: p.text, fontSize: 14, lineHeight: 23, marginTop: 12 }, answerActions: { marginTop: 12 }, footer: { paddingHorizontal: 12, paddingTop: 10, paddingBottom: 10, borderTopLeftRadius: 20, borderTopRightRadius: 20, borderWidth: 1, borderColor: p.border, backgroundColor: '#FFFFFF' }, answerInput: { minHeight: 180 }, replyContext: { marginTop: 16, padding: 12, borderRadius: 12, backgroundColor: p.primarySoft, color: p.primaryDark, fontSize: 13, lineHeight: 20 } })
export default accountScoped(DiscussionDetailScreen)
