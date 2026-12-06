import { useCallback, useEffect, useRef, useState } from 'react'
import { AppState } from 'react-native'
import { useFocusEffect } from 'expo-router'
import { useAuth } from '@/contexts/AuthContext'
import { aiAvailability, getAIUsage, requestAI, type AIContext, type AIHistory, type AIUsage } from '@/services/ai'

export type TutorMessage = AIHistory & { complete: boolean }

/** One transport/usage lifecycle for lesson chat and saved-answer explanations. */
export function useAIConversation(context: AIContext, active: boolean) {
  const { user } = useAuth()
  const [usage, setUsage] = useState<AIUsage | null>(null), [messages, setMessages] = useState<TutorMessage[]>([])
  const [draft, setDraft] = useState(''), [loading, setLoading] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState('')
  const [conversation, setConversation] = useState<string>()
  const request = useRef<AbortController | null>(null), live = useRef(true), visible = useRef(active), usageRevision = useRef(0)
  const appActive = useRef(AppState.currentState !== 'background' && AppState.currentState !== 'inactive'), focused = useRef(true)
  visible.current = active
  const stop = useCallback(() => request.current?.abort(), [])
  useEffect(() => { live.current = true; return () => { live.current = false; usageRevision.current++; stop() } }, [stop])
  useFocusEffect(useCallback(() => { focused.current = true; return () => { focused.current = false; stop() } }, [stop]))
  useEffect(() => {
    const subscription = AppState.addEventListener('change', state => { appActive.current = state === 'active'; if (!appActive.current) stop() })
    return () => subscription.remove()
  }, [stop])
  const reload = useCallback(async (clearError = false) => {
    if (!user) return
    const revision = ++usageRevision.current
    setLoading(true); if (clearError) setError('')
    try { const next = await getAIUsage(user.learner_id); if (live.current && revision === usageRevision.current) setUsage(next) }
    catch (reason) { if (live.current && revision === usageRevision.current) setError(reason instanceof Error ? reason.message : 'Could not check AI availability.') }
    finally { if (live.current && revision === usageRevision.current) setLoading(false) }
  }, [user?.learner_id])
  useEffect(() => { if (active) void reload(); else stop() }, [active, reload, stop])
  const send = useCallback(async (raw: string) => {
    const question = raw.trim()
    if (!user || !usage || aiAvailability(usage) || request.current || !question || !visible.current || !appActive.current || !focused.current) return
    const controller = new AbortController(); request.current = controller
    const previous = messages.filter(item => item.complete).map(({ role, content }) => ({ role, content }))
    setBusy(true); setError(''); setDraft('')
    setMessages(old => [...old, { role: 'user', content: question, complete: true }, { role: 'assistant', content: '', complete: false }])
    let answer = ''
    const update = (complete: boolean) => { if (live.current && !controller.signal.aborted) setMessages(old => [...old.slice(0, -1), { role: 'assistant', content: answer, complete }]) }
    try {
      await requestAI(context, question, previous, conversation, event => {
        if (controller.signal.aborted || !live.current) return
        if ((event.event === 'meta' || event.event === 'done') && typeof event.data !== 'string' && typeof event.data.conversation_id === 'string') setConversation(event.data.conversation_id)
        if (event.event === 'delta') { answer += typeof event.data === 'string' ? event.data : String(event.data.text ?? ''); update(false) }
        if (event.event === 'done') {
          if (typeof event.data !== 'string' && typeof event.data.answer === 'string') answer = event.data.answer
          const incomplete = typeof event.data !== 'string' && Boolean(event.data.incomplete)
          update(!incomplete)
          if (incomplete) setError('The answer reached its output limit. You can ask a shorter follow-up.')
        }
      }, controller.signal)
    } catch (reason) { if (live.current && !controller.signal.aborted) setError(reason instanceof Error ? reason.message : 'Could not complete AI help.') }
    finally {
      if (request.current === controller) {
        request.current = null
        if (live.current) { setBusy(false); if (visible.current && appActive.current && focused.current) void reload() }
      }
    }
  }, [user?.id, usage, messages, conversation, context, reload])
  return { usage, messages, draft, setDraft, loading, busy, error, send, stop, reload, blocked: usage ? aiAvailability(usage) : '' }
}
