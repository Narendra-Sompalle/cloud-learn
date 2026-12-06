import { ApiError, getCatalog, getLearnerCatalog, getQuiz, pathHours, pathProvider, pathTitle, pathTopics, signIn, signUp, submitQuiz, submitPracticeAttempt, subscribeToAuthExpiry, TERMS_VERSION } from '@/services/api'

let mockFetch: jest.Mock

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (name: string) => headers[name.toLowerCase()] ?? (name.toLowerCase() === 'content-type' ? 'application/json' : null) },
    json: async () => body,
  } as unknown as Response
}

describe('Cloudpath API client', () => {
  beforeEach(() => {
    mockFetch = jest.fn()
    globalThis.fetch = mockFetch as unknown as typeof fetch
  })

  it('uses the public catalog for signed-out browse and normalizes empty results', async () => {
    mockFetch.mockResolvedValueOnce(jsonResponse({ items: [] }))
    await expect(getCatalog()).resolves.toEqual([])
    expect(mockFetch).toHaveBeenCalledWith('https://api.cloudpath.test/api/v1/public/catalog', expect.objectContaining({ credentials: 'include' }))
  })

  it('reads full paths only through the authenticated catalog endpoint', async () => {
    mockFetch.mockResolvedValueOnce(jsonResponse({ providers: [], paths: [{ id: 'path-a', name: 'A' }] }))
    await expect(getLearnerCatalog()).resolves.toEqual([{ id: 'path-a', name: 'A' }])
    expect(mockFetch.mock.calls[0][0]).toContain('/api/v1/catalog')
    expect(mockFetch.mock.calls[0][0]).not.toContain('/public/')
  })

  it('normalizes an authorization error without hiding the backend detail', async () => {
    mockFetch.mockResolvedValueOnce(jsonResponse({ detail: 'Invalid email or password' }, 401))
    await expect(signIn('learner@example.com', 'bad-password')).rejects.toMatchObject({
      name: 'ApiError', status: 401, message: 'Invalid email or password',
    })
  })

  it('sends explicit current terms acceptance for signup', async () => {
    mockFetch.mockResolvedValueOnce(jsonResponse({ user: { id: 'user-1', learner_id: 'learner-1' } }, 201))
    await signUp(' Learner@example.com ', 'long-password', 'Learner Name', true)
    const [url, options] = mockFetch.mock.calls[0]
    expect(url).toContain('/api/v1/auth/signup')
    expect(JSON.parse(options.body)).toEqual({
      email: 'Learner@example.com', password: 'long-password', display_name: 'Learner Name',
      accepted_terms: true, terms_version: TERMS_VERSION,
    })
  })

  it('submits option identifiers for server grading', async () => {
    mockFetch.mockResolvedValueOnce(jsonResponse({ attempt_id: 'attempt-1', score: 1, total: 1, passed: true, answers: [] }, 201))
    await submitQuiz('quiz-1', 'learner-1', 'path-a', [{ question_id: 'question-1', option_id: 'option-1' }])
    const [url, options] = mockFetch.mock.calls[0]
    expect(url).toContain('/api/v1/quizzes/quiz-1/attempts?learner_id=learner-1')
    expect(JSON.parse(options.body)).toEqual({ path_id: 'path-a', answers: [{ question_id: 'question-1', option_id: 'option-1' }] })
    expect(options.headers.Origin).toBe('https://cloudpath.test')
  })

  it('handles public catalog items with missing optional fields', async () => {
    mockFetch.mockResolvedValueOnce(jsonResponse({ items: [{ id: 'x', provider: 'Cloud', title: 'Path', hours: '4', topic_count: 2 }] }))
    const paths = await getCatalog()
    expect(pathTitle(paths[0])).toBe('Path')
    expect(pathProvider(paths[0])).toBe('Cloud')
    expect(pathHours(paths[0])).toBe(4)
    expect(pathTopics(paths[0])).toEqual([])
  })

  it('turns network failures into an actionable API error', async () => {
    mockFetch.mockRejectedValueOnce(new TypeError('network unavailable'))
    await expect(getQuiz('quiz-1')).rejects.toMatchObject({
      name: 'ApiError', message: 'Could not reach Cloudpath. Check the API address and your network connection.',
    })
    expect(mockFetch).toHaveBeenCalledTimes(1)
  })
})

it('joins provider records onto authenticated paths for the same course branding as web', async () => {
  globalThis.fetch = jest.fn().mockResolvedValue(jsonResponse({ providers: [{ id: 'azure', name: 'Microsoft Azure' }], paths: [{ id: 'course', provider_id: 'azure', name: 'Azure Fundamentals' }] }))
  const paths = await getLearnerCatalog()
  expect(paths[0].provider_name).toBe('Microsoft Azure')
})

it('preserves the backend structured authentication error message', async () => {
  globalThis.fetch = jest.fn().mockResolvedValue(jsonResponse({ error: { code: 'request_error', message: 'Invalid or expired session' } }, 401))
  await expect(getQuiz('quiz-1')).rejects.toMatchObject({ status: 401, message: 'Invalid or expired session' })
})

it('bounds stalled API requests and reports an actionable timeout', async () => {
  jest.useFakeTimers()
  globalThis.fetch = jest.fn((_url, options) => new Promise((_resolve, reject) => { options.signal.addEventListener('abort', () => reject(new Error('aborted'))) })) as unknown as typeof fetch
  try {
    const promise = expect(getQuiz('quiz')).rejects.toMatchObject({ name: 'ApiError', message: 'Cloudpath took too long to respond. Refresh before retrying a saved action.' })
    await jest.advanceTimersByTimeAsync(30000)
    await promise
  } finally { jest.useRealTimers() }
})

it('signals private session expiry while leaving credential rejection local to the login form', async () => {
  const expired = jest.fn()
  const unsubscribe = subscribeToAuthExpiry(expired)
  globalThis.fetch = jest.fn().mockResolvedValue(jsonResponse({ error: { message: 'Authentication required' } }, 401))
  try {
    await expect(signIn('learner@example.com', 'wrong-password')).rejects.toMatchObject({ status: 401 })
    expect(expired).not.toHaveBeenCalled()
    await expect(getQuiz('protected')).rejects.toMatchObject({ status: 401 })
    expect(expired).toHaveBeenCalledTimes(1)
  } finally { unsubscribe() }
})

it('rejects the successful HTML fallback from a stale Expo server with a configuration error', async () => {
  const parse = jest.fn().mockRejectedValue(new SyntaxError('Unexpected token <'))
  globalThis.fetch = jest.fn().mockResolvedValue({ ok: true, status: 200, headers: { get: () => 'text/html' }, json: parse })
  await expect(signIn('learner@example.com', 'valid-password')).rejects.toMatchObject({ name: 'ApiError', message: expect.stringContaining('unexpected response') })
  expect(parse).not.toHaveBeenCalled()
})
it('reports malformed JSON without leaking a raw parser exception to the login screen', async () => {
  globalThis.fetch = jest.fn().mockResolvedValue({ ok: true, status: 200, headers: { get: () => 'application/json' }, json: async () => { throw new SyntaxError('unexpected token') } })
  await expect(signIn('learner@example.com', 'valid-password')).rejects.toMatchObject({ name: 'ApiError', message: expect.stringContaining('unreadable JSON') })
})

it('maps practice choice values to the backend grading fields and retains structured responses', async () => {
  globalThis.fetch = jest.fn().mockResolvedValue(jsonResponse({ score: 3 }))
  await submitPracticeAttempt('attempt', [
    { question_id: 'single', response: 'option-a' },
    { question_id: 'multiple', response: ['option-a', 'option-b'] },
    { question_id: 'statements', response: { statement: 'yes' } },
  ])
  expect(JSON.parse((globalThis.fetch as jest.Mock).mock.calls[0][1].body)).toEqual({ answers: [
    { question_id: 'single', selected_option_id: 'option-a' },
    { question_id: 'multiple', selected_option_ids: ['option-a', 'option-b'] },
    { question_id: 'statements', response: { statement: 'yes' } },
  ] })
})
