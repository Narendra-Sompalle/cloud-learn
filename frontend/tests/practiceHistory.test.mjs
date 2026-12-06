import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'

const vite = await createServer({ configFile: new URL('../vite.config.ts', import.meta.url).pathname, server: { middlewareMode: true, hmr: false }, appType: 'custom' })
after(async () => vite.close())
const { summarizeSubtest } = await vite.ssrLoadModule('/src/practiceHistory.ts')
const { default: MarkdownMessage } = await vite.ssrLoadModule('/src/MarkdownMessage.tsx')
const { examExplanationPrompt, ReviewAnswerDisplay } = await vite.ssrLoadModule('/src/PracticeTest.tsx')
const { normalizeBankQuestion } = await vite.ssrLoadModule('/src/questionBank.ts')
const { clearDevelopmentAppCache } = await vite.ssrLoadModule('/src/appCache.ts')
const { default: ExamSubmitConfirmation, questionHasCompleteAnswer } = await vite.ssrLoadModule('/src/ExamSubmitConfirmation.tsx')

test('passing completion survives a failed retake while latest results remain accessible', () => {
  const history = [
    { id: 'passed', mode: 'exam', question_offset: 0, total_questions: 50, passed: true, completed_at: '2026-11-10T10:00:00Z' },
    { id: 'retake', mode: 'exam', question_offset: 0, total_questions: 50, passed: false, completed_at: '2026-11-11T10:00:00Z' },
    { id: 'other-test', mode: 'exam', question_offset: 50, total_questions: 50, passed: true, completed_at: '2026-11-11T11:00:00Z' },
  ]
  const saved = summarizeSubtest(history, 0, 50)
  assert.equal(saved.completed, true)
  assert.equal(saved.latest.id, 'retake')
  assert.deepEqual(saved.attempts.map(row => row.id), ['retake', 'passed'])
  assert.equal(history[0].id, 'passed')
  assert.equal(summarizeSubtest(history, 100, 50).latest, undefined)
})

test('AI explanations render headings, emphasis, and lists without executing HTML', () => {
  const html = renderToStaticMarkup(React.createElement(MarkdownMessage, { content: '### Statement 1\n\nThe answer is **No**.\n\n- Azure manages the OS.\n- You manage your app.\n\n<script>alert(1)</script>' }))
  assert.match(html, /<h4>Statement 1<\/h4>/)
  assert.match(html, /<strong>No<\/strong>/)
  assert.match(html, /<ul><li>Azure manages the OS\.<\/li>/)
  assert.doesNotMatch(html, /<script>/)
})

test('AI request includes every statement and readable selected and correct answers', () => {
  const question = { id: 'question-1', question_type: 'yes_no_statements', prompt: 'Select Yes or No.', options: [{ id: 'yes', text: 'Yes' }, { id: 'no', text: 'No' }], content: { statements: [{ id: 's1', text: 'Azure manages the operating system in PaaS.' }, { id: 's2', text: 'You manage your application code.' }] } }
  const prompt = examExplanationPrompt(question, { question_id: question.id, is_correct: false, response: { s1: 'no', s2: 'yes' }, correct_response: { s1: 'yes', s2: 'yes' } })
  const data = JSON.parse(prompt.split('Question data:\n')[1])
  assert.equal(data.correct_answer.length, 2)
  assert.deepEqual(data.correct_answer.map(row => row.answer), ['Yes', 'Yes'])
  assert.equal(data.your_answer[0].answer, 'No')
  assert.match(data.correct_answer[1].label, /application code/)
})

test('saved dropdown result displays the answer phrase instead of response IDs or JSON', () => {
  const question = normalizeBankQuestion({ id: 'saved-dropdown', question_type: 'dropdown', prompt: 'When implementing a SaaS solution, you are responsible for', options: [], content: { responses: [{ id: 'r1', text_before: 'You are responsible for', text_after: '.', options: [{ id: 'o1', text: 'managing the operating system' }, { id: 'o4', text: 'configuring the SaaS solution' }] }] } })
  const markup = renderToStaticMarkup(React.createElement(ReviewAnswerDisplay, { question, value: { r1: 'o4' }, heading: 'Correct answer' }))
  assert.match(markup, /<strong>configuring the SaaS solution\.<\/strong>/)
  assert.doesNotMatch(markup, /\br1\b|\bo4\b|<pre>|\{\s*"/)
  const unanswered = renderToStaticMarkup(React.createElement(ReviewAnswerDisplay, { question, value: null, heading: 'Your answer' }))
  assert.match(unanswered, /No answer submitted/)
})

test('statement review includes each full statement alongside its actual answer', () => {
  const question = normalizeBankQuestion({ id: 'saved-statements', question_type: 'yes_no_statements', prompt: 'Select Yes or No.', content: { statements: [{ id: 's1', text: 'Cloud costs can be operating expenses.' }, { id: 's2', text: 'You own all hardware in the public cloud.' }] } })
  const markup = renderToStaticMarkup(React.createElement(ReviewAnswerDisplay, { question, value: { s1: 'yes', s2: 'no' }, heading: 'Correct answer' }))
  assert.match(markup, /Cloud costs can be operating expenses/)
  assert.match(markup, /You own all hardware/)
  assert.match(markup, /<strong>Yes<\/strong>/)
  assert.match(markup, /<strong>No<\/strong>/)
})

test('development removes stale Cloudpath shells while preserving other workers and caches', async () => {
  const removed = []
  const deleted = []
  const cloudpath = { scriptURL: 'http://localhost:5173/sw.js' }
  const workers = { controller: cloudpath, getRegistrations: async () => [
    { active: cloudpath, unregister: async () => { removed.push('cloudpath'); return true } },
    { active: { scriptURL: 'http://localhost:5173/other-worker.js' }, unregister: async () => { removed.push('other'); return true } },
  ] }
  const storage = { keys: async () => ['cloudpath-app-shell-v1', 'cloudpath-app-shell-v2', 'other-app-cache'], delete: async name => { deleted.push(name); return true } }
  assert.equal(await clearDevelopmentAppCache(workers, storage), true)
  assert.deepEqual(removed, ['cloudpath'])
  assert.deepEqual(deleted, ['cloudpath-app-shell-v1', 'cloudpath-app-shell-v2'])
  assert.equal(await clearDevelopmentAppCache({ controller: null, getRegistrations: async () => [] }, { keys: async () => [], delete: async () => true }), false)
})

test('submission popup shows unanswered count, explicit confirmation, and a continue option', () => {
  const markup = renderToStaticMarkup(React.createElement(ExamSubmitConfirmation, { total: 50, answered: 2, submitting: false, allRequired: false, error: '', onCancel() {}, onConfirm() {} }))
  assert.match(markup, /<dialog/)
  assert.match(markup, /48 questions are/)
  assert.match(markup, /Continue exam/)
  assert.match(markup, /Confirm submit/)
  const complete = renderToStaticMarkup(React.createElement(ExamSubmitConfirmation, { total: 50, answered: 50, submitting: true, allRequired: false, error: '', onCancel() {}, onConfirm() {} }))
  assert.match(complete, /Submitting…/)
  assert.match(complete, /disabled=""/)
})

test('partly answered statement questions remain incomplete in the confirmation count', () => {
  const question = { id: 'statements', options: [], content: { statements: [{ id: 's1', text: 'First statement' }, { id: 's2', text: 'Second statement' }] } }
  assert.equal(questionHasCompleteAnswer(question, { s1: 'yes' }), false)
  assert.equal(questionHasCompleteAnswer(question, { s1: 'yes', s2: 'no' }), true)
  assert.equal(questionHasCompleteAnswer(question, undefined), false)
})
