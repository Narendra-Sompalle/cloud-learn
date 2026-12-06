import { useEffect, useMemo, useRef, useState } from 'react'
import { ActivityIndicator, KeyboardAvoidingView, Modal, Platform, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native'
import { useFocusEffect } from 'expo-router'
import { useCallback } from 'react'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useReducedMotion } from '@/hooks/useReducedMotion'
import { useAIConversation } from '@/hooks/useAIConversation'
import { studyPrompts } from '@/domain/lesson-document'
import { Float, MotionPressable as Pressable, ThinkingDots } from './Motion'
import { StudyBotAvatar } from './StudyBotAvatar'
import { MarkdownText } from './MarkdownText'

export type StudyQuestion = { id: number; text: string }
export function LessonStudyBot({ pathId, topicId, topicTitle, open, initialQuestion, onOpen, onClose }: {
  pathId: string; topicId: string; topicTitle: string; open: boolean; initialQuestion?: StudyQuestion; onOpen: () => void; onClose: () => void
}) {
  const context = useMemo(() => ({ kind: 'lesson' as const, pathId, topicId }), [pathId, topicId])
  const chat = useAIConversation(context, open), reduced = useReducedMotion(), insets = useSafeAreaInsets()
  const prompts = useMemo(() => studyPrompts(topicTitle), [topicTitle])
  const initialSent = useRef<number | undefined>(undefined), greeted = useRef(false), followLatest = useRef(true)
  const messages = useRef<React.ComponentRef<typeof ScrollView>>(null), [latest, setLatest] = useState(false)
  const close = useCallback(() => { chat.stop(); onClose() }, [chat.stop, onClose])
  useFocusEffect(useCallback(() => () => onClose(), [onClose]))
  useEffect(() => {
    if (!open || !chat.usage || chat.loading || chat.blocked || chat.busy) return
    if (initialQuestion && initialSent.current !== initialQuestion.id) {
      initialSent.current = initialQuestion.id; greeted.current = true; followLatest.current = true; void chat.send(initialQuestion.text)
    } else if (!greeted.current && !chat.messages.length) {
      greeted.current = true; void chat.send(prompts[0].text)
    }
  }, [open, initialQuestion, chat.usage, chat.loading, chat.blocked, chat.busy, chat.send, chat.messages.length, prompts])
  const scrollLatest = () => { followLatest.current = true; setLatest(false); messages.current?.scrollToEnd({ animated: !reduced }) }
  const send = (text: string) => { followLatest.current = true; void chat.send(text) }
  return <>
    {!open ? <View pointerEvents="box-none" style={s.launcher}><Pressable testID="study-bot-launcher" accessibilityRole="button" accessibilityLabel="Open study bot" onPress={onOpen} style={s.launchButton}><Text style={s.launchLabel}>Ask Bot</Text><Float><View style={s.launchAvatar}><StudyBotAvatar size={42}/></View></Float></Pressable></View> : null}
    <Modal visible={open} transparent animationType={reduced ? 'none' : 'slide'} onRequestClose={close}>
      <KeyboardAvoidingView style={s.overlay} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <Pressable testID="study-bot-backdrop" feedback="none" accessible={false} focusable={false} onPress={close} style={StyleSheet.absoluteFill}/>
        <View testID="study-bot-sheet" accessibilityViewIsModal style={[s.sheet, { paddingBottom: Math.max(12, insets.bottom + 6) }]}>
          <View style={s.header}><View style={s.headerAvatar}><StudyBotAvatar size={38}/></View><View style={s.grow}><Text accessibilityRole="header" style={s.title}>Ask Cloud Learning</Text><Text style={s.subtitle}>Simple English + Real-World Examples</Text></View><Pressable accessibilityRole="button" accessibilityLabel="Minimize study bot" onPress={close} style={s.minimize}><Text style={s.minimizeText}>—</Text></Pressable></View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.prompts} contentContainerStyle={s.promptContent}>{prompts.map(prompt => <Pressable key={prompt.label} accessibilityRole="button" disabled={chat.busy || chat.loading || !chat.usage || Boolean(chat.blocked)} onPress={() => send(prompt.text)} style={[s.chip, (chat.busy || chat.loading || !chat.usage || Boolean(chat.blocked)) && s.disabled]}><Text style={s.chipText}>{prompt.label}</Text></Pressable>)}</ScrollView>
          <ScrollView testID="study-bot-messages" ref={messages} style={s.messages} contentContainerStyle={s.messageContent} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" scrollEventThrottle={100} onScroll={event => {
            const { contentOffset, contentSize, layoutMeasurement } = event.nativeEvent
            const near = contentSize.height - contentOffset.y - layoutMeasurement.height < 48
            followLatest.current = near; setLatest(!near)
          }} onContentSizeChange={() => { if (followLatest.current) messages.current?.scrollToEnd({ animated: false }) }}>
            <View style={s.welcome}><Text style={s.botRole}>CLOUD BOT</Text><Text style={s.welcomeText}>I can help you understand {topicTitle}. Ask me a question about this lesson.</Text></View>
            {chat.messages.map((message, index) => <View key={index} style={[s.message, message.role === 'user' && s.userMessage]}><Text style={s.botRole}>{message.role === 'user' ? 'YOU' : 'CLOUD BOT'}</Text>{message.content ? <MarkdownText text={message.content}/> : chat.busy ? <ThinkingDots/> : <Text style={s.caption}>No completed response. Try asking again.</Text>}{message.role === 'assistant' && message.content && !message.complete && !chat.busy ? <Text style={s.caption}>Partial answer</Text> : null}</View>)}
          </ScrollView>
          {latest ? <Pressable accessibilityRole="button" accessibilityLabel="Scroll to latest message" onPress={scrollLatest} style={s.latest}><Text style={s.chipText}>Latest message ↓</Text></Pressable> : null}
          {chat.loading ? <View style={s.loading}><ActivityIndicator size="small" color="#2E95DF"/><Text style={s.caption}>Checking study help…</Text></View> : null}
          {chat.error ? <Text accessibilityRole="alert" style={s.error}>{chat.error}</Text> : null}
          {chat.blocked ? <Text accessibilityRole="alert" style={s.error}>{chat.blocked}</Text> : null}
          {!chat.loading && !chat.usage ? <Pressable accessibilityRole="button" onPress={() => void chat.reload(true)} style={s.retry}><Text style={s.chipText}>Check availability again</Text></Pressable> : null}
          <View style={s.composer}><TextInput accessibilityLabel="Ask about this lesson" placeholder="Ask a question about this lesson…" placeholderTextColor="#8895A8" multiline maxLength={2000} value={chat.draft} onChangeText={chat.setDraft} editable={Boolean(chat.usage) && !chat.blocked} style={s.input}/>{chat.busy ? <Pressable accessibilityRole="button" accessibilityLabel="Stop response" onPress={chat.stop} style={s.send}><Text style={s.sendText}>■</Text></Pressable> : <Pressable accessibilityRole="button" accessibilityLabel="Send message" disabled={!chat.draft.trim() || !chat.usage || chat.loading || Boolean(chat.blocked)} onPress={() => send(chat.draft)} style={[s.send, (!chat.draft.trim() || !chat.usage || chat.loading || Boolean(chat.blocked)) && s.disabled]}><Text style={s.sendText}>↑</Text></Pressable>}</View>
          <Text numberOfLines={2} style={s.context}>Answers are grounded in {topicTitle}.{chat.usage ? ` ${chat.usage.total_tokens_remaining.toLocaleString()} daily tokens left.` : ''}</Text>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  </>
}

const s = StyleSheet.create({
  grow: { flex: 1, minWidth: 0 }, disabled: { opacity: .45 }, launcher: { position: 'absolute', right: 16, bottom: 14 }, launchButton: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 54, paddingLeft: 13, paddingRight: 3, borderRadius: 28, backgroundColor: '#EAF4FD', borderWidth: 1, borderColor: '#CFE4F4', shadowColor: '#233B5D', shadowOffset: { width: 0, height: 4 }, shadowOpacity: .12, shadowRadius: 12, elevation: 3 }, launchLabel: { color: '#23649A', fontSize: 12, fontWeight: '700' }, launchAvatar: { width: 50, height: 50, borderRadius: 25, backgroundColor: '#25446B', alignItems: 'center', justifyContent: 'center' },
  overlay: { flex: 1, justifyContent: 'flex-end', backgroundColor: '#182B4677' }, sheet: { height: '88%', width: '100%', maxWidth: 520, alignSelf: 'center', borderTopLeftRadius: 24, borderTopRightRadius: 24, overflow: 'hidden', backgroundColor: '#F5F8FC' }, header: { flexDirection: 'row', gap: 9, alignItems: 'center', padding: 12, backgroundColor: '#25446B' }, headerAvatar: { width: 40, height: 40, borderRadius: 14, backgroundColor: '#FFFFFF15', alignItems: 'center', justifyContent: 'center' }, title: { color: '#FFFFFF', fontSize: 17, lineHeight: 23, fontWeight: '700' }, subtitle: { color: '#C6D9EF', fontSize: 10, lineHeight: 16, marginTop: 3 }, minimize: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFFFFF17', borderRadius: 14 }, minimizeText: { color: '#FFFFFF', fontSize: 24 },
  prompts: { flexGrow: 0, flexShrink: 0, backgroundColor: '#FFFFFF' }, promptContent: { padding: 12, gap: 8 }, chip: { minHeight: 42, justifyContent: 'center', borderRadius: 13, paddingHorizontal: 12, backgroundColor: '#EDF4FD', borderWidth: 1, borderColor: '#DBE8F7' }, chipText: { color: '#356C9C', fontSize: 12, fontWeight: '600' }, messages: { flex: 1 }, messageContent: { padding: 14, paddingBottom: 20, gap: 12 }, welcome: { padding: 14, borderRadius: 16, backgroundColor: '#EAF2FC' }, botRole: { color: '#6C83A0', fontSize: 9, fontWeight: '700', letterSpacing: .7, marginBottom: 6 }, welcomeText: { color: '#42536A', fontSize: 14, lineHeight: 23 }, message: { padding: 14, borderRadius: 16, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E4EBF4', marginRight: 12 }, userMessage: { backgroundColor: '#E8F2FC', marginLeft: 12, marginRight: 0 }, caption: { color: '#77869C', fontSize: 11, lineHeight: 18 }, latest: { position: 'absolute', alignSelf: 'center', bottom: 110, paddingVertical: 10, paddingHorizontal: 14, borderRadius: 20, backgroundColor: '#E1EEFC', borderWidth: 1, borderColor: '#BCD5EE' }, loading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 6 }, error: { color: '#AF4F44', fontSize: 12, lineHeight: 19, paddingHorizontal: 16, paddingVertical: 7 }, retry: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  composer: { flexDirection: 'row', alignItems: 'flex-end', gap: 8, paddingHorizontal: 12, paddingTop: 10, borderTopWidth: 1, borderColor: '#DFE7F1', backgroundColor: '#FFFFFF' }, input: { flex: 1, minWidth: 0, minHeight: 48, maxHeight: 110, padding: 12, backgroundColor: '#F2F5FA', borderWidth: 1, borderColor: '#DFE7F1', borderRadius: 15, fontSize: 14, lineHeight: 22, color: '#26344A', textAlignVertical: 'top', outlineWidth: 0 }, send: { width: 48, height: 48, borderRadius: 15, backgroundColor: '#2E95DF', alignItems: 'center', justifyContent: 'center' }, sendText: { color: '#FFFFFF', fontSize: 23, fontWeight: '700' }, context: { paddingHorizontal: 16, paddingTop: 7, fontSize: 10, lineHeight: 16, color: '#8190A5', backgroundColor: '#FFFFFF' },
})
