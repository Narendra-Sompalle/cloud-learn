import { useEffect, useRef, useState } from 'react'
import { challengeApi } from './challengeApi'
import MarkdownMessage from './MarkdownMessage'

export default function ChallengeAIExplanation({ challengeId, questionId, enabled, blockMessage, onUsageChanged }: {
  challengeId: string; questionId: string; enabled: boolean; blockMessage: string; onUsageChanged?: () => void
}) {
  const [text, setText] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const request = useRef<AbortController | null>(null)
  useEffect(() => () => { request.current?.abort() }, [])
  const explain = async () => {
    if (!enabled || request.current) return
    const controller = new AbortController()
    request.current = controller
    setLoading(true); setError(''); setText('')
    let answer = ''
    try {
      await challengeApi.explain(challengeId, questionId, event => {
        if (controller.signal.aborted) return
        if (event.event === 'delta') {
          answer += typeof event.data === 'string' ? event.data : String(event.data.text ?? '')
          setText(answer)
        } else if (event.event === 'done' && typeof event.data !== 'string') {
          if (typeof event.data.answer === 'string') { answer = event.data.answer; setText(answer) }
          if (event.data.incomplete) setError('The explanation reached the available output limit. You can request another explanation when tokens are available.')
        }
      }, controller.signal)
    } catch (reason) { if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : 'Could not load an explanation.') }
    finally { request.current = null; if (!controller.signal.aborted) { setLoading(false); onUsageChanged?.() } }
  }
  return <div className="challenge-ai-explanation"><button className="button subtle-button" disabled={!enabled || loading} onClick={() => void explain()}>{loading ? 'Loading…' : text ? 'Refresh explanation' : 'Get an explanation'}</button>
    {!enabled && <p className="feature-note">{blockMessage}</p>}
    {loading && <p role="status">{text ? 'Streaming explanation…' : 'Preparing an explanation of the complete question…'}</p>}
    {text && <div className="challenge-explanation" aria-live="polite" aria-busy={loading}><b>Explanation</b><MarkdownMessage content={text}/></div>}
    {error && <p className="feature-error" role="alert">{error}</p>}
  </div>
}
