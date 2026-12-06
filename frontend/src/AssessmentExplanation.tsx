import { useEffect, useRef, useState } from 'react'
import { Sparkles } from 'lucide-react'
import type { AiStreamEvent } from './api'
import MarkdownMessage from './MarkdownMessage'

export default function AssessmentExplanation({ load, onUsageChanged }: {
  load: (onEvent: (event: AiStreamEvent) => void, signal: AbortSignal) => Promise<void>
  onUsageChanged?: () => void
}) {
  const [text, setText] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const request = useRef<AbortController | null>(null)

  useEffect(() => () => { request.current?.abort() }, [])

  const explain = async () => {
    if (request.current || text) return
    const controller = new AbortController()
    request.current = controller
    setLoading(true)
    setError('')
    let answer = ''
    try {
      await load(event => {
        if (controller.signal.aborted) return
        if (event.event === 'delta') {
          answer += typeof event.data === 'string' ? event.data : String(event.data.text ?? '')
          setText(answer)
        } else if (event.event === 'done' && typeof event.data !== 'string' && typeof event.data.answer === 'string') {
          answer = event.data.answer
          setText(answer)
        }
      }, controller.signal)
      if (!answer && !controller.signal.aborted) setError('The explanation was empty. Please try again.')
    } catch (reason) {
      if (!controller.signal.aborted) {
        setText('')
        setError(reason instanceof Error ? reason.message : 'Could not load the explanation.')
      }
    } finally {
      request.current = null
      if (!controller.signal.aborted) {
        setLoading(false)
        onUsageChanged?.()
      }
    }
  }

  return <div className="adv-answer-ai-response">
    {(!text || loading) && <button className="button subtle-button" type="button" disabled={loading} onClick={() => void explain()}>
      <Sparkles size={15}/>{loading ? 'Explaining…' : 'Explain with AI'}
    </button>}
    {text && <div className="challenge-explanation" aria-live="polite" aria-busy={loading}>
      <b>AI explanation</b><MarkdownMessage content={text}/>
    </div>}
    {error && <p role="alert" className="feature-error">{error}</p>}
  </div>
}
