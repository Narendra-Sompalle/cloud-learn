import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'
const vite = await createServer({ configFile: new URL('../vite.config.ts', import.meta.url).pathname, server: { middlewareMode: true, hmr: false }, appType: 'custom' })
after(() => vite.close())
const { default: Celebration, earnedSectionReward } = await vite.ssrLoadModule('/src/SectionRewardCelebration.tsx')
const reward = { pathId: 'course', topicTitle: 'Cloud Concepts', xp: 100, nextTopicId: 'next-topic', courseComplete: false }

test('a new earned reward shows the section, XP amount and an explicit next-lesson action', () => {
  const html = renderToStaticMarkup(React.createElement(Celebration, { reward, onContinue() {}, onReview() {} }))
  assert.match(html, /Section completed!/)
  assert.match(html, /Cloud Concepts/)
  assert.match(html, /\+100/)
  assert.match(html, /XP/)
  assert.match(html, /Continue to next lesson/)
  assert.match(html, /Review quiz results/)
  assert.match(html, /aria-labelledby="section-reward-title"/)
  assert.match(html, /section-reward-confetti.*aria-hidden="true"/)
})

test('the last rewarded section leads to the certificate instead of another lesson', () => {
  const html = renderToStaticMarkup(React.createElement(Celebration, { reward: { ...reward, nextTopicId: null, courseComplete: true }, onContinue() {}, onReview() {} }))
  assert.match(html, /Course completed!/)
  assert.match(html, /Continue to certificate/)
  assert.doesNotMatch(html, /Continue to next lesson|Review quiz results/)
})

test('failed, repeated, missing and malformed rewards never trigger a XP celebration', () => {
  assert.equal(earnedSectionReward(true, 30), 30)
  for (const [passed, amount] of [[false, 30], [true, 0], [true, undefined], [true, -30], [true, '30'], [true, 1.5], [undefined, 30]]) {
    assert.equal(earnedSectionReward(passed, amount), 0)
  }
})
