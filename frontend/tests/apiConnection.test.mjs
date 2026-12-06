import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'
const vite = await createServer({ configFile: new URL('../vite.config.ts', import.meta.url).pathname, server: { middlewareMode: true, hmr: false }, appType: 'custom' })
after(() => vite.close())
const { probeApiConnection } = await vite.ssrLoadModule('/src/apiConnection.ts')

test('API reachability succeeds even when browser network detection says offline', async () => {
  const original = globalThis.fetch
  globalThis.fetch = async (url, options) => {
    assert.match(String(url), /\/health\/ready$/)
    assert.equal(options.cache, 'no-store')
    return new Response(JSON.stringify({ status: 'ready', database: 'ok' }))
  }
  try { assert.equal(await probeApiConnection(), true) } finally { globalThis.fetch = original }
})

test('an unavailable backend is offline and a later successful probe recovers', async () => {
  const original = globalThis.fetch
  try {
    globalThis.fetch = async () => { throw new Error('Network down') }
    assert.equal(await probeApiConnection(), false)
    globalThis.fetch = async () => new Response(JSON.stringify({ status: 'ready', database: 'ok' }))
    assert.equal(await probeApiConnection(), true)
  } finally { globalThis.fetch = original }
})

test('connection checks reject database failures and enforce a timeout', async () => {
  const original = globalThis.fetch
  try {
    globalThis.fetch = async () => new Response(JSON.stringify({ error: { message: 'Unavailable' } }), { status: 503 })
    assert.equal(await probeApiConnection(), false)
    globalThis.fetch = async (_url, init) => new Promise((_resolve, reject) => init.signal.addEventListener('abort', () => reject(new Error('Aborted')), { once: true }))
    assert.equal(await probeApiConnection(15), false)
  } finally { globalThis.fetch = original }
})
