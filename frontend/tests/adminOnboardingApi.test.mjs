import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'

const vite = await createServer({ configFile: new URL('../vite.config.ts', import.meta.url).pathname, server: { middlewareMode: true, hmr: false }, appType: 'custom' })
const { api, ApiError } = await vite.ssrLoadModule('/src/api.ts')
const { buildCertificateOnboardingMetadata, validateLessonQuizQuestions } = await vite.ssrLoadModule('/src/onboardingPayload.ts')
after(async () => vite.close())

const quizId = 'a1234567-1234-4234-8234-123456789abc'
const metadata = buildCertificateOnboardingMetadata({
  id: '', provider_id: 'provider-1', name: 'Azure Fundamentals', exam_code: 'AZ-900', area: 'Cloud', level: 'Foundation', url: 'https://example.com/az-900',
  prerequisite_id: '', path_id: '', exam_id: '',
  learning_topics: [{ topic_title: 'Cloud Concepts', title: 'Cloud Concepts Notes', slug: 'cloud-concepts-notes', summary: '', duration_minutes: 10, example: '', simple_explanation: '', simple_example: '' }],
  quiz_questions: [{ topic_title: 'Cloud Concepts', quiz_id: quizId, prompt: 'What is cloud computing?', concept: 'Cloud computing', explanation: 'It provides resources on demand.', options: ['On-demand resources', 'Local-only hardware'], answer: 0 }],
  exam_questions: [{ prompt: 'Pick a cloud benefit.', concept: 'Scalability', difficulty: 'easy', question_type: 'single_choice', options: ['Scale on demand', 'Fixed capacity'], answers: [0], topic_title: 'Cloud Concepts', source_page: '' }],
})
const sampleFile = new File(['sample HTML lesson content'], 'cloud-concepts.html', { type: 'text/html' })

test('onboarding metadata matches the backend contract and excludes rejected keys', () => {
  assert.deepEqual(Object.keys(metadata.certificate).sort(), ['area', 'code', 'level', 'name', 'provider_id', 'url'])
  // The backend supplies its default certificate status for this onboarding form.
  assert.equal('status' in metadata.certificate, false)
  assert.equal('exam_code' in metadata.certificate, false)
  assert.equal('subject_area' in metadata.certificate, false)
  assert.equal('official_url' in metadata.certificate, false)
  assert.deepEqual(metadata.learning_topics[0].topic_title, 'Cloud Concepts')
  assert.equal('topic' in metadata.learning_topics[0], false)
  assert.equal(metadata.learning_topics[0].file_part, 'html_0')
  assert.equal(metadata.quiz_questions[0].quiz_id, quizId)
  assert.equal(metadata.quiz_questions[0].options.filter(option => option.is_correct).length, 1)
  assert.equal('title' in metadata.practice_bank, false)
  assert.deepEqual(Object.keys(metadata.practice_bank).sort(), ['exam_id', 'questions', 'version'])
  const draftQuestion = { topic_title: 'Cloud Concepts', quiz_id: quizId, prompt: 'What is cloud computing?', concept: 'Cloud computing', explanation: 'It provides resources on demand.', options: ['On-demand resources', 'Local-only hardware'], answer: 0 }
  assert.equal(validateLessonQuizQuestions([draftQuestion], { 'Cloud Concepts': [quizId] }), true)
  assert.equal(validateLessonQuizQuestions([draftQuestion], { 'Cloud Concepts': [] }), false)
  assert.equal(validateLessonQuizQuestions([{ ...draftQuestion, quiz_id: '' }], { 'Cloud Concepts': [] }), true)
  assert.equal(validateLessonQuizQuestions([{ ...draftQuestion, quiz_id: '' }], { 'Cloud Concepts': [quizId] }), true)
  assert.equal(validateLessonQuizQuestions([{ ...draftQuestion, quiz_id: '' }], { 'Cloud Concepts': [quizId, 'b1234567-1234-4234-8234-123456789abc'] }), false)
  assert.equal(validateLessonQuizQuestions([draftQuestion], { 'Cloud Concepts': [quizId, 'b1234567-1234-4234-8234-123456789abc'] }), true)
  assert.equal(validateLessonQuizQuestions([{ ...draftQuestion, options: ['Only one'], answer: 0 }], { 'Cloud Concepts': [] }), false)
  const noQuizMetadata = buildCertificateOnboardingMetadata({
    id: '', provider_id: 'provider-1', name: 'New course', exam_code: 'NEW-1', area: 'Cloud', level: 'Foundation', url: '',
    prerequisite_id: '', path_id: '', exam_id: '', learning_topics: [], quiz_questions: [{ ...draftQuestion, quiz_id: '' }], exam_questions: [],
  })
  assert.equal('quiz_id' in noQuizMetadata.quiz_questions[0], false)
})

test('new onboarding sends metadata and named HTML lesson parts to the create route with credentials and idempotency key', async () => {
  const originalFetch = globalThis.fetch
  let request
  globalThis.fetch = async (url, init) => { request = { url, init }; return new Response(JSON.stringify({ credential: { id: 'credential-1' }, quizzes: [{ id: quizId, topic_id: 'topic-1', title: 'Cloud Concepts Quiz', created: true }], quiz_question_ids: ['question-1'], learning_topics: [] }), { status: 200, headers: { 'Content-Type': 'application/json' } }) }
  try {
    const response = await api.onboardCertificate(null, metadata, [{ file_part: 'html_0', file: sampleFile }], 'retry-key-1')
    assert.equal(response.credential.id, 'credential-1')
    assert.deepEqual(response.quizzes, [{ id: quizId, topic_id: 'topic-1', title: 'Cloud Concepts Quiz', created: true }])
    assert.equal(request.url, '/api/v1/content/certificates/onboard')
    assert.equal(request.init.method, 'POST')
    assert.equal(request.init.credentials, 'include')
    assert.equal(request.init.headers['Idempotency-Key'], 'retry-key-1')
    assert.equal(request.init.headers['Content-Type'], undefined)
    assert.equal(request.init.body.get('metadata'), JSON.stringify(metadata))
    const submitted = JSON.parse(request.init.body.get('metadata'))
    assert.deepEqual(submitted, metadata)
    assert.equal(submitted.quiz_questions[0].quiz_id, quizId)
    assert.equal(request.init.body.get('html_0').name, 'cloud-concepts.html')
    const forbiddenFields = new Set(['exam_code', 'subject_area', 'official_url'])
    const hasForbiddenField = (value) => value && typeof value === 'object' && Object.entries(value).some(([key, child]) => forbiddenFields.has(key) || hasForbiddenField(child))
    assert.equal(hasForbiddenField(submitted), false)
    assert.equal('topic' in submitted.learning_topics[0], false)
    assert.equal('title' in submitted.practice_bank, false)
  } finally { globalThis.fetch = originalFetch }
})

test('new topic onboarding omits quiz_id so the backend can create a draft quiz', async () => {
  const originalFetch = globalThis.fetch
  let request
  globalThis.fetch = async (url, init) => { request = { url, init }; return new Response(JSON.stringify({ quizzes: [{ id: quizId, topic_id: 'new-topic', title: 'Architecture Quiz', created: true }], quiz_question_ids: ['question-1'] }), { status: 200, headers: { 'Content-Type': 'application/json' } }) }
  const noQuizMetadata = buildCertificateOnboardingMetadata({
    id: '', provider_id: 'provider-1', name: 'New course', exam_code: 'NEW-1', area: 'Cloud', level: 'Foundation', url: '',
    prerequisite_id: '', path_id: '', exam_id: '', learning_topics: [],
    quiz_questions: [{ topic_title: 'New topic', quiz_id: '', prompt: 'Question?', concept: 'Concept', explanation: 'Explanation', options: ['Correct', 'Wrong'], answer: 0 }],
    exam_questions: [],
  })
  try {
    const response = await api.onboardCertificate(null, noQuizMetadata, [], 'new-topic-key')
    const submitted = JSON.parse(request.init.body.get('metadata'))
    assert.equal('quiz_id' in submitted.quiz_questions[0], false)
    assert.equal(request.init.method, 'POST')
    assert.equal(request.init.headers['Idempotency-Key'], 'new-topic-key')
    assert.equal(response.quizzes[0].created, true)
    assert.deepEqual(response.quiz_question_ids, ['question-1'])
  } finally { globalThis.fetch = originalFetch }
})

test('editing uses credential ID route and PUT with the supplied retry key', async () => {
  const originalFetch = globalThis.fetch
  let request
  globalThis.fetch = async (url, init) => { request = { url, init }; return new Response(JSON.stringify({ credential: { id: 'credential-42' } }), { status: 200, headers: { 'Content-Type': 'application/json' } }) }
  try {
    await api.onboardCertificate('credential-42', metadata, [], 'retry-key-2')
    assert.equal(request.url, '/api/v1/content/certificates/credential-42/onboard')
    assert.equal(request.init.method, 'PUT')
    assert.equal(request.init.body.get('metadata'), JSON.stringify(metadata))
    assert.equal(request.init.headers['Idempotency-Key'], 'retry-key-2')
  } finally { globalThis.fetch = originalFetch }
})

test('validation responses expose clean field-level errors from nested metadata paths', async () => {
  const originalFetch = globalThis.fetch
  globalThis.fetch = async () => new Response(JSON.stringify({ error: { message: 'Request validation failed', details: [
    { loc: ['body', 'metadata', 'certificate', 'name'], msg: 'Field required' },
    { loc: ['body', 'metadata', 'quiz_questions', 0, 'quiz_id'], msg: 'Input should be a valid UUID' },
  ] } }), { status: 422, headers: { 'Content-Type': 'application/json' } })
  try {
    await assert.rejects(api.onboardCertificate(null, metadata, [], 'retry-key-3'), error => {
      assert.ok(error instanceof ApiError)
      assert.equal(error.status, 422)
      assert.equal(error.fieldErrors['certificate.name'], 'This field is required.')
      assert.equal(error.fieldErrors['quiz_questions.0.quiz_id'], 'Choose a valid existing item.')
      assert.equal(error.message.includes('Field required'), false)
      return true
    })
  } finally { globalThis.fetch = originalFetch }
})

test('retrying the same unchanged multipart payload can reuse its idempotency key', async () => {
  const originalFetch = globalThis.fetch
  const keys = []
  globalThis.fetch = async (_url, init) => { keys.push(init.headers['Idempotency-Key']); return new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } }) }
  try {
    await api.onboardCertificate(null, metadata, [{ file_part: 'html_0', file: sampleFile }], 'same-key')
    await api.onboardCertificate(null, metadata, [{ file_part: 'html_0', file: sampleFile }], 'same-key')
    assert.deepEqual(keys, ['same-key', 'same-key'])
  } finally { globalThis.fetch = originalFetch }
})
