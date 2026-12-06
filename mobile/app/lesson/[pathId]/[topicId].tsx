import { MotionPressable as Pressable, ProgressFill } from '@/components/Motion'
import { useAppWidth } from '@/hooks/useAppWidth'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ActivityIndicator, Linking, ScrollView, StyleSheet, Text, View } from 'react-native'
import { useRouter, useLocalSearchParams } from 'expo-router'
import { SafeAreaView } from 'react-native-safe-area-context'
import { assetUrl, getLearnerCatalog, getProgress, getSavedTopics, getTopic, pathTitle, pathTopics, toggleSavedTopic, updateTopicProgress } from '@/services/api'
import type { CatalogPath, CatalogTopic } from '@/types/catalog'
import { useAuth } from '@/contexts/AuthContext'
import { accountScoped } from '@/components/accountScoped'
import { lessonDocument, studyPrompts } from '@/domain/lesson-document'
import { LessonArticle } from '@/components/LessonArticle'
import { LessonStudyBot, type StudyQuestion } from '@/components/LessonStudyBot'
import { Icon } from '@/components/Icon'

function LessonScreen() {
  const { pathId, topicId } = useLocalSearchParams<{ pathId: string; topicId: string }>()
  const router = useRouter(), { user } = useAuth(), width = useAppWidth()
  const [articleWidth, setArticleWidth] = useState(width - 42)
  const [path, setPath] = useState<CatalogPath | null>(null), [topic, setTopic] = useState<CatalogTopic | null>(null)
  const [error, setError] = useState(''), [notice, setNotice] = useState(''), [status, setStatus] = useState('')
  const [saved, setSaved] = useState(false), [bookmarked, setBookmarked] = useState(false), [savingBookmark, setSavingBookmark] = useState(false)
  const [revision, setRevision] = useState(0), [reading, setReading] = useState(0), [botOpen, setBotOpen] = useState(false)
  const [question, setQuestion] = useState<StudyQuestion>()
  const generation = useRef(0), questionId = useRef(0), scroll = useRef<React.ComponentRef<typeof ScrollView>>(null)
  const closeBot = useCallback(() => setBotOpen(false), [])
  useEffect(() => {
    const ticket = ++generation.current
    let live = true
    setError(''); setNotice(''); setPath(null); setTopic(null); setSaved(false); setBookmarked(false); setSavingBookmark(false); setReading(0); setBotOpen(false); setQuestion(undefined)
    scroll.current?.scrollTo({ y: 0, animated: false })
    if (!user) { setError('Sign in to access course lessons.'); return () => { live = false } }
    void Promise.all([getLearnerCatalog(), getTopic(topicId), getProgress(user.learner_id)]).then(async ([paths, detail, progress]) => {
      if (!live) return
      const course = paths.find(item => item.id === pathId)
      if (!course || !pathTopics(course).some(item => item.id === topicId)) throw new Error('This lesson is not available in the selected course.')
      setPath(course); setTopic(detail)
      const currentStatus = progress.topic_status[`${pathId}:${topicId}`]
      setStatus(currentStatus === 'mastered' ? 'Mastered' : currentStatus === 'needs_review' ? 'Needs review' : 'Reading')
      // Reading never grants mastery or downgrades an existing reviewed topic.
      if (currentStatus && currentStatus !== 'not_started') { setSaved(true); return }
      try { await updateTopicProgress(user.learner_id, pathId, topicId, 'learning'); if (live) setSaved(true) }
      catch (failure) { if (live) setNotice(failure instanceof Error ? failure.message : 'Reading progress could not sync. Please retry later.') }
    }).catch(failure => { if (live) setError(failure instanceof Error ? failure.message : 'Could not load this lesson.') })
    void getSavedTopics(user.learner_id).then(items => { if (live) setBookmarked(items.some(item => item.topic_id === topicId)) }).catch(() => { if (live) setNotice('Saved lessons could not refresh. Your lesson is still available.') })
    return () => { live = false; if (generation.current === ticket) generation.current++ }
  }, [pathId, topicId, user?.id, revision])
  const document = useMemo(() => topic ? lessonDocument(topic) : null, [topic])
  const prompts = useMemo(() => studyPrompts(topic?.title ?? ''), [topic?.title])
  const topics = path ? pathTopics(path) : [], topicIndex = topics.findIndex(item => item.id === topicId)
  const nextTopic = topics[topicIndex + 1]
  const ask = (text: string) => { setQuestion({ id: ++questionId.current, text }); setBotOpen(true) }
  const toggleBookmark = async () => {
    if (!user || savingBookmark) return
    const ticket = generation.current
    setSavingBookmark(true)
    try { const value = await toggleSavedTopic(user.learner_id, topicId); if (generation.current === ticket) setBookmarked(value) }
    catch (failure) { if (generation.current === ticket) setNotice(failure instanceof Error ? failure.message : 'Could not update saved lessons.') }
    finally { if (generation.current === ticket) setSavingBookmark(false) }
  }
  const openLink = useCallback(async (value: string) => {
    const url = assetUrl(value)
    if (!url) { setNotice('This resource link is unavailable.'); return }
    try { await Linking.openURL(url) } catch { setNotice('Could not open this resource. Please try again.') }
  }, [])
  return <SafeAreaView style={s.safe} edges={['top', 'bottom', 'left', 'right']}>
    <View style={s.top}>
      <Pressable accessibilityRole="button" accessibilityLabel="Back to learning path" onPress={() => router.dismissTo({ pathname: '/path/[id]', params: { id: pathId } })} style={s.iconButton}><Text style={s.back}>‹</Text></Pressable>
      <View style={s.grow}><Text numberOfLines={1} style={s.course}>{path ? pathTitle(path) : 'Your lesson'}</Text><Text style={s.subheading}>{topicIndex >= 0 ? `Topic ${topicIndex + 1} of ${topics.length}` : 'Lesson reading'}{topic ? ` · ${status}` : ''}</Text></View>
      <Pressable accessibilityRole="button" accessibilityLabel={bookmarked ? 'Unsave lesson' : 'Save lesson'} accessibilityState={{ selected: bookmarked }} disabled={savingBookmark || !topic} onPress={() => void toggleBookmark()} style={s.iconButton}><Text style={s.star}>{bookmarked ? '★' : '☆'}</Text></Pressable>
    </View>
    <View accessible accessibilityRole="progressbar" accessibilityLabel="Reading progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(reading * 100)} accessibilityValue={{ min: 0, max: 100, now: Math.round(reading * 100) }} style={s.progress}><ProgressFill fraction={reading} color="#2E95DF"/></View>
    <View style={s.reader}>
      <ScrollView testID="lesson-reading-scroll" ref={scroll} contentContainerStyle={s.content} keyboardShouldPersistTaps="handled" scrollEventThrottle={100} onScroll={event => {
        const { contentOffset, contentSize, layoutMeasurement } = event.nativeEvent
        const distance = contentSize.height - layoutMeasurement.height
        setReading(distance > 0 ? Math.max(0, Math.min(1, contentOffset.y / distance)) : 1)
      }}>
        {error ? <View><Text accessibilityRole="alert" style={s.error}>{error}</Text><Pressable accessibilityRole="button" onPress={() => setRevision(value => value + 1)} style={s.primary}><Text style={s.primaryText}>Try again</Text></Pressable></View> : !topic || !document ? <ActivityIndicator accessibilityLabel="Opening lesson" color="#2E95DF" style={{ marginTop: 50 }}/> : <View testID="lesson-document" onLayout={event => setArticleWidth(event.nativeEvent.layout.width)}>
          <View style={s.meta}><Text style={s.notesLabel}>CLOUD NOTES</Text>{topic.duration_minutes ? <Text style={s.metaText}>{topic.duration_minutes} min read</Text> : null}{saved ? <Text style={s.sync}>PROGRESS SYNCED</Text> : null}</View>
          {!document.containsTitle ? <Text accessibilityRole="header" style={s.title}>{topic.title}</Text> : null}
          {document.html ? <LessonArticle html={document.html} width={articleWidth} media={document.media} paused={botOpen} onLink={openLink}/> : document.sections.length ? document.sections.map(section => <View key={section.id} testID={`lesson-section-${section.id}`} style={s.section}>
            <Text accessibilityRole="header" style={s.sectionTitle}>{section.title}</Text>
            {section.text ? <Text selectable style={s.body}>{section.text}</Text> : null}
            {section.terms?.map((term, index) => <View key={`${term}:${index}`} style={s.term}><Text style={s.termNumber}>{String(index + 1).padStart(2, '0')}</Text><Text selectable style={s.termText}>{term}</Text></View>)}
          </View>) : <Text style={s.body}>This lesson has no published reading content yet.</Text>}
          <View testID="lesson-study-help" style={s.studyHelp}><View style={s.studyHeading}><Icon name="chat" size={20} color="#2D80BC"/><Text accessibilityRole="header" style={s.studyTitle}>Study help</Text></View><Text style={s.studyCopy}>Ask about {topic.title} in clear, beginner-friendly language.</Text>
            <Pressable accessibilityRole="button" accessibilityLabel="Explain in simple English" onPress={() => ask(prompts[0].text)} style={s.helpAction}><Text style={s.helpText}>Explain in simple English</Text><Text style={s.helpText}>→</Text></Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel="Show a real-world example" onPress={() => ask(prompts[1].text)} style={s.helpAction}><Text style={s.helpText}>Show a real-world example</Text><Text style={s.helpText}>→</Text></Pressable>
          </View>
          {topic.documentation_links?.length ? <View style={s.section}><Text accessibilityRole="header" style={s.sectionTitle}>Official documentation</Text>{topic.documentation_links.map((link, index) => <Pressable key={`${link.url}:${index}`} accessibilityRole="link" onPress={() => void openLink(link.url)} style={s.resource}><Icon name="book" size={19} color="#2D80BC"/><Text style={s.resourceText}>{link.title}</Text><Text style={s.helpText}>↗</Text></Pressable>)}</View> : null}
          {notice ? <Text accessibilityRole="alert" style={s.notice}>{notice}</Text> : null}
        </View>}
      </ScrollView>
      {topic && !error ? <LessonStudyBot key={`${pathId}:${topicId}`} pathId={pathId} topicId={topicId} topicTitle={topic.title} open={botOpen} initialQuestion={question} onOpen={() => setBotOpen(true)} onClose={closeBot}/> : null}
    </View>
    {topic && !error ? <View style={s.footer}><Pressable accessibilityRole="button" accessibilityLabel="Take topic quiz" onPress={() => router.push({ pathname: '/quiz/[pathId]/[topicId]', params: { pathId, topicId } })} style={s.primary}><Icon name="check" size={18} color="#FFFFFF"/><Text style={s.primaryText}>Take topic quiz</Text><Text style={s.primaryText}>→</Text></Pressable>{status === 'Mastered' && nextTopic ? <Pressable accessibilityRole="button" onPress={() => router.replace({ pathname: '/lesson/[pathId]/[topicId]', params: { pathId, topicId: nextTopic.id } })} style={s.nextTopic}><Text style={s.helpText}>Continue to next topic →</Text></Pressable> : null}</View> : null}
  </SafeAreaView>
}
const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#FFFFFF' }, grow: { flex: 1, minWidth: 0 }, top: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 10, paddingVertical: 9, backgroundColor: '#FFFFFF' }, iconButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 14 }, back: { color: '#70829B', fontSize: 30 }, star: { color: '#2E95DF', fontSize: 27 }, course: { color: '#26344A', fontSize: 14, lineHeight: 20, fontWeight: '700' }, subheading: { color: '#7B8BA1', fontSize: 10, lineHeight: 16, marginTop: 2 }, progress: { height: 3, backgroundColor: '#E8EEF6' }, reader: { flex: 1 }, content: { padding: 20, paddingBottom: 98 }, meta: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 16 }, notesLabel: { color: '#2C80BB', fontSize: 9, fontWeight: '700', letterSpacing: 1 }, metaText: { color: '#7E8CA0', fontSize: 10 }, sync: { color: '#428A72', fontSize: 9, fontWeight: '600' }, title: { color: '#202A3D', fontSize: 27, lineHeight: 35, fontWeight: '700', letterSpacing: -.5, marginBottom: 24 }, section: { marginBottom: 26 }, sectionTitle: { color: '#26344A', fontSize: 21, lineHeight: 29, fontWeight: '700', marginBottom: 13 }, body: { color: '#42536A', fontSize: 16, lineHeight: 28 }, term: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, marginBottom: 12 }, termNumber: { color: '#2E95DF', fontSize: 11, lineHeight: 23, fontWeight: '700' }, termText: { flex: 1, minWidth: 0, color: '#42536A', fontSize: 15, lineHeight: 24 },
  studyHelp: { padding: 16, borderRadius: 18, backgroundColor: '#EFF6FD', borderWidth: 1, borderColor: '#DDEAF7', marginTop: 10, marginBottom: 28 }, studyHeading: { flexDirection: 'row', alignItems: 'center', gap: 9 }, studyTitle: { color: '#2C547A', fontSize: 16, fontWeight: '700' }, studyCopy: { color: '#6D839B', fontSize: 12, lineHeight: 20, marginTop: 8, marginBottom: 8 }, helpAction: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, minHeight: 44, paddingVertical: 9 }, helpText: { color: '#2C80BB', fontSize: 12, lineHeight: 19, fontWeight: '600', flexShrink: 1 }, resource: { minHeight: 54, paddingVertical: 12, flexDirection: 'row', alignItems: 'center', gap: 12, borderBottomWidth: 1, borderColor: '#E5ECF4' }, resourceText: { flex: 1, minWidth: 0, color: '#3A6085', fontSize: 14, lineHeight: 23 }, footer: { paddingHorizontal: 16, paddingVertical: 12, borderTopWidth: 1, borderColor: '#E3EAF3', backgroundColor: '#FFFFFF' }, primary: { minHeight: 50, borderRadius: 15, paddingHorizontal: 16, backgroundColor: '#2E95DF', borderBottomWidth: 3, borderColor: '#197DBF', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10 }, primaryText: { color: '#FFFFFF', fontSize: 14, fontWeight: '700' }, nextTopic: { minHeight: 40, alignItems: 'center', justifyContent: 'center', paddingTop: 5 }, error: { color: '#B13D3D', fontSize: 14, lineHeight: 23, marginBottom: 20 }, notice: { color: '#A36B19', fontSize: 12, lineHeight: 20, marginTop: 16 },
})
export default accountScoped(LessonScreen)
