const NativeReadableStream: typeof globalThis.ReadableStream = require('node:stream/web').ReadableStream
const { TextDecoder, TextEncoder } = require('node:util') as { TextDecoder: typeof globalThis.TextDecoder; TextEncoder: typeof globalThis.TextEncoder }
import { readAIEvents } from '@/domain/sse'
Object.assign(globalThis, { TextDecoder, TextEncoder })
const encode = new TextEncoder()
function response(parts: Uint8Array[]) { return { body: new NativeReadableStream<Uint8Array>({ start(controller) { parts.forEach(part => controller.enqueue(part)); controller.close() } }) } as unknown as Response }
it('decodes split UTF-8 and SSE frames and accepts a final done event without an empty line', async () => {
  const text = 'event: delta\r\ndata: {"text":"Learn ☁"}\r\n\r\nevent: done\ndata: {"answer":"Learn ☁"}'
  const bytes = encode.encode(text), received: unknown[] = []
  await readAIEvents(response([...bytes].map(byte => Uint8Array.of(byte))), event => received.push(event))
  expect(received).toEqual([{ event: 'delta', data: { text: 'Learn ☁' } }, { event: 'done', data: { answer: 'Learn ☁' } }])
})
it('rejects an interrupted response instead of presenting a partial answer as finished', async () => {
  await expect(readAIEvents(response([encode.encode('event: delta\ndata: {"text":"Partial"}\n\n')]), () => {})).rejects.toThrow('before the answer was complete')
})
it('surfaces backend stream errors after receiving partial text', async () => {
  await expect(readAIEvents(response([encode.encode('event: delta\ndata: {"text":"Partial"}\n\nevent: error\ndata: {"message":"No tokens remain"}\n\n')]), () => {})).rejects.toThrow('No tokens remain')
})
