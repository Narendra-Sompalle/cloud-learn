import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ActivityIndicator, AppState, FlatList, RefreshControl, StatusBar, StyleSheet, Text, TextInput, View } from 'react-native'
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router'
import { SafeAreaView } from 'react-native-safe-area-context'
import { accountScoped } from '@/components/accountScoped'
import { HeaderActions } from '@/components/HeaderActions'
import { AssessmentHeader } from '@/components/AssessmentHeader'
import { Icon } from '@/components/Icon'
import { Reveal, MotionPressable as Pressable } from '@/components/Motion'
import { CommunityComposer, TagChips, community as c } from '@/components/community/CommunityUI'
import { DiscussionPreview } from '@/components/community/DiscussionPreview'
import { useAuth } from '@/contexts/AuthContext'
import { useFocusedLearning } from '@/contexts/NavigationContext'
import { discussionTags } from '@/domain/community'
import { createDiscussion, getDiscussionPage, voteDiscussion, type DiscussionQuestion, type DiscussionSort } from '@/services/api'
import { palette as p } from '@/theme/palette'
const filters = [{ id: 'trending', label: 'Popular' }, { id: 'newest', label: 'Latest' }] as const
function CommunityScreen() {
  const { user, ready } = useAuth(), router = useRouter(), params = useLocalSearchParams<{ tag?: string }>()
  const [questions, setQuestions] = useState<DiscussionQuestion[]>([]), [next, setNext] = useState<number | null>(null)
  const [search, setSearch] = useState(''), [query, setQuery] = useState(''), [activeTag, setActiveTag] = useState(''), [searchFocused, setSearchFocused] = useState(false), [sort, setSort] = useState<DiscussionSort>('trending')
  const [title, setTitle] = useState(''), [body, setBody] = useState(''), [tags, setTags] = useState(''), [compose, setCompose] = useState(false)
  const [loading, setLoading] = useState(true), [refreshing, setRefreshing] = useState(false), [more, setMore] = useState(false), [working, setWorking] = useState(false)
  const [error, setError] = useState(''), [formError, setFormError] = useState(''), [notice, setNotice] = useState(''), [revision, setRevision] = useState(0)
  const [votingId, setVotingId] = useState<string | null>(null)
  const voting = useRef(false)
  const generation = useRef(0), posting = useRef(false), paging = useRef(false), list = useRef<FlatList<DiscussionQuestion>>(null)
  useFocusedLearning(compose)
  useEffect(() => { setActiveTag(params.tag?.replace(/^#+/, '').toLowerCase() ?? '') }, [params.tag])
  useEffect(() => { const timer = setTimeout(() => setQuery(search.trim()), 300); return () => clearTimeout(timer) }, [search])
  const remoteSearch = user ? query : '', remoteSort = user ? sort : 'newest'
  const load = useCallback(async (refresh = false, offset = 0, background = false) => {
    if (!ready || offset && paging.current) return
    const ticket = ++generation.current
    if (offset) { paging.current = true; setMore(true) }
    else { paging.current = false; setMore(false); if (!background) refresh ? setRefreshing(true) : setLoading(true); if (!refresh) setQuestions([]) }
    setError('')
    try {
      const tag = user && activeTag ? activeTag : remoteSearch.startsWith('#') ? remoteSearch.slice(1).toLowerCase().slice(0, 30) : undefined
      const result = await getDiscussionPage(Boolean(user), { sort: remoteSort, search: tag ? undefined : remoteSearch, tag, offset })
      if (ticket !== generation.current) return
      setQuestions(old => offset ? [...old, ...result.items.filter(item => !old.some(existing => existing.id === item.id))] : result.items)
      setNext(user ? result.next_offset ?? null : null)
      if (!offset && !background) setRevision(value => value + 1)
    } catch (reason) { if (ticket === generation.current) setError(reason instanceof Error ? reason.message : 'Could not load discussions.') }
    finally { if (ticket === generation.current) { setLoading(false); setRefreshing(false); setMore(false); paging.current = false } }
  }, [ready, user?.id, remoteSearch, remoteSort, activeTag])
  useFocusEffect(useCallback(() => {
    void load()
    const subscription = AppState.addEventListener('change', state => { if (state === 'active' && !posting.current && !voting.current) void load(true, 0, true) })
    return () => { generation.current++; subscription.remove() }
  }, [load]))
  const refreshAfterVote = useRef(load)
  refreshAfterVote.current = load
  const vote = async (item: DiscussionQuestion) => {
    if (!user) { router.push('/login'); return }
    if (item.is_owner || voting.current) return
    voting.current = true; setVotingId(item.id); setError('')
    try { await voteDiscussion(item.id, !item.voted); await refreshAfterVote.current(true, 0, true) }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not update your vote. Try again.') }
    finally { voting.current = false; setVotingId(null) }
  }
  const visible = useMemo(() => user ? questions : questions.filter(item => activeTag ? (item.tags ?? []).includes(activeTag) : !query || (query.startsWith('#') ? (item.tags ?? []).includes(query.slice(1).toLowerCase()) : `${item.title} ${item.body} ${(item.tags ?? []).join(' ')}`.toLowerCase().includes(query.toLowerCase()))), [questions, user?.id, query, activeTag])
  const parsed = discussionTags(tags), canPost = title.trim().length >= 5 && body.trim().length >= 10 && !parsed.error
  const openComposer = () => { if (!user) { router.push('/login'); return }; setFormError(''); setCompose(true) }
  const post = async () => {
    if (!user || posting.current) return
    if (title.trim().length < 5 || title.trim().length > 200 || body.trim().length < 10 || body.trim().length > 10000 || parsed.error) { setFormError(parsed.error || 'Add a title of 5–200 characters and details of 10–10,000 characters.'); return }
    posting.current = true; setWorking(true); setFormError('')
    try {
      const created = await createDiscussion(title.trim(), body.trim(), parsed.tags)
      setTitle(''); setBody(''); setTags(''); setCompose(false); setNotice('Question posted.'); void load(true)
      router.push({ pathname: '/discussion/[id]', params: { id: created.id } })
    } catch (reason) { setFormError(reason instanceof Error ? reason.message : 'Could not post your question. Your draft is kept for retry.') }
    finally { posting.current = false; setWorking(false) }
  }
  return <SafeAreaView style={c.safe} edges={['top', 'left', 'right']}>
    <StatusBar barStyle="light-content"/>
    <AssessmentHeader rounded centered title="Community" backLabel="Back to Learn" onBack={() => router.replace('/learn')} action={user ? <HeaderActions inverse/> : <Pressable accessibilityRole="button" accessibilityLabel="Log in" onPress={() => router.push('/login')} style={c.headerAction}><Icon name="user" color="#FFFFFF" size={21}/></Pressable>}/>
    <View style={c.body}>
      <View style={[s.searchRow, searchFocused && s.searchFocused]}><Icon name="search" size={19} color={searchFocused ? p.primaryDark : p.muted}/><TextInput accessibilityLabel="Search discussions" value={search} onChangeText={value => { setSearch(value); setActiveTag('') }} onFocus={() => setSearchFocused(true)} onBlur={() => setSearchFocused(false)} placeholder="Search community" placeholderTextColor="#8192A8" style={s.search} returnKeyType="search" autoCapitalize="none" autoCorrect={false} maxLength={200}/>{search ? <Pressable accessibilityRole="button" accessibilityLabel="Clear discussion search" onPress={() => { setSearch(''); setQuery('') }} style={s.clear}><Text style={s.clearText}>×</Text></Pressable> : null}</View>
      {activeTag ? <View style={s.activeTag}><Text style={s.tagFilterText}>Tagged: {activeTag}</Text><Pressable accessibilityRole="button" accessibilityLabel="Clear tag filter" onPress={() => setActiveTag('')} style={s.clear}><Text style={s.clearText}>×</Text></Pressable></View> : null}
      {user ? <View accessibilityRole="tablist" style={s.tabs}>{filters.map(item => <Pressable key={item.id} accessibilityRole="tab" accessibilityLabel={item.label} accessibilityState={{ selected: sort === item.id }} aria-selected={sort === item.id} onPress={() => { setSort(item.id); list.current?.scrollToOffset({ offset: 0, animated: false }) }} style={[s.tab, sort === item.id && s.selected]}><Text style={[s.tabText, sort === item.id && { color: p.primaryDark }]}>{item.label}</Text></Pressable>)}</View> : <Text style={s.publicNote}>Public preview · Sign in to join the conversation</Text>}
      <Reveal replayKey={revision} testID="community-feed-motion" style={{ flex: 1 }}><FlatList ref={list} testID="community-feed" data={visible} keyExtractor={item => item.id} initialNumToRender={6} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" contentContainerStyle={s.list} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void load(true)} tintColor={p.primary}/>} ListHeaderComponent={<>{notice ? <Text accessibilityRole="alert" style={c.notice}>{notice}</Text> : null}{error ? <View style={{ marginHorizontal: 12, marginBottom: 10 }}><Text accessibilityRole="alert" style={c.error}>{error}</Text><Pressable accessibilityRole="button" onPress={() => void load(true)} style={c.secondary}><Text style={c.secondaryText}>Retry discussions</Text></Pressable></View> : null}{loading && !questions.length ? <ActivityIndicator accessibilityLabel="Loading discussions" color={p.primary} style={{ margin: 30 }}/> : null}</>} ListEmptyComponent={!loading && !error ? <View style={c.empty}><Icon name="chat" size={32} color={p.primary}/><Text style={c.emptyTitle}>{query || activeTag ? 'No matching discussions' : 'Start a conversation'}</Text><Text style={[c.copy, { textAlign: 'center' }]}>{query || activeTag ? 'Try another search or tag.' : 'Ask a clear question or share what you are learning.'}</Text></View> : undefined} renderItem={({ item }) => <DiscussionPreview post={item} voting={votingId === item.id} busy={votingId != null} onVote={() => void vote(item)} onOpen={() => router.push({ pathname: '/discussion/[id]', params: { id: item.id } })}/>} ListFooterComponent={next != null ? <View style={{ padding: 12 }}><Pressable accessibilityRole="button" disabled={more} onPress={() => void load(false, next)} style={[c.secondary, more && c.disabled]}><Text style={c.secondaryText}>{more ? 'Loading…' : 'Load more discussions'}</Text></Pressable></View> : undefined}/></Reveal>
      <Pressable accessibilityRole="button" accessibilityLabel="New post" accessibilityHint={user ? 'Ask the community a question' : 'Sign in to ask a question'} onPress={openComposer} style={({ pressed }) => [s.newPost, pressed && c.pressed]}><Icon name="plus" color="#FFFFFF" size={21}/><Text style={s.newPostText}>New post</Text></Pressable>
    </View>
    <CommunityComposer visible={compose} title="New post" working={working} onClose={() => setCompose(false)} onSubmit={() => void post()} canSubmit={canPost} submitLabel="Post question" error={formError || parsed.error}>
      <Text style={[c.copy, { marginTop: 12 }]}>Give your question a clear title and enough detail for others to help.</Text>
      <Text style={c.label}>Title</Text><TextInput accessibilityLabel="Question title" value={title} onChangeText={value => { setTitle(value); setFormError('') }} editable={!working} maxLength={200} placeholder="What would you like to understand?" style={c.input}/><Text style={c.helper}>{title.trim().length}/200 · At least 5 characters</Text>
      <Text style={c.label}>Details</Text><TextInput accessibilityLabel="Question details" value={body} onChangeText={value => { setBody(value); setFormError('') }} editable={!working} multiline textAlignVertical="top" maxLength={10000} placeholder="What have you tried? Where are you stuck?" style={[c.input, c.multiline]}/><Text style={c.helper}>{body.trim().length.toLocaleString()}/10,000 · At least 10 characters</Text>
      <Text style={c.label}>Tags <Text style={c.helper}>(optional)</Text></Text><TextInput accessibilityLabel="Tags" value={tags} onChangeText={value => { setTags(value); setFormError('') }} editable={!working} autoCapitalize="none" autoCorrect={false} maxLength={500} placeholder="azure, cloud, ai" style={c.input}/><Text style={c.helper}>Separate with commas or spaces · Up to 10 tags</Text>
      {!parsed.error ? <TagChips tags={parsed.tags} onRemove={tag => setTags(parsed.tags.filter(item => item !== tag).join(', '))}/> : null}
    </CommunityComposer>
  </SafeAreaView>
}
const s = StyleSheet.create({
  searchRow: { flexDirection: 'row', alignItems: 'center', gap: 9, height: 48, marginHorizontal: 12, marginTop: 12, paddingLeft: 14, paddingRight: 3, borderWidth: 1.5, borderColor: p.border, borderRadius: 24, backgroundColor: '#FFFFFF', overflow: 'hidden' }, searchFocused: { borderColor: p.primary, backgroundColor: '#F8FCFF' }, search: { flex: 1, minWidth: 0, height: '100%', paddingVertical: 10, paddingRight: 9, color: p.ink, fontSize: 14, borderWidth: 0, outlineStyle: 'solid', outlineWidth: 0 }, clear: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 22 }, clearText: { color: p.muted, fontSize: 24 }, activeTag: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', marginHorizontal: 14, marginTop: 6, paddingLeft: 12, borderRadius: 22, backgroundColor: p.primarySoft }, tagFilterText: { color: p.primaryDark, fontSize: 12, fontWeight: '600' },
  tabs: { flexDirection: 'row', padding: 4, marginHorizontal: 12, marginVertical: 9, backgroundColor: '#E8EFF7', borderRadius: 15 }, tab: { flex: 1, minHeight: 40, paddingHorizontal: 4, paddingVertical: 10, alignItems: 'center', justifyContent: 'center', borderRadius: 11 }, selected: { backgroundColor: '#FFFFFF' }, tabText: { color: p.muted, fontSize: 12, fontWeight: '600' }, publicNote: { marginHorizontal: 16, marginTop: 10, marginBottom: 8, color: p.muted, fontSize: 11, lineHeight: 18 }, list: { flexGrow: 1, paddingTop: 3, paddingBottom: 82 }, newPost: { position: 'absolute', bottom: 12, right: 16, minHeight: 48, paddingHorizontal: 17, borderRadius: 24, flexDirection: 'row', alignItems: 'center', gap: 7, backgroundColor: p.primary, borderBottomWidth: 3, borderColor: p.primaryDark }, newPostText: { color: '#FFFFFF', fontSize: 13, fontWeight: '700' },
})
export default accountScoped(CommunityScreen)
