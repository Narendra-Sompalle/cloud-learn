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
const { default: Profile } = await vite.ssrLoadModule(
  '/src/adventure/AdventureProfile.tsx',
)
const { default: PageIntro } = await vite.ssrLoadModule(
  '/src/adventure/PageIntro.tsx',
)
const { AdventureProvider } = await vite.ssrLoadModule(
  '/src/adventure/AdventureState.tsx',
)
const noop = () => {}
const course = {
  id: 'cloud',
  name: 'Cloud Fundamentals',
  provider: 'Azure',
  level: 'Beginner',
  topics: [
    { id: 'first', title: 'Cloud basics' },
    { id: 'next', title: 'Cloud services' },
  ],
}
const progress = {
  activePathId: 'cloud',
  topicStatus: { 'cloud:first': 'Mastered' },
  attempts: [],
  activity: [{ label: 'Mastered Cloud basics', date: '2026-11-14' }],
  savedTopics: [],
}
const certificate = {
  id: 'cert',
  pathId: 'another-track',
  courseName: 'Cloud Concepts',
  provider: 'Azure',
  validityStatus: 'valid',
  status: 'active',
}
function renderProfile(overrides = {}) {
  const state = overrides.progress ?? progress
  return renderToStaticMarkup(
    React.createElement(
      AdventureProvider,
      { progress: state, online: false, streak: 3 },
      React.createElement(Profile, {
        identity: React.createElement(
          'section',
          { 'aria-label': 'My profile' },
          'Learner identity',
        ),
        catalog: [course],
        progress: state,
        certificates: [
          certificate,
          {
            ...certificate,
            id: 'revoked',
            courseName: 'Revoked course',
            status: 'revoked',
          },
        ],
        overall: 50,
        offlineLessonCount: 2,
        onOffline: noop,
        onPath: noop,
        onExplore: noop,
        onCertificate: noop,
        walletContent: React.createElement('p', null, 'Private wallet panel'),
        aiContent: React.createElement('p', null, 'Private AI panel'),
        planningContent: null,
        externalContent: null,
        ...overrides,
      }),
    ),
  )
}

test('profile overview gives learning, achievements and account tools distinct sections', () => {
  const html = renderProfile()
  for (const text of [
    'Learner identity',
    'Keep your curiosity going.',
    'Cloud Fundamentals',
    '50%',
    'Your explorer badges',
    'Your recent steps',
    'Mastered Cloud basics',
    '2 saved lessons',
    'Overview',
    'Achievements',
    'Wallet &amp; AI',
    'Study tools',
  ])
    assert.ok(html.includes(text), text)
  assert.match(html, /role="tablist" aria-label="Profile sections"/)
  assert.match(html, /role="tab" aria-selected="true"/)
  assert.match(html, /role="tabpanel"/)
  assert.doesNotMatch(html, /Private wallet panel|Private AI panel/)
})

test('certificate shelf excludes revoked records and retains the certificate open action', () => {
  const html = renderProfile()
  assert.match(html, /aria-label="View Cloud Concepts certificate"/)
  assert.doesNotMatch(html, /Revoked course/)
  assert.match(html, /Master your first lesson/)
  assert.match(html, /Reach 500 mastery XP/)
})

test('an empty account has honest empty states and an actionable way to start', () => {
  const html = renderProfile({
    catalog: [],
    certificates: [],
    progress: { ...progress, topicStatus: {}, activity: [] },
    offlineLessonCount: 0,
  })
  assert.match(html, /Your next chapter is waiting/)
  assert.match(html, /Explore learning tracks/)
  assert.match(html, /Your first certificate has a place here/)
  assert.match(html, /0 saved lessons/)
})

test('the shared page header exposes its title and action while keeping its artwork decorative', () => {
  const html = renderToStaticMarkup(
    React.createElement(
      PageIntro,
      {
        title: 'Saved lessons',
        eyebrow: 'YOUR LIBRARY',
        description: 'Learn wherever you are.',
      },
      React.createElement('button', null, 'Refresh'),
    ),
  )
  assert.match(html, /<h1>Saved lessons<\/h1>/)
  assert.match(html, /adv-intro-art.*aria-hidden="true"/)
  assert.match(html, /<button>Refresh<\/button>/)
})
