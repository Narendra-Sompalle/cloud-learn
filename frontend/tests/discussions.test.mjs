import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'
const vite = await createServer({ configFile: new URL('../vite.config.ts', import.meta.url).pathname, server: { middlewareMode: true, hmr: false }, appType: 'custom' })
after(async () => vite.close())
const { default: Discussions, DiscussionQuestionCard, DiscussionQuestionForm, DiscussionVote, DiscussionModeration, parseDiscussionTags } = await vite.ssrLoadModule('/src/Discussions.tsx')
const { discussionApi } = await vite.ssrLoadModule('/src/discussionApi.ts')
const { default: MarkdownMessage } = await vite.ssrLoadModule('/src/MarkdownMessage.tsx')
const render = (component, props = {}) => renderToStaticMarkup(React.createElement(component, props))
const post = { id: 'question-key', title: 'How does Azure scale?', body: 'Please explain with a simple example.', author_name: 'Alex <Student>', is_owner: false, can_delete: false, votes: 3, voted: false, tags: ['azure', 'az-900'], course: { id: 'course', name: 'Azure Fundamentals' }, answer_count: 2, created_at: '2026-11-13T04:00:00Z', updated_at: '2026-11-13T04:00:00Z' }

test('discussions provides search, sorting, course and own-question filters, plus the ask action', () => {
  const html = render(Discussions, { online: true, onNavigate() {} })
  for (const text of ['Q&amp;A Discussions', 'Search discussions', 'Trending', 'Newest', 'Unanswered', 'All courses', 'My questions', 'Ask a question', 'Loading discussions']) assert.ok(html.includes(text), text)
  assert.doesNotMatch(html, /Start chat|Public profile|Coins earned/)
})

test('offline discussions explicitly require connectivity and disable posting', () => {
  const html = render(Discussions, { online: false, onNavigate() {} })
  assert.match(html, /Discussions require a connection/)
  assert.match(html, /disabled=""[^>]*>.*Ask a question/)
})

test('question cards show tags, vote and answer totals, author name and date without profile links', () => {
  const html = render(DiscussionQuestionCard, { question: post, onOpen() {}, onTag() {}, onVote() {}, online: true, working: false })
  assert.match(html, /How does Azure scale/); assert.match(html, /azure/); assert.match(html, /3.*votes/); assert.match(html, /2.*answers/)
  assert.match(html, /Alex &lt;Student&gt;/); assert.match(html, /dateTime="2026-11-13/)
  assert.doesNotMatch(html, /href=|learner_id|email|question-key/)
  assert.match(html, /aria-label="Vote helpful · 3 votes"/)
  assert.match(html, /discussion-vote-inline/)
})

test('question form validates required content, offers optional course and ten normalized tags', () => {
  const html = render(DiscussionQuestionForm, { online: true, working: false, courses: [], onSave() {}, onCancel() {} })
  for (const text of ['Your question', 'Description', 'Tags', 'General discussion', 'up to 10 tags', 'Preview formatting', 'Post question']) assert.ok(html.includes(text), text)
  assert.match(html, /minLength="5"/); assert.match(html, /maxLength="10000"/)
  assert.deepEqual(parseDiscussionTags(' Azure, az-900, AZURE, , cloud-basics '), ['azure', 'az-900', 'cloud-basics'])
  const edit = render(DiscussionQuestionForm, { initial: post, online: true, working: false, courses: [post.course], onSave() {}, onCancel() {} })
  assert.match(edit, /Edit your question/); assert.match(edit, /How does Azure scale/); assert.match(edit, /Save changes/)
})

test('vote controls show vote state, keep own-question feedback clickable and disable offline votes', () => {
  assert.match(render(DiscussionVote, { post: { ...post, voted: true }, online: true, working: false, onVote() {} }), /aria-pressed="true"/)
  const own = render(DiscussionVote, { post: { ...post, is_owner: true }, online: true, working: false, onVote() {} })
  assert.match(own, /This is your question. You can&#x27;t vote for it./)
  assert.doesNotMatch(own, /disabled=""/)
  assert.match(render(DiscussionVote, { post, online: false, working: false, onVote() {} }), /disabled=""/)
})

test('list voting reflects removable votes and stays disabled while a submission is running', () => {
  const selected = render(DiscussionQuestionCard, { question: { ...post, voted: true }, onOpen() {}, onTag() {}, onVote() {}, online: true, working: false })
  assert.match(selected, /aria-label="Remove helpful vote · 3 votes"/)
  assert.match(selected, /aria-pressed="true"/)
  const busy = render(DiscussionQuestionCard, { question: post, onOpen() {}, onTag() {}, onVote() {}, online: true, working: true })
  assert.match(busy, /aria-label="Vote helpful · 3 votes"[^>]*disabled=""/)
})

test('community markdown safely displays code, headings and links without executing authored HTML', () => {
  const html = render(MarkdownMessage, { content: '## Example\n\n<script>alert(1)</script>\n\n```js\nconst value = "<img onerror=alert(1)>"\n```\n\n[Docs](https://learn.microsoft.com/)\n\n[bad](javascript:alert(1))' })
  assert.match(html, /<h3>Example/); assert.match(html, /<pre/); assert.match(html, /href="https:\/\/learn.microsoft.com/)
  assert.doesNotMatch(html, /<script|<img|href="javascript:/)
  assert.match(html, /&lt;script&gt;/)
})

test('discussion API retains authenticated ownership, partial paths and explicit vote state', async () => {
  const original = globalThis.fetch, calls = []
  globalThis.fetch = async (url, init) => { calls.push({ url: new URL(String(url), 'http://localhost'), init }); return new Response(JSON.stringify({ items: [] })) }
  try {
    await discussionApi.questions({ search: 'cloud %', tag: 'azure', mine: true, offset: 20 })
    await discussionApi.saveQuestion({ title: 'Cloud question', body: 'Full description.', tags: ['azure'], course_id: null })
    await discussionApi.saveAnswer('question', 'An answer.', 'answer')
    await discussionApi.vote('question', false, 'answer')
    await discussionApi.report('question', 'An abusive post.')
    await discussionApi.resolve('report', true)
    assert.equal(calls[0].url.searchParams.get('search'), 'cloud %')
    assert.equal(calls[0].url.searchParams.get('mine'), 'true')
    assert.equal(calls[1].init.method, 'POST')
    assert.equal(calls[1].init.credentials, 'include')
    assert.equal(JSON.parse(calls[1].init.body).author_id, undefined)
    assert.equal(calls[2].url.pathname, '/api/v1/discussions/question/answers/answer')
    assert.equal(calls[2].init.method, 'PATCH')
    assert.deepEqual(JSON.parse(calls[3].init.body), { voted: false })
    assert.deepEqual(JSON.parse(calls[5].init.body), { remove_content: true })
  } finally { globalThis.fetch = original }
})

test('admin report queue explains content removal and includes a loading state', () => {
  const html = render(DiscussionModeration)
  assert.match(html, /Discussion moderation/); assert.match(html, /Removing a question also hides its answers/)
  assert.match(html, /Loading reports/)
})
