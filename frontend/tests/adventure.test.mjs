import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'

const vite = await createServer({
  configFile: new URL('../vite.config.ts', import.meta.url).pathname,
  server: { middlewareMode: true, hmr: false },
  appType: 'custom',
})
after(() => vite.close())
const { default: AdventurePath } = await vite.ssrLoadModule(
  '/src/adventure/AdventurePath.tsx',
)
const { default: AdventureShell } = await vite.ssrLoadModule(
  '/src/adventure/AdventureShell.tsx',
)
const { default: LessonToolbar } = await vite.ssrLoadModule(
  '/src/adventure/LessonToolbar.tsx',
)
const { safeLessonPreviewDocument } =
  await vite.ssrLoadModule('/src/safeHtml.ts')
const { api } = await vite.ssrLoadModule('/src/api.ts')
const { AdventureProvider } = await vite.ssrLoadModule(
  '/src/adventure/AdventureState.tsx',
)
const topics = ['Basics', 'Services', 'Security'].map((title, i) => ({
  id: `topic-${i}`,
  title,
  duration: '5 min',
  questions: [],
  docs: [],
  keyTerms: [],
}))
const path = {
  id: 'track',
  name: 'Cloud Fundamentals',
  description: 'Explore the cloud.',
  provider: 'Azure',
  level: 'Beginner',
  topics,
}
const progress = {
  activePathId: path.id,
  topicStatus: { 'track:topic-0': 'Mastered', 'track:topic-1': 'Needs review' },
  attempts: [],
  activity: [],
  savedTopics: [],
}
const noop = () => {}

test('the explorer canvas covers the visible page without growing with a long course', async () => {
  const { visibleRoadWindow } = await vite.ssrLoadModule(
    '/src/adventure/roadWindow.ts',
  )
  const middle = visibleRoadWindow(-3000, 100000, 800)
  assert.ok(middle.top <= 3000)
  assert.ok(middle.top + middle.height >= 3800)
  assert.ok(middle.height <= 800 + 2 * 96 + 2)
  const bottom = visibleRoadWindow(-99700, 100000, 800)
  assert.ok(bottom.top + bottom.height <= 100000)
  assert.ok(bottom.top + bottom.height >= 100000)
  for (const top of [2000, -120000]) {
    const hidden = visibleRoadWindow(top, 100000, 800)
    assert.equal(hidden.height, 1)
    assert.ok(hidden.top >= 0 && hidden.top + hidden.height <= 100000)
  }
  const short = visibleRoadWindow(80, 300, 800)
  assert.equal(short.top, 0)
  assert.equal(short.height, 300)
})

test('the map allows review, highlights the next lesson, and blocks later lessons', () => {
  const html = renderToStaticMarkup(
    React.createElement(AdventurePath, { path, progress, onTopic: noop }),
  )
  assert.match(html, /aria-label="Basics: completed, review lesson"/)
  assert.match(html, /aria-label="Services: start lesson"/)
  assert.match(
    html,
    /disabled=""[^>]*aria-label="Security: locked, pass earlier topic quizzes"/,
  )
  assert.match(html, /Nimbus, your cloud learning companion/)
  assert.match(html, /adv-chest/)
  assert.match(html, /Find next lesson/)
  assert.match(html, /aria-valuenow="33"/)
})

test('a certificate does not unlock an unearned later stop or falsely complete it', () => {
  const html = renderToStaticMarkup(
    React.createElement(AdventurePath, {
      path,
      progress,
      hasCertificate: true,
      onTopic: noop,
    }),
  )
  assert.match(html, /aria-label="Basics: completed, review lesson"/)
  assert.match(html, /aria-label="Services: start lesson"/)
  assert.doesNotMatch(html, /aria-label="Security: completed/)
  assert.match(html, /disabled=""[^>]*aria-label="Security: locked/)
})

test('failed or incomplete topics keep the next stop locked; passing unlocks only the next stop', async () => {
  const { topicIsUnlocked } = await vite.ssrLoadModule('/src/topicAccess.ts')
  const statuses = Object.fromEntries(
    path.topics.map((topic) => [`${path.id}:${topic.id}`, 'Not started']),
  )
  const state = { ...progress, topicStatus: statuses }
  assert.equal(topicIsUnlocked(path, path.topics[0].id, state), true)
  assert.equal(topicIsUnlocked(path, path.topics[1].id, state), false)
  statuses[`${path.id}:${path.topics[0].id}`] = 'Needs review'
  assert.equal(topicIsUnlocked(path, path.topics[1].id, state), false)
  statuses[`${path.id}:${path.topics[0].id}`] = 'Mastered'
  assert.equal(topicIsUnlocked(path, path.topics[1].id, state), true)
  assert.equal(topicIsUnlocked(path, path.topics[2].id, state), false)
  for (const topic of path.topics)
    statuses[`${path.id}:${topic.id}`] = 'Mastered'
  assert.ok(
    path.topics.every((topic) => topicIsUnlocked(path, topic.id, state)),
  )
  assert.equal(topicIsUnlocked(path, 'unknown-topic', state), false)
})

test('navigation uses persisted mastery for XP and never invents a missing wallet balance', () => {
  const html = renderToStaticMarkup(
    React.createElement(
      AdventureProvider,
      { progress, online: false, streak: 2 },
      React.createElement(
        AdventureShell,
        {
          name: 'Cloud Learner',
          screen: 'dashboard',
          catalog: [path],
          pathId: path.id,
          online: false,
          onPath: noop,
          onNavigate: noop,
          onLogout: noop,
          notifications: null,
        },
        React.createElement('p', null, 'Learning content'),
      ),
    ),
  )
  assert.match(html, /100 XP/)
  assert.match(html, /2 day streak/)
  assert.match(html, /aria-label="Available XP"[^>]*><b[^>]*>—/)
  assert.doesNotMatch(html, /Practice hearts|adv-hearts|adv-quiz-hearts/)
  assert.doesNotMatch(html, /Switch cloud learning track/)
  assert.match(html, /Open saved lessons/)
  assert.match(html, /aria-current="page"/)
  assert.match(html, /aria-label="Mobile navigation"/)
  assert.match(html, /aria-label="Open adventure"/)
  assert.doesNotMatch(html, /Quick jump|Search workspace|Control\+k/i)
  assert.doesNotMatch(
    html,
    /A little progress|A lot of possibility|Let’s keep going/,
  )
  assert.match(html, /aria-label="Collapse sidebar"[^>]*aria-expanded="true"/)
  assert.doesNotMatch(html, /adv-sidebar-collapsed/)
})

for (const screen of ['lesson', 'quiz', 'offline']) {
  test(`${screen} readers initially expose compact, accessible navigation`, () => {
    const html = renderToStaticMarkup(
      React.createElement(
        AdventureProvider,
        { progress, online: false, streak: 2 },
        React.createElement(
          AdventureShell,
          {
            name: 'Cloud Learner',
            screen,
            catalog: [path],
            pathId: path.id,
            online: false,
            onPath: noop,
            onNavigate: noop,
            onLogout: noop,
            notifications: null,
            ...(screen === 'offline'
              ? { reading: true, readerKey: 'saved-topic' }
              : {}),
          },
          React.createElement('p', null, 'Document content'),
        ),
      ),
    )
    assert.match(html, /adv-reading adv-sidebar-collapsed/)
    assert.match(html, /aria-label="Expand sidebar"[^>]*aria-expanded="false"/)
    for (const label of [
      'My adventure',
      'Explore tracks',
      'Settings',
      'Your profile',
      'Sign out',
    ]) {
      assert.ok(
        html.includes(`aria-label="${label}"`),
        `${label} stays accessible without its visible label`,
      )
    }
    assert.match(html, /aria-controls="adventure-sidebar"/)
    assert.match(html, /Document content/)
  })
}

const toolbarProps = {
  duration: '14 min',
  status: 'Needs review',
  offlineSaved: false,
  offlineSaving: false,
  offlineUpdatedAt: null,
  offlineError: '',
  onSaveOffline: noop,
  aiEnabled: true,
  aiBlockMessage: '',
  onChatOpen: noop,
}

test('lesson controls stay outside the document without adding a heading or cover image', () => {
  const html = renderToStaticMarkup(
    React.createElement(LessonToolbar, toolbarProps),
  )
  assert.match(html, /lesson-reader-tools/)
  assert.match(html, /14 min read/)
  assert.match(html, /aria-label="Save for offline"/)
  assert.match(html, /aria-label="Ask Cloudpath"/)
  assert.doesNotMatch(html, /<h1|<img|lesson-cover/)
})

test('lesson controls expose saving and unavailable bot states with accessible feedback', () => {
  const html = renderToStaticMarkup(
    React.createElement(LessonToolbar, {
      ...toolbarProps,
      offlineSaving: true,
      aiEnabled: false,
      aiBlockMessage: 'AI tools require an internet connection.',
      offlineError: 'Storage is full.',
    }),
  )
  assert.match(
    html,
    /aria-label="Saving…"[^>]*disabled=""[^>]*aria-busy="true"/,
  )
  assert.match(html, /aria-label="Ask Cloudpath"[^>]*disabled=""/)
  assert.match(html, /AI tools require an internet connection/)
  assert.match(html, /role="alert">Storage is full\./)
})

test('the preview preserves the complete authored introduction, illustration, caption and content order', () => {
  const previousWindow = globalThis.window
  globalThis.window = { location: { href: 'http://localhost:5173/' } }
  const authored =
    '<h1>Original lesson heading</h1><p>Original introduction.</p><p>Cloud Notes · Azure</p><figure><img src="data:image/png;base64,AAAA" width="800" height="450" alt="Original illustration"><figcaption>Original illustration made for this lesson.</figcaption></figure><h2>Watch the animated guide</h2><video controls src="/api/v1/topic-media/abc123"></video><p>Lesson body stays after the video.</p>'
  try {
    const html = safeLessonPreviewDocument(authored, 'preview-token')
    // Link/media resolution and the trusted resize script are required by the iframe.
    assert.ok(
      html.includes(
        authored.replace(
          'src="/api/v1/topic-media/abc123"',
          `src="${api.publicUrl('/api/v1/topic-media/abc123')}"`,
        ),
      ),
    )
    assert.match(html, /Content-Security-Policy/)
    assert.match(html, /cloudpath:lesson-height/)
    assert.doesNotMatch(html, /lesson-cover|object-fit:cover/)
  } finally {
    globalThis.window = previousWindow
  }
})

test('the Home course grid uses published catalog entries and persisted progress', async () => {
  const { default: HomeCourses } = await vite.ssrLoadModule(
    '/src/adventure/HomeCourses.tsx',
  )
  const html = renderToStaticMarkup(
    React.createElement(HomeCourses, {
      catalog: [path],
      progress,
      onPath: noop,
    }),
  )
  assert.match(html, /Cloud Fundamentals/)
  assert.match(html, /1\/3/)
  assert.match(html, /33%/)
  assert.match(html, /Enter course/)
  assert.doesNotMatch(
    html,
    /AWS Solutions Architect|Python &amp; Data Structures|Gemini AI/,
  )
})

test('the course hub keeps the roadmap in the course view and routes course entry through the website', async () => {
  const { default: Dashboard } = await vite.ssrLoadModule(
    '/src/adventure/AdventureDashboard.tsx',
  )
  const html = renderToStaticMarkup(
    React.createElement(
      AdventureProvider,
      { progress, online: false, streak: 0 },
      React.createElement(Dashboard, {
        path,
        catalog: [path],
        onPath: noop,
        name: 'Cloud Learner',
        progress,
        data: null,
        error: '',
        onTopic: noop,
        onNavigate: noop,
        hasCertificate: false,
        recommendations: [],
      }),
    ),
  )
  assert.match(html, /cp-home-course-grid/)
  assert.match(html, /Customize your explorer/)
  assert.doesNotMatch(html, /class="adv-map|Road theme|Tour road/)
})
