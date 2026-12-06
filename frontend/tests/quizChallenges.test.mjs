import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'

const vite = await createServer({ configFile: new URL('../vite.config.ts', import.meta.url).pathname, server: { middlewareMode: true, hmr: false }, appType: 'custom' })
after(async () => vite.close())
const { default: QuizChallenges, ChallengeQuestionReview, ChallengeQuestionInput, ChallengeCourseSelector, ChallengeCoinResult, ChallengePlayPanel, ChallengeDetailHeader, canAnswerChallenge } = await vite.ssrLoadModule('/src/QuizChallenges.tsx')
const { default: ChallengeLearnerSearch, LearnerSuggestions, MatchingName } = await vite.ssrLoadModule('/src/ChallengeLearnerSearch.tsx')
const { scheduleLearnerSuggestions, SUGGESTION_DELAY_MS } = await vite.ssrLoadModule('/src/challengeSuggestions.ts')
const { default: ChallengeNotifications } = await vite.ssrLoadModule('/src/ChallengeNotifications.tsx')
const { normalizeChallengeQuestion } = await vite.ssrLoadModule('/src/challengeQuestion.ts')
const { challengeApi } = await vite.ssrLoadModule('/src/challengeApi.ts')
const { activeDuelApi } = await vite.ssrLoadModule('/src/activeDuelApi.ts')
const { invitationTimeLeft } = await vite.ssrLoadModule('/src/QuizChallenges.tsx')

test('an unanswered earlier pending invitation lets only its sender play before acceptance', () => {
  const row = { status: 'pending', direction: 'sent', my_submitted: false, challenger_first: false }
  assert.equal(canAnswerChallenge(row), true)
  assert.equal(canAnswerChallenge({ ...row, direction: 'received' }), false)
  assert.equal(canAnswerChallenge({ ...row, my_submitted: true }), false)
  assert.equal(canAnswerChallenge({ ...row, challenger_first: true }), false)
  for (const status of ['declined', 'expired', 'completed']) assert.equal(canAnswerChallenge({ ...row, status }), false)
  for (const status of ['draft', 'accepted']) assert.equal(canAnswerChallenge({ ...row, status, challenger_first: true }), true)
})

test('all five challenge questions are reachable and keep the saved selected answer', () => {
  const questions = Array.from({ length: 5 }, (_, index) => ({ id: `q-${index}`, prompt: `Saved question ${index + 1}`, question_type: 'single_choice', options: [{ id: `yes-${index}`, text: 'Yes' }, { id: `no-${index}`, text: 'No' }] }))
  for (let questionIndex = 0; questionIndex < 5; questionIndex++) {
    const html = renderToStaticMarkup(React.createElement(ChallengePlayPanel, { challenge: { status: 'pending', questions }, questionIndex, onQuestion() {}, answers: { [`q-${questionIndex}`]: `yes-${questionIndex}` }, onAnswer() {}, working: false, online: true, onSubmit() {} }))
    assert.match(html, /Your 5 questions/)
    assert.equal((html.match(/aria-label="Go to question /g) ?? []).length, 5)
    assert.ok(html.includes(`Question ${questionIndex + 1} of 5`))
    assert.ok(html.includes(`Saved question ${questionIndex + 1}`))
    assert.match(html, /checked=""/)
    assert.doesNotMatch(html, /Submit|Submitting/)
  }
})

test('the challenge header puts a single Submit action in the Refresh position while answering', () => {
  const base={quiz_title:'Cloud challenge',course_name:'Azure',question_count:5,direction:'sent',my_submitted:false,opponent:{display_name:'Jamie'},questions:[{id:'q'}]}
  for(const status of ['draft','accepted']) {
    const html=renderToStaticMarkup(React.createElement(ChallengeDetailHeader,{challenge:{...base,status},working:false,online:true,onSubmit(){},onRefresh(){}}))
    assert.match(html,/class="challenge-heading"/)
    assert.match(html,/>Submit<\/button>/)
    assert.doesNotMatch(html,/Refresh|Submit answers|send challenge/)
  }
  for(const change of [{my_submitted:true,status:'accepted'},{status:'completed'},{status:'pending',direction:'received'},{status:'draft',questions:[]}]) {
    const html=renderToStaticMarkup(React.createElement(ChallengeDetailHeader,{challenge:{...base,...change},working:false,online:true,onSubmit(){},onRefresh(){}}))
    assert.match(html,/Refresh<\/button>/)
    assert.doesNotMatch(html,/>Submit</)
  }
  for(const state of [{online:false,working:false},{online:true,working:true}]) {
    const html=renderToStaticMarkup(React.createElement(ChallengeDetailHeader,{challenge:{...base,status:'draft'},...state,onSubmit(){},onRefresh(){}}))
    assert.match(html,/<button[^>]*disabled=""/)
  }
})

test('challenge results show the 20-coin reward separately from the released 50-coin reservation', () => {
  const html = renderToStaticMarkup(React.createElement(ChallengeCoinResult, { coins: { per_question: 10, stake: 50, status: 'settled', my_delta: 20, my_earned: 20, my_lost: 0, reserved_returned: 50 } }))
  assert.match(html, /Your result: \+20 XP/)
  assert.match(html, /20.*earned ·.*0.*lost/)
  assert.match(html, /50 reserved XP released/)
  assert.doesNotMatch(html, /\+50|50 earned/)
  const hidden = renderToStaticMarkup(React.createElement(ChallengeCoinResult, { coins: { status: 'reserved', my_delta: null, my_earned: null, my_lost: null, reserved_returned: null } }))
  assert.equal(hidden, '')
  const losing = renderToStaticMarkup(React.createElement(ChallengeCoinResult, { coins: { per_question: 10, stake: 50, status: 'settled', my_delta: -50, my_earned: 0, my_lost: 50, reserved_returned: 50 } }))
  assert.match(losing, /Your result: -50 XP/)
})

test('challenge entry recommends shared-course learners before course selection and hides internal IDs', () => {
  const html = renderToStaticMarkup(React.createElement(QuizChallenges, { learnerId: 'learner-identifier', online: false }))
  assert.match(html, /Quiz Challenges/)
  assert.match(html, /Filter by course/)
  assert.match(html, /All your courses/)
  assert.match(html, /Recommended for you/)
  assert.match(html, /Find a learner by name/)
  assert.match(html, /Connect to see recommended learners/)
  assert.doesNotMatch(html, /learner-identifier|Your Challenge ID/)
  assert.match(html, /input[^>]*disabled/)
  assert.match(html, /require an internet connection/)
  assert.doesNotMatch(html, /Public profile|Friend list|Leaderboard|Start chat|Video call/)
})

test('48-hour invitation time is readable in hours and minutes', () => {
  assert.equal(invitationTimeLeft(172800), '48h 0m')
  assert.equal(invitationTimeLeft(3661), '1h 1m')
  assert.equal(invitationTimeLeft(90), '1m')
  assert.equal(invitationTimeLeft(29), '29s')
  assert.equal(invitationTimeLeft(-1), '0s')
})

test('recommendations support all shared courses or a course filter in both modes', async () => {
  const previousFetch = globalThis.fetch
  const calls = []
  globalThis.fetch = async (url, init) => { calls.push({ url, init }); return new Response(JSON.stringify({ users: [], can_challenge: true, available_xp: 100 })) }
  try {
    await challengeApi.recommendations()
    await challengeApi.recommendations('course one', ' Alex ')
    await activeDuelApi.recommendations('course one')
    await activeDuelApi.presence()
    assert.match(calls[0].url, /quiz-challenges\/recommendations\?$/)
    assert.match(calls[1].url, /course_id=course\+one&name=Alex/)
    assert.match(calls[2].url, /active-duels\/recommendations\?course_id=course\+one/)
    assert.match(calls[3].url, /active-duels\/presence$/)
    assert.ok(calls.every(call => call.init.credentials === 'include'))
  } finally { globalThis.fetch = previousFetch }
})

test('intentional sends can use distinct request IDs while retries reuse one', async () => {
  const previousFetch = globalThis.fetch
  const calls = []
  globalThis.fetch = async (url, init) => { calls.push({ url, init }); return new Response(JSON.stringify({ id: 'invitation' })) }
  try {
    await challengeApi.create('course', 'opaque-token', 'request-one')
    await challengeApi.create('course', 'opaque-token', 'request-one')
    await challengeApi.create('course', 'opaque-token', 'request-two')
    await activeDuelApi.create('course', { selection_token: 'opaque-token' }, 'live-request')
    assert.deepEqual(calls.map(call => JSON.parse(call.init.body).request_id), ['request-one', 'request-one', 'request-two', 'live-request'])
  } finally { globalThis.fetch = previousFetch }
})

test('course selector retains completed courses and distinguishes them from in-progress courses', () => {
  const courses = [
    { id: 'active-course', name: 'Current Cloud Course', status: 'in_progress', my_match_label: 'PRIVATE-A' },
    { id: 'completed-course', name: 'Azure Fundamentals', status: 'completed', my_match_label: 'PRIVATE-B' },
  ]
  const html = renderToStaticMarkup(React.createElement(ChallengeCourseSelector, { courses, value: 'completed-course', disabled: false, onChange() {} }))
  assert.match(html, /Current Cloud Course/)
  assert.match(html, /Azure Fundamentals \(Completed\)/)
  assert.match(html, /value="completed-course" selected=""/)
  assert.doesNotMatch(html, /PRIVATE-A|PRIVATE-B|disabled=""/)
})

test('duplicate names use course labels while opaque selections and IDs stay out of rendered text', () => {
  const people = [{ selection_token: 'opaque-selection-one', display_name: 'Sam', match_label: 'ABC123DEF456' }, { selection_token: 'opaque-selection-two', display_name: 'Sam', match_label: 'FED654CBA321' }]
  const html = renderToStaticMarkup(React.createElement(LearnerSuggestions, { people, onSelect() {} }))
  assert.match(html, /ABC123DEF456/)
  assert.match(html, /FED654CBA321/)
  assert.doesNotMatch(html, /opaque-selection-one|opaque-selection-two|href=/)
})

test('suggestion matches are highlighted case-insensitively and names remain escaped', () => {
  const html = renderToStaticMarkup(React.createElement(MatchingName, { name: 'Varshini <Learner>', query: 'va' }))
  assert.match(html, /<mark>Va<\/mark>rshini &lt;Learner&gt;/)
  const row = renderToStaticMarkup(React.createElement(LearnerSuggestions, {
    people: [{ display_name: 'Varshini', match_label: null, selection_token: 'private-selection' }], query: 'va', highlight: 0, onSelect() {},
  }))
  assert.match(row, /challenge-person-avatar/)
  assert.match(row, /aria-selected="true"/)
  assert.doesNotMatch(row, /private-selection|Profile|email/)
})

test('a selected opponent stays editable and offers a clear action without a second suggestions list', () => {
  const html = renderToStaticMarkup(React.createElement(ChallengeLearnerSearch, { courseId: 'course', online: true,
    selected: { display_name: 'Varshini', match_label: null, selection_token: 'private-selection' }, onSelect() {},
  }))
  assert.match(html, /Opponent selected/)
  assert.match(html, /Varshini/)
  assert.match(html, /role="combobox"/)
  assert.match(html, /value="Varshini"/)
  assert.match(html, /aria-label="Clear learner search"/)
  assert.doesNotMatch(html, /readonly|role="listbox"|private-selection/)
})

test('name search and invitation requests carry course context and opaque selections', async () => {
  const previousFetch = globalThis.fetch
  const calls = []
  globalThis.fetch = async (url, init) => {
    calls.push({ url, init })
    return new Response(JSON.stringify([]), { status: 200, headers: { 'Content-Type': 'application/json' } })
  }
  try {
    await challengeApi.search('course-one', ' Sam Learner ')
    const url = new URL(calls[0].url, 'http://localhost')
    assert.equal(url.searchParams.get('course_id'), 'course-one')
    assert.equal(url.searchParams.get('name'), 'Sam Learner')
    assert.equal(url.searchParams.has('identifier'), false)
    await challengeApi.create('course-one', 'opaque-selected-recipient')
    assert.deepEqual(JSON.parse(calls[1].init.body), { course_id: 'course-one', recipient_token: 'opaque-selected-recipient', question_count: 5 })
    assert.equal(calls[1].init.credentials, 'include')
  } finally { globalThis.fetch = previousFetch }
})

test('completed review resolves real answer text and clearly marks unanswered questions', () => {
  const question = { id: 'q1', prompt: 'Which cloud model?', options: [{ id: 'a', text: 'Public cloud' }, { id: 'b', text: 'Private cloud' }], correct_response: 'a', explanation: 'Public cloud uses provider infrastructure.', my_answer: null, opponent_answer: 'b', is_correct: false }
  const html = renderToStaticMarkup(React.createElement(ChallengeQuestionReview, { question }))
  assert.match(html, /No answer submitted/)
  assert.match(html, /Incorrect/)
  assert.match(html, /Public cloud/)
  assert.match(html, /Private cloud/)
  assert.match(html, /provider infrastructure/)
  assert.doesNotMatch(html, /correct_option_id/)
})

test('submission uses the authenticated client and sends selections without scores', async () => {
  const previousFetch = globalThis.fetch
  const calls = []
  globalThis.fetch = async (url, init) => {
    calls.push({ url, init })
    return new Response(JSON.stringify({ status: 'accepted', my_submitted: true, results: null }), { status: 200, headers: { 'Content-Type': 'application/json' } })
  }
  try {
    await challengeApi.submit('challenge-id', { 'question-id': 'option-id' })
    assert.match(calls[0].url, /quiz-challenges\/challenge-id\/submit$/)
    assert.equal(calls[0].init.credentials, 'include')
    assert.deepEqual(JSON.parse(calls[0].init.body), { answers: [{ question_id: 'question-id', response: 'option-id' }] })
  } finally { globalThis.fetch = previousFetch }
})

test('challenge client permits skipped questions and partial answer areas without supplying a score', async () => {
  const previousFetch = globalThis.fetch
  const calls = []
  globalThis.fetch = async (url, init) => { calls.push({ url, init }); return new Response(JSON.stringify({ status: 'pending' })) }
  try {
    await challengeApi.submit('draft-id', {})
    await challengeApi.submit('accepted-id', { 'question-id': { s1: 'yes' } })
    assert.deepEqual(JSON.parse(calls[0].init.body), { answers: [] })
    assert.deepEqual(JSON.parse(calls[1].init.body), { answers: [{ question_id: 'question-id', response: { s1: 'yes' } }] })
    assert.equal(calls[0].init.credentials, 'include')
  } finally { globalThis.fetch = previousFetch }
})


test('challenge practice renderer preserves statement answer areas and authored HTML', () => {
  const question = { id: 'q-statement', prompt: 'Select Yes or No for each statement.', question_type: 'yes_no_statements', content: { statements: [{ id: 's1', text: 'The provider manages the operating system.' }, { id: 's2', text: 'The customer manages their application.' }] }, options: [] }
  const html = renderToStaticMarkup(React.createElement(ChallengeQuestionInput, { question, response: { s1: 'yes' }, onChange() {} }))
  assert.match(html, /The provider manages the operating system/)
  assert.match(html, /The customer manages their application/)
  assert.match(html, /Yes/)
  assert.match(html, /No/)
  const authored = renderToStaticMarkup(React.createElement(ChallengeQuestionInput, { question: { ...question, question_html: '<h3>Full authored question</h3><label>Yes<input type="radio" name="r1" value="yes"></label>' }, onChange() {} }))
  assert.match(authored, /Full authored question/)
  assert.match(authored, /name="r1"/)
})


test('typeahead waits for a pause and drops canceled and stale results', async () => {
  const timers = new Map()
  let timerId = 0
  const scheduler = { setTimeout(callback, ms) { assert.equal(ms, SUGGESTION_DELAY_MS); timers.set(++timerId, callback); return timerId }, clearTimeout(id) { timers.delete(id) } }
  const pending = []
  const seen = []
  const callbacks = { results: rows => seen.push(rows), error: error => { throw error }, settled() {} }
  const search = (course, name, signal) => new Promise(resolve => pending.push({ course, name, signal, resolve }))
  const first = scheduleLearnerSuggestions('course-one', ' Na ', callbacks, search, scheduler)
  assert.equal(pending.length, 0)
  first()
  assert.equal(timers.size, 0)
  const second = scheduleLearnerSuggestions('course-one', ' Nar ', callbacks, search, scheduler)
  ;[...timers.values()][0]()
  timers.clear()
  assert.equal(pending[0].course, 'course-one')
  assert.equal(pending[0].name, 'Nar')
  second()
  assert.equal(pending[0].signal.aborted, true)
  const third = scheduleLearnerSuggestions('course-two', 'Naren', callbacks, search, scheduler)
  ;[...timers.values()][0]()
  pending[0].resolve([{ display_name: 'Old result' }])
  pending[1].resolve([{ display_name: 'Current course result' }])
  await new Promise(resolve => setTimeout(resolve, 0))
  assert.deepEqual(seen, [[{ display_name: 'Current course result' }]])
  third()
})

test('typeahead avoids directory searches before a course and two letters are provided', () => {
  let called = false
  const search = async () => { called = true; return [] }
  const scheduler = { setTimeout() { throw new Error('Unexpected timer') }, clearTimeout() {} }
  const callbacks = { results() {}, error() {}, settled() {} }
  scheduleLearnerSuggestions('', 'Naren', callbacks, search, scheduler)()
  scheduleLearnerSuggestions('course-one', 'N', callbacks, search, scheduler)()
  assert.equal(called, false)
  const html = renderToStaticMarkup(React.createElement(ChallengeLearnerSearch, { courseId: 'course-one', online: true, selected: null, onSelect() {} }))
  assert.match(html, /role="combobox"/)
  assert.match(html, /aria-autocomplete="list"/)
  assert.doesNotMatch(html, /Search learner<\/button>/)
})

test('review offers inline AI and disables requests when no tokens are available', () => {
  const question = { id: 'question-one', prompt: 'Which cloud model?', options: [{ id: 'a', text: 'Public cloud' }], correct_response: 'a', explanation: 'Published explanation', my_answer: 'a', opponent_answer: 'a', is_correct: true }
  const allowed = renderToStaticMarkup(React.createElement(ChallengeQuestionReview, { question, challengeId: 'challenge-one', aiEnabled: true }))
  assert.match(allowed, /Ask AI to explain/)
  assert.doesNotMatch(allowed, /href=/)
  const blocked = renderToStaticMarkup(React.createElement(ChallengeQuestionReview, { question, challengeId: 'challenge-one', aiEnabled: false, aiBlockMessage: 'No AI tokens remain.' }))
  assert.match(blocked, /disabled=""/)
  assert.match(blocked, /No AI tokens remain/)
})

test('notification bell is available in the learner workspace', () => {
  const html = renderToStaticMarkup(React.createElement(ChallengeNotifications, { learnerId: 'private-learner-id', online: false, onOpen() {} }))
  assert.match(html, /aria-label="Notifications"/)
  assert.doesNotMatch(html, /private-learner-id/)
})

test('notification reads and AI requests use private authenticated endpoints without answer payloads', async () => {
  const previousFetch = globalThis.fetch
  const calls = []
  globalThis.fetch = async (url, init) => { calls.push({ url, init }); return String(url).endsWith('/explain') ? new Response('event: done\ndata: {\"answer\":\"Explanation\"}\n\n', { status: 200, headers: { 'Content-Type': 'text/event-stream' } }) : new Response(JSON.stringify({ read: true }), { status: 200, headers: { 'Content-Type': 'application/json' } }) }
  try {
    await challengeApi.explain('challenge-one', 'question-one', () => {})
    await challengeApi.readNotification('notification-one')
    assert.match(calls[0].url, /challenge-one\/questions\/question-one\/explain$/)
    assert.equal(calls[0].init.credentials, 'include')
    assert.equal(calls[0].init.body, undefined)
    assert.match(calls[1].url, /notifications\/notification-one\/read$/)
    assert.equal(calls[1].init.method, 'POST')
  } finally { globalThis.fetch = previousFetch }
})


test('dropdown questions keep every task label next to its answer control', () => {
  const question = { id: 'dropdown-tasks', question_type: 'dropdown', prompt: 'Identify the Azure portal blades.', options: [], content: { responses: [
    { id: 'r1', text_before: 'View security recommendations:', options: [{ id: 'o1', text: 'Advisor' }, { id: 'o2', text: 'Monitor' }] },
    { id: 'r2', text_before: 'Monitor the health of Azure services:', options: [{ id: 'o1', text: 'Service Health' }] },
    { id: 'r3', text_before: 'Browse available virtual machine images:', options: [{ id: 'o1', text: 'Marketplace' }] },
  ] } }
  const html = renderToStaticMarkup(React.createElement(ChallengeQuestionInput, { question, response: { r1: 'o1' }, onChange() {} }))
  for (const task of question.content.responses) {
    assert.ok(html.includes(`<span>${task.text_before}</span>`))
    assert.ok(html.includes(`aria-label="${task.text_before}"`))
  }
  assert.equal((html.match(/class="exam-dropdown-row"/g) ?? []).length, 3)
  assert.match(html, /value="o1" selected=""/)
})

test('single dropdown completes a repeated sentence stem with inline punctuation', () => {
  const prompt = 'Identify the service that manages virtual networks'
  const question = { id: 'dropdown-sentence', question_type: 'dropdown', prompt, options: [], content: { responses: [
    { id: 'r1', text_before: ` ${prompt} `, text_after: '.', options: [{ id: 'o1', text: 'Virtual Network' }] },
  ] } }
  const html = renderToStaticMarkup(React.createElement(ChallengeQuestionInput, {
    question: normalizeChallengeQuestion(question), response: { r1: 'o1' }, onChange() {},
  }))
  assert.equal(html.split(prompt).length - 1, 1)
  assert.match(html, /class="exam-sentence-answer"><select aria-label="Complete the sentence"/)
  assert.match(html, /value="o1" selected=""/)
  assert.match(html, /<\/select>\.<\/span>/)
  assert.doesNotMatch(html, /<h3>Answer Area<\/h3>/)
})

test('multiple-select choices retain separate checkbox, letter, and complete answer text', () => {
  const question = { id: 'multi-question', question_type: 'multiple_select', prompt: 'Choose two public-cloud characteristics.', options: [{ id: 'a', text: 'Metered pricing' }, { id: 'b', text: 'Self-service management' }], content: { required_selections: 2 } }
  const html = renderToStaticMarkup(React.createElement(ChallengeQuestionInput, { question, response: ['a'], onChange() {} }))
  assert.equal((html.match(/type="checkbox"/g) ?? []).length, 2)
  assert.match(html, /class="exam-pdf-choice-label">A\.<\/span><span>Metered pricing/)
  assert.match(html, /class="exam-pdf-choice-label">B\.<\/span><span>Self-service management/)
  assert.match(html, /Select 2 answers/)
})

test('question presentation separates notes and omits a trailing import marker without changing saved data', () => {
  const raw = { id: 'saved-question', question_type: 'dropdown', prompt: 'Identify the correct service. NOTE: Choose each answer. Hot Area: 20019535C3F31C49C9E768B2921390F7', options: [], content: { responses: [{ id: 'r1', text_before: 'Service:', options: [{ id: 'o1', text: 'Monitor' }] }] } }
  const original = JSON.stringify(raw)
  const normalized = normalizeChallengeQuestion(raw)
  assert.equal(normalized.prompt, 'Identify the correct service.\n\nNOTE: Choose each answer.')
  assert.equal(normalized.id, raw.id)
  assert.equal(normalized.content.dropdown_responses[0].id, 'r1')
  assert.equal(JSON.stringify(raw), original)
  const inline = renderToStaticMarkup(React.createElement(ChallengeQuestionInput, { question: { ...raw, prompt: 'Choose {blank1}', content: { inline_prompt: true, responses: [{ id: 'blank1', options: [{ id: 'o1', text: 'Azure' }] }] } }, onChange() {} }))
  assert.equal((inline.match(/Choose /g) ?? []).length, 1)
})

test('AI transport delivers deltas before completion and preserves the abort signal', async () => {
  const previousFetch = globalThis.fetch
  const encoder = new TextEncoder()
  let source
  let request
  let finished = false
  const events = []
  globalThis.fetch = async (url, init) => {
    request = init
    return new Response(new ReadableStream({ start(controller) { source = controller } }), { status: 200, headers: { 'Content-Type': 'text/event-stream' } })
  }
  try {
    const controller = new AbortController()
    const pending = challengeApi.explain('challenge-one', 'question-one', event => events.push(event), controller.signal).then(() => { finished = true })
    await new Promise(resolve => setTimeout(resolve, 0))
    source.enqueue(encoder.encode('event: delta\ndata: {"text":"First paragraph"}\n\n'))
    await new Promise(resolve => setTimeout(resolve, 0))
    assert.equal(events[0].event, 'delta')
    assert.equal(events[0].data.text, 'First paragraph')
    assert.equal(finished, false)
    assert.equal(request.signal, controller.signal)
    assert.equal(request.headers.Accept, 'text/event-stream')
    source.enqueue(encoder.encode('event: delta\ndata: {"text":" and more"}\n'))
    source.enqueue(encoder.encode('\nevent: done\ndata: {"answer":"First paragraph and more","incomplete":false}\n\n'))
    source.close()
    await pending
    assert.deepEqual(events.map(event => event.event), ['delta', 'delta', 'done'])
    assert.equal(events.at(-1).data.answer, 'First paragraph and more')
  } finally { globalThis.fetch = previousFetch }
})

test('AI transport reports interrupted streams while keeping previously delivered text', async () => {
  const previousFetch = globalThis.fetch
  const encoder = new TextEncoder()
  const delivered = []
  globalThis.fetch = async () => new Response(new ReadableStream({ start(controller) {
    controller.enqueue(encoder.encode('event: delta\ndata: {"text":"Partial explanation"}\n\nevent: error\ndata: {"message":"The stream failed; tokens refunded."}\n\n'))
    controller.close()
  } }), { status: 200, headers: { 'Content-Type': 'text/event-stream' } })
  try {
    await assert.rejects(challengeApi.explain('challenge-one', 'question-one', event => delivered.push(event)), /tokens refunded/)
    assert.equal(delivered[0].data.text, 'Partial explanation')
  } finally { globalThis.fetch = previousFetch }
})
