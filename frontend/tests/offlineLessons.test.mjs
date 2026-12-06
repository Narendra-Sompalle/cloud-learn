import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'

const vite = await createServer({ configFile: new URL('../vite.config.ts', import.meta.url).pathname, server: { middlewareMode: true, hmr: false }, appType: 'custom' })
const offline = await vite.ssrLoadModule('/src/offlineLessons.ts')
const { default: OfflineLessons, DeviceLessonLibrary } = await vite.ssrLoadModule('/src/OfflineLessons.tsx')
const { default: LoginScreen } = await vite.ssrLoadModule('/src/LoginScreen.tsx')
after(async () => vite.close())

test('a partial catalog refresh keeps the last saved rich lesson and marks it stale', async () => {
  const oldWindow = globalThis.window, oldDb = globalThis.indexedDB
  const saved = { key: 'owner:topic', learnerId: 'owner', pathId: 'course', topicId: 'topic', title: 'Cloud lesson', updatedAt: '2026-11-13T00:00:00Z', publishedText: 'Keep this lesson', publishedHtml: '<h1>Keep this lesson</h1>', stale: false }
  const values = [saved]
  globalThis.window = { indexedDB: {} }
  globalThis.indexedDB = { open() {
    const request = { result: { close() {}, transaction() {
      const tx = { objectStore() { return {
        getAll() { const result = { result: values }; queueMicrotask(() => { result.onsuccess?.(); tx.oncomplete?.() }); return result },
        put(value) { values[0] = value; const result = {}; queueMicrotask(() => { result.onsuccess?.(); tx.oncomplete?.() }); return result },
      } } }
      return tx
    } } }
    queueMicrotask(() => request.onsuccess?.())
    return request
  } }
  try {
    await offline.refreshOfflineLessons('owner', [{ id: 'course', topics: [{ id: 'topic', contentHtml: '' }] }])
    assert.equal(values[0].publishedHtml, saved.publishedHtml)
    assert.equal(values[0].publishedText, saved.publishedText)
    assert.equal(values[0].stale, true)
  } finally { globalThis.window = oldWindow; globalThis.indexedDB = oldDb }
})

test('offline lesson copies retain lesson text and strip interactive or private content', () => {
  const text = offline.extractOfflineText('<p>Read this</p><script>secret()</script><iframe>embedded</iframe><b>Key idea</b>')
  assert.equal(text, 'Read this Key idea')
  const safeHtml = offline.safeOfflineLessonHtml('<h2>Lesson heading</h2><p onclick="bad()">Lesson paragraph</p><script>secret()</script><button>Quiz question</button>')
  assert.match(safeHtml, /<h2>Lesson heading<\/h2>/)
  assert.match(safeHtml, /Lesson paragraph/)
  assert.doesNotMatch(safeHtml, /secret\(\)|Quiz question|onclick=/)
  const saved = offline.makeOfflineLesson('learner-a', { id: 'path-a', name: 'Path A' }, {
    id: 'topic-a', title: 'Lesson A', duration: '10 min', summary: 'Summary', example: 'Example',
    keyTerms: ['Cloud'], contentHtml: '<p>Published lesson</p>', questions: [{ prompt: 'Must not save quiz' }],
  })
  assert.equal(saved.learnerId, 'learner-a')
  assert.equal(saved.publishedText, 'Published lesson')
  assert.match(saved.publishedHtml, /<p>Published lesson<\/p>/)
  assert.equal(Object.hasOwn(saved, 'questions'), false)
  assert.ok(saved.sizeBytes > 0)
  const updated = offline.makeOfflineLesson('learner-a', { id: 'path-a', name: 'Path A' }, {
    id: 'topic-a', title: 'Lesson A', duration: '10 min', summary: 'Changed summary', example: 'Example',
    keyTerms: ['Cloud'], contentHtml: '<p>Published lesson</p>',
  }, saved)
  assert.notEqual(updated.updatedAt, saved.updatedAt)
  assert.equal(updated.stale, false)
})

test('offline saved lesson list explains empty state and excludes network requirement', () => {
  const markup = renderToStaticMarkup(React.createElement(OfflineLessons, { learnerId: 'learner-a' }))
  assert.match(markup, /Saved lessons/)
  assert.match(markup, /Loading saved lessons/)
  assert.match(markup, /on this device/i)
})

test('sign-in screen offers local saved lessons and the signed-out reader has a return action', () => {
  const login = renderToStaticMarkup(React.createElement(LoginScreen, { onContinue() {}, offlineLessonCount: 2, onOpenOffline() {} }))
  assert.match(login, /Read saved lessons \(2\)/)
  assert.match(login, /without signing in/)
  const noSaved = renderToStaticMarkup(React.createElement(LoginScreen, { onContinue() {} }))
  assert.doesNotMatch(noSaved, /Read saved lessons/)
  const library = renderToStaticMarkup(React.createElement(DeviceLessonLibrary, { learnerId: 'learner-a', onSignIn() {} }))
  assert.match(library, /Back to sign in/)
  assert.match(library, /You’re signed out/)
  assert.match(library, /Saved lessons/)
  assert.doesNotMatch(library, /Mock test|My profile|AI usage/)
})

test('stored lessons can be read without authentication or network and remain scoped to their learner', async () => {
  const previousWindow = globalThis.window
  const previousIndexedDB = globalThis.indexedDB
  const previousFetch = globalThis.fetch
  const rows = [
    { key: 'learner-a:topic-a', learnerId: 'learner-a', topicId: 'topic-a', title: 'Saved lesson A', updatedAt: '2026-11-11T10:00:00Z' },
    { key: 'learner-b:topic-b', learnerId: 'learner-b', topicId: 'topic-b', title: 'Saved lesson B', updatedAt: '2026-11-11T11:00:00Z' },
  ]
  try {
    globalThis.window = { indexedDB: {} }
    globalThis.fetch = () => { throw new Error('Network is offline and no account is signed in') }
    globalThis.indexedDB = { open() {
      const request = {}
      request.result = { close() {}, transaction() {
        const transaction = { objectStore() { return { getAll() {
          const reading = { result: rows }
          queueMicrotask(() => { reading.onsuccess(); transaction.oncomplete() })
          return reading
        } } } }
        return transaction
      } }
      queueMicrotask(() => request.onsuccess())
      return request
    } }
    assert.deepEqual((await offline.listOfflineLessons('learner-a')).map(row => row.title), ['Saved lesson A'])
    assert.deepEqual((await offline.listOfflineLessons('learner-b')).map(row => row.title), ['Saved lesson B'])
    assert.deepEqual(await offline.listOfflineLessons('another-learner'), [])
    // Reopening local storage does not consume or remove either account's copies.
    assert.equal((await offline.listOfflineLessons('learner-a')).length, 1)
    assert.equal(rows.length, 2)
  } finally {
    globalThis.window = previousWindow
    globalThis.indexedDB = previousIndexedDB
    globalThis.fetch = previousFetch
  }
})

test('offline save waits for transaction commit and surfaces an aborted write', async () => {
  const previousWindow = globalThis.window
  const previousIndexedDB = globalThis.indexedDB
  const previousFetch = globalThis.fetch
  let writeTransaction
  let writeSucceeded
  let signalWrite
  const setup = () => {
    writeSucceeded = new Promise(resolve => { signalWrite = resolve })
    globalThis.window = { indexedDB: {} }
    globalThis.fetch = () => { throw new Error('Network unavailable') }
    globalThis.indexedDB = { open() {
      const open = {}
      const db = { close() {}, transaction(_store, mode) {
        const transaction = { objectStore() { return {
          getAll() { const request = { result: [] }; queueMicrotask(() => { request.onsuccess(); transaction.oncomplete() }); return request },
          put(value) { const request = { result: value.key }; writeTransaction = transaction; queueMicrotask(() => { request.onsuccess(); signalWrite() }); return request },
        } } }
        return transaction
      } }
      queueMicrotask(() => { open.result = db; open.onsuccess() })
      return open
    } }
  }
  const path = { id: 'path-a', name: 'Path A' }
  const topic = { id: 'topic-a', title: 'Lesson A', duration: '10 min', summary: 'Summary', example: 'Example', keyTerms: [], contentHtml: '<h2>Saved content</h2>' }
  try {
    setup()
    let resolved = false
    const saving = offline.saveOfflineLesson('learner-a', path, topic).then(row => { resolved = true; return row })
    await writeSucceeded
    assert.equal(resolved, false)
    writeTransaction.oncomplete()
    assert.equal((await saving).title, 'Lesson A')
    setup()
    const failed = offline.saveOfflineLesson('learner-a', path, topic)
    await writeSucceeded
    writeTransaction.error = new Error('Storage quota exceeded')
    writeTransaction.onabort()
    await assert.rejects(failed, /Storage quota exceeded/)
  } finally {
    globalThis.window = previousWindow
    globalThis.indexedDB = previousIndexedDB
    globalThis.fetch = previousFetch
  }
})


