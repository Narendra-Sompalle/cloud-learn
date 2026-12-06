import { MotionPressable as Pressable } from '@/components/Motion'
import { useState } from 'react'
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native'
import { getLearnerCatalog, pathTitle, pathTopics } from '@/services/api'
import type { CatalogPath } from '@/types/catalog'
import { AIHelp } from './AIHelp'
import { palette as p } from '@/theme/palette'
export function reviewPrompt(question: unknown, selected: unknown, correct: unknown, explanation?: string | null) {
  return ('Explain this submitted practice question and my saved result. Explain why the correct response is right and address each answer area.\n' + JSON.stringify({ question, my_answer: selected, correct_answer: correct, published_explanation: explanation })).slice(0, 15500)
}
export function QuestionAIHelp({ question, selected, correct, explanation, examCode }: { question: { concept?: string }; selected: unknown; correct: unknown; explanation?: string | null; examCode?: string | null }) {
  const [open, setOpen] = useState(false), [loading, setLoading] = useState(false), [error, setError] = useState('')
  const [paths, setPaths] = useState<CatalogPath[]>([]), [course, setCourse] = useState<CatalogPath | null>(null), [topicId, setTopicId] = useState('')
  const load = async () => {
    if (loading) return
    setOpen(true); setLoading(true); setError('')
    try {
      const paths = await getLearnerCatalog(); setPaths(paths)
      const exact = paths.flatMap(path => pathTopics(path).filter(topic => topic.title.trim().toLowerCase() === question.concept?.trim().toLowerCase()).map(topic => ({ path, topic })))
      if (exact.length === 1) { setCourse(exact[0].path); setTopicId(exact[0].topic.id) }
      else {
        const matching = paths.filter(path => path.credentials?.some(item => examCode && (item.code ?? item.exam_code)?.toLowerCase() === examCode.toLowerCase()))
        if (matching.length === 1 || paths.length === 1) setCourse(matching[0] ?? paths[0])
      }
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not load related lessons.') }
    finally { setLoading(false) }
  }
  if (course && topicId) return <AIHelp initiallyOpen title="AI explanation" context={{ kind: 'lesson', pathId: course.id, topicId, purpose: 'exam_review' }} prompt={reviewPrompt(question, selected, correct, explanation)}/>
  return <View style={s.wrap}><Pressable accessibilityRole="button" accessibilityLabel="AI explanation" accessibilityState={{ expanded: open }} onPress={() => open ? setOpen(false) : void load()} style={s.toggle}><Text style={s.title}>AI explanation</Text><Text style={s.title}>{open ? '⌃' : '⌄'}</Text></Pressable>{open ? <View style={s.body}>
    <Text style={s.copy}>Choose the related lesson so the tutor has the right course context.</Text>
    {loading ? <ActivityIndicator color={p.primary}/> : null}
    {error ? <><Text accessibilityRole="alert" style={s.error}>{error}</Text><Pressable accessibilityRole="button" onPress={() => void load()} style={s.choice}><Text>Try again</Text></Pressable></> : null}
    {!loading && !course ? paths.map(path => <Pressable key={path.id} accessibilityRole="button" onPress={() => setCourse(path)} style={s.choice}><Text style={s.label}>{pathTitle(path)} ›</Text></Pressable>) : null}
    {!loading && course ? <><Text style={s.course}>{pathTitle(course)}</Text>{pathTopics(course).map(topic => <Pressable key={topic.id} accessibilityRole="button" onPress={() => setTopicId(topic.id)} style={s.choice}><Text style={s.label}>{topic.title} ›</Text></Pressable>)}{!pathTopics(course).length ? <Text style={s.copy}>This course has no published lessons yet.</Text> : null}</> : null}
    {!loading && !error && !paths.length ? <Text style={s.copy}>No related lessons are available. The published answer explanation is still available above.</Text> : null}
  </View> : null}</View>
}
const s = StyleSheet.create({ wrap: { borderWidth: 1, borderColor: '#E2DCF3', borderRadius: 17, backgroundColor: '#FAF9FF', marginTop: 16 }, toggle: { flexDirection: 'row', justifyContent: 'space-between', padding: 15, minHeight: 50 }, title: { color: '#766395', fontSize: 13, fontWeight: '600' }, body: { padding: 14, paddingTop: 0 }, copy: { color: p.muted, fontSize: 12, lineHeight: 20, marginBottom: 10 }, choice: { minHeight: 44, padding: 12, marginBottom: 6, borderRadius: 12, backgroundColor: p.surface }, label: { color: p.text, fontSize: 13 }, course: { color: p.ink, fontWeight: '600', fontSize: 13, marginBottom: 9 }, error: { color: p.danger, fontSize: 12, marginBottom: 8 } })
