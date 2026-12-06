export type AIEvent = { event: string; data: Record<string, unknown> | string }
/** Incremental SSE decoder: CRLF, UTF-8 chunk boundaries and multiline data are valid. */
export async function readAIEvents(response: Response, receive: (event: AIEvent) => void) {
  if (!response.body) throw new Error('The AI response could not be read. Please try again.')
  const reader = response.body.getReader(), decoder = new TextDecoder()
  let buffer = '', complete = false
  const dispatch = (frame: string) => {
    let event = 'message'; const data: string[] = []
    for (const line of frame.split(/\r?\n/)) {
      if (line.startsWith('event:')) event = line.slice(6).trim()
      else if (line.startsWith('data:')) data.push(line.slice(5).trimStart())
    }
    if (!data.length) return
    const raw = data.join('\n')
    let value: AIEvent['data'] = raw
    try { const parsed: unknown = JSON.parse(raw); if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) value = parsed as Record<string, unknown>; else if (typeof parsed === 'string') value = parsed } catch { /* text deltas are allowed */ }
    if (event === 'error') throw new Error(typeof value === 'string' ? value : String(value.message ?? 'AI help could not finish. Please try again.'))
    receive({ event, data: value })
    if (event === 'done') complete = true
  }
  try {
    while (!complete) {
      const chunk = await reader.read()
      buffer += decoder.decode(chunk.value, { stream: !chunk.done })
      if (buffer.length > 1024 * 1024) throw new Error('The AI response was too large. Try a shorter question.')
      const frames = buffer.split(/\r?\n\r?\n/); buffer = frames.pop() ?? ''
      for (const frame of frames) { dispatch(frame); if (complete) break }
      if (chunk.done) { if (buffer.trim() && !complete) dispatch(buffer); break }
    }
    if (!complete) throw new Error('The AI connection ended before the answer was complete. You can try again.')
  } finally { if (!complete) await reader.cancel().catch(() => {}); reader.releaseLock() }
}
