import { MotionPressable as Pressable, Reveal, ThinkingDots } from '@/components/Motion'
import { useState } from 'react'
import { ActivityIndicator, StyleSheet, Text, TextInput, View } from 'react-native'
import { useAuth } from '@/contexts/AuthContext'
import type { AIContext } from '@/services/ai'
import { useAIConversation } from '@/hooks/useAIConversation'
import { palette as p } from '@/theme/palette'
import { MarkdownText } from './MarkdownText'
import { Icon } from './Icon'
type Props = { context: AIContext; prompt?: string; title?: string; initiallyOpen?: boolean }
export function AIHelp(props: Props) {
  const { user } = useAuth()
  const key = props.context.kind === 'lesson' ? `${props.context.pathId}:${props.context.topicId}` : `${props.context.challengeId}:${props.context.questionId}`
  return <AIHelpSession key={`${user?.id}:${key}`} {...props}/>
}
function AIHelpSession({ context, prompt, title = 'Ask AI tutor', initiallyOpen = false }: Props) {
  const [open, setOpen] = useState(initiallyOpen)
  const { usage, messages, draft, setDraft, loading, busy, error, send, stop, reload, blocked } = useAIConversation(context, open)
  return <View style={s.panel}>
    <Pressable accessibilityRole="button" accessibilityLabel={title} accessibilityState={{ expanded: open }} aria-expanded={open} onPress={() => { if (open) stop(); setOpen(value => !value) }} style={s.toggle}><View style={s.aiIcon}><Icon name="bolt" color="#7461BB" size={18}/></View><Text style={s.heading}>{title}</Text><Text style={s.chevron}>{open ? '⌃' : '⌄'}</Text></Pressable>
    {open ? <Reveal style={s.body}>
      <Text style={s.caption}>{context.kind === 'lesson' && context.purpose !== 'exam_review' ? 'Help with the lesson you are reading.' : 'Help understanding this saved result.'}</Text>
      {loading ? <ActivityIndicator accessibilityLabel="Checking AI availability" color={p.primary}/> : usage ? <Text style={s.usage}>{usage.total_tokens_remaining.toLocaleString()} daily tokens remaining</Text> : null}
      {blocked ? <Text accessibilityRole="alert" style={s.caption}>{blocked}</Text> : null}
      {messages.map((message, i) => <View key={i} style={[s.message, message.role === 'user' && s.userMessage]}><Text style={s.role}>{message.role === 'user' ? 'You' : 'AI tutor'}</Text>{message.content ? <MarkdownText text={message.content}/> : busy ? <ThinkingDots/> : <Text style={s.caption}>No completed response.</Text>}{message.role === 'assistant' && message.content && !message.complete && !busy ? <Text style={s.caption}>Partial answer</Text> : null}</View>)}
      {error ? <Text accessibilityRole="alert" style={s.error}>{error}</Text> : null}
      {busy ? <Pressable accessibilityRole="button" onPress={() => stop()} style={s.secondary}><Text style={s.secondaryText}>Stop response</Text></Pressable> : usage && !blocked ? <>
        {prompt || context.kind === 'challenge' ? <Pressable accessibilityRole="button" disabled={loading} onPress={() => void send(prompt ?? 'Explain this saved answer.')} style={s.primary}><Text style={s.primaryText}>{messages.length ? 'Explain again' : 'Generate explanation'}</Text></Pressable> : <>
          {!messages.length ? <View style={s.suggestions}>{['Explain simply', 'Show an example'].map(value => <Pressable key={value} accessibilityRole="button" onPress={() => void send(value)} style={s.suggestion}><Text style={s.secondaryText}>{value}</Text></Pressable>)}</View> : null}
          <TextInput accessibilityLabel="Ask your AI tutor" value={draft} onChangeText={setDraft} placeholder="What would you like to understand?" multiline maxLength={2000} style={s.input}/>
          <Pressable accessibilityRole="button" disabled={!draft.trim() || loading} onPress={() => void send(draft.trim())} style={[s.primary, !draft.trim() && { opacity: .45 }]}><Text style={s.primaryText}>Ask tutor</Text></Pressable>
        </>}
      </> : !loading ? <Pressable accessibilityRole="button" onPress={() => { void reload(true) }} style={s.secondary}><Text style={s.secondaryText}>Check availability again</Text></Pressable> : null}
      <Text style={s.footnote}>AI guidance supports the published lesson and answer review.</Text>
    </Reveal> : null}
  </View>
}
const s = StyleSheet.create({ panel: { borderWidth: 1, borderColor: '#E2DCF3', backgroundColor: '#FAF9FF', borderRadius: 18, marginTop: 18, overflow: 'hidden' }, toggle: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, minHeight: 58 }, aiIcon: { width: 32, height: 32, borderRadius: 11, backgroundColor: '#EEEAFB', alignItems: 'center', justifyContent: 'center' }, heading: { flex: 1, color: '#685495', fontSize: 14, fontWeight: '600' }, chevron: { color: '#8D7CAD', fontSize: 18 }, body: { paddingHorizontal: 16, paddingBottom: 16 }, caption: { color: p.muted, fontSize: 12, lineHeight: 19, marginBottom: 9 }, usage: { color: '#87789F', fontSize: 10, marginBottom: 12 }, message: { backgroundColor: p.surface, borderRadius: 13, padding: 12, marginBottom: 10 }, userMessage: { backgroundColor: '#EDF3FC' }, role: { color: '#8E819F', fontSize: 10, fontWeight: '700', marginBottom: 5 }, error: { color: p.danger, fontSize: 12, lineHeight: 19, marginBottom: 10 }, primary: { minHeight: 46, backgroundColor: '#7761B5', alignItems: 'center', justifyContent: 'center', borderRadius: 12, padding: 12 }, primaryText: { color: p.surface, fontSize: 13, fontWeight: '700' }, secondary: { minHeight: 44, padding: 10, alignItems: 'center', justifyContent: 'center' }, secondaryText: { color: '#766395', fontSize: 12, fontWeight: '600' }, suggestions: { flexDirection: 'row', gap: 8, marginBottom: 10, flexWrap: 'wrap' }, suggestion: { minHeight: 44, padding: 11, borderRadius: 12, backgroundColor: '#EEEAFB', justifyContent: 'center' }, input: { color: p.ink, fontSize: 14, lineHeight: 21, minHeight: 85, borderWidth: 1, borderColor: '#E1DDEC', borderRadius: 12, backgroundColor: p.surface, padding: 12, marginBottom: 10 }, footnote: { color: '#978CA7', fontSize: 10, lineHeight: 16, marginTop: 12 } })
