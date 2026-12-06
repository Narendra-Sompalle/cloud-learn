// Real HTTP/browser integration against integration/backend.py. No API mocks.
const { spawn } = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const WS = require('ws')
const preview = new URL(process.argv[2] || 'http://localhost:8091')
const invalidOnly = process.argv.includes('--invalid-only')
const challengesOnly = process.argv.includes('--challenges')
const practiceOnly = process.argv.includes('--practice')
const leaderboardOnly = process.argv.includes('--leaderboard')
const communityOnly = process.argv.includes('--community')
const motionOnly = process.argv.includes('--motion')
const streakOnly = process.argv.includes('--streak')
const lessonOnly = process.argv.includes('--lesson')
const learningRoadOnly = process.argv.includes('--learning-road')
const executable = process.env.MOBILE_TEST_CHROME || path.join(os.homedir(), '.cache/ms-playwright/chromium-1254/chrome-linux64/chrome')
const report = { mode: invalidOnly ? 'running-preview-invalid-login' : 'real-backend-isolated-database', preview: preview.origin, checks: [], apiFailures: [] }
report.consoleErrors = []
let providerStub = false
const delay = ms => new Promise(resolve => setTimeout(resolve, ms))
function check(name, value) { report.checks.push({ name, passed: Boolean(value) }); if (!value) throw new Error(name); console.log(`PASS ${name}`) }
async function main() {
  if (!invalidOnly) {
    const marker = await fetch(new URL('/api/v1/__mobile_integration__', preview)).then(response => response.json())
    if (marker.isolated !== true) throw new Error('Refusing test writes: the preview does not point at the isolated integration backend.')
    if (challengesOnly && !marker.challenge_fixture) throw new Error('Use integration/backend.py --challenge-fixture for the two-player challenge checks.')
    if (leaderboardOnly && !marker.leaderboard_fixture) throw new Error('Use integration/backend.py --challenge-fixture --leaderboard-fixture for the ranking checks.')
    if (communityOnly && !marker.community_fixture) throw new Error('Use integration/backend.py --community-fixture for the community checks.')
    if (streakOnly && !marker.streak_fixture) throw new Error('Use integration/backend.py --streak-fixture for streak checks.')
    if (lessonOnly && (!marker.lesson_fixture || !marker.provider_stub)) throw new Error('Use --lesson-fixture --stub-ai for lesson and bot checks.')
    providerStub = marker.provider_stub === true
    report.providerStub = providerStub
  }
  const chrome = spawn(executable, ['--headless', '--no-sandbox', '--disable-gpu', '--remote-debugging-port=0', `--user-data-dir=${fs.mkdtempSync(path.join(os.tmpdir(), 'mobile-real-api-browser-'))}`, 'about:blank'])
  let socket
  try {
    const endpoint = await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('Chrome startup timed out')), 20000)
      chrome.stderr.on('data', value => { const match = String(value).match(/DevTools listening on (ws:\/\/[^\s]+)/); if (match) { clearTimeout(timeout); resolve(match[1]) } })
      chrome.on('error', reject)
    })
    socket = new WS(endpoint)
    await new Promise((resolve, reject) => { socket.once('open', resolve); socket.once('error', reject) })
    let serial = 0
    const pending = new Map()
    const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
      const id = ++serial
      const timeout = setTimeout(() => { pending.delete(id); reject(new Error(`Browser command timed out: ${method}`)) }, 60000)
      pending.set(id, { resolve, reject, timeout })
      socket.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }))
    })
    socket.on('message', raw => {
      const message = JSON.parse(raw)
      if (message.id) {
        const item = pending.get(message.id)
        if (item) { pending.delete(message.id); clearTimeout(item.timeout); message.error ? item.reject(new Error(message.error.message)) : item.resolve(message.result) }
      }
      if (message.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(message.params.type)) report.consoleErrors.push(message.params.args.map(arg => arg.value ?? arg.description ?? '').join(' '))
      if (message.method === 'Network.responseReceived') {
        const response = message.params.response
        if (response.url.includes('/api/v1/') && response.status >= 400 && !response.url.includes('/auth/me') && !response.url.includes('/auth/login')) report.apiFailures.push({ path: new URL(response.url).pathname, status: response.status })
      }
    })
    const { targetId } = await send('Target.createTarget', { url: 'about:blank' })
    const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true })
    const command = (method, params) => send(method, params, sessionId)
    const evaluate = async expression => {
      const result = await command('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
      if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text)
      return result.result.value
    }
    await command('Page.enable'); await command('Network.enable'); await command('Runtime.enable')
    await command('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true })
    const waitFor = async (name, expression) => {
      for (let attempt = 0; attempt < 80; attempt++) { if (await evaluate(expression).catch(() => false)) return; await delay(500) }
      const shot = await command('Page.captureScreenshot', { format: 'png' }).catch(() => null)
      if (shot) fs.writeFileSync(path.join(os.tmpdir(), 'mobile-integration-failure.png'), Buffer.from(shot.data, 'base64'))
      report.failureText = await evaluate('document.body.innerText')
      report.failureControls = await evaluate("[...document.querySelectorAll('[role=\"radio\"],[role=\"button\"]')].map(node => ({text:node.textContent, checked:node.getAttribute('aria-checked'),label:node.getAttribute('aria-label')}))")
      report.failureReading = await evaluate("[...document.querySelectorAll('[data-testid=\"lesson-reading-scroll\"],[aria-label=\"Reading progress\"]')].map(n=>({tag:n.tagName,id:n.getAttribute('data-testid'),attrs:n.outerHTML.slice(0,700),scrollHeight:n.scrollHeight,clientHeight:n.clientHeight,scrollTop:n.scrollTop}))")
      throw new Error(`Timed out waiting for ${name}. Visible text: ${(await evaluate('document.body.innerText')).slice(-600)}`)
    }
    const navigate = async (route, marker) => { await command('Page.navigate', { url: new URL(route, preview).href }); await waitFor(marker, `document.body.innerText.includes(${JSON.stringify(marker)})`) }
    const fill = async (label, value) => {
      await evaluate(`(() => { const input = [...document.querySelectorAll('[aria-label=' + ${JSON.stringify(JSON.stringify(label))} + ']')].find(node => node.getClientRects().length && getComputedStyle(node).visibility !== 'hidden'); if (!input) throw new Error('Missing input: ' + ${JSON.stringify(label)}); input.focus(); input.select(); })()`)
      await command('Input.insertText', { text: value })
    }
    const click = async (name, role = 'button', last = false) => {
      await evaluate(`(() => { const matches = [...document.querySelectorAll('[role="${role}"]')].filter(node => (node.textContent.trim() === ${JSON.stringify(name)} || node.getAttribute('aria-label') === ${JSON.stringify(name)}) && node.getClientRects().length && getComputedStyle(node).visibility !== 'hidden'); const node = matches[${last ? 'matches.length - 1' : '0'}]; if (!node) throw new Error('Missing control: ' + ${JSON.stringify(name)}); node.click(); })()`)
    }
    const api = async (route, options = {}) => evaluate(`(async () => { const response = await fetch(${JSON.stringify(route)}, { credentials: 'include', ...${JSON.stringify(options)}, headers: { 'Content-Type': 'application/json' } }); const data = await response.json(); return { status: response.status, data }; })()`)
    const clickContaining = async (name, role = 'button') => evaluate(`(() => { const node = [...document.querySelectorAll('[role="${role}"]')].find(item => item.textContent.includes(${JSON.stringify(name)}) && item.getClientRects().length); if (!node) throw new Error('Missing control containing ' + ${JSON.stringify(name)}); node.click(); })()`)
    const login = async suffix => {
      await navigate('/login', 'Continue your learning')
      await fill('Email', invalidOnly ? 'mobile-connectivity-check@example.invalid' : `mobile-integration-${suffix}@example.invalid`)
      await fill('Password', invalidOnly ? 'NoRealAccount-2026' : 'Integration-only-passphrase-2026')
      await click('Sign in')
    }
    if (invalidOnly) {
      await login('a')
      await waitFor('backend credential error', "document.body.innerText.includes('Invalid email or password')")
      check('running preview renders the backend JSON login rejection instead of the generic parser error', true)
      return
    }
    await login('a')
    await waitFor('login success', "!document.querySelector('[aria-label=\"Password\"]')")
    const a = await api('/api/v1/auth/me')
    check('login followed by auth/me retains the HttpOnly account session', a.status === 200 && a.data.email === 'mobile-integration-a@example.invalid')
    check('session cookie is not exposed through document.cookie', !(await evaluate('document.cookie')).includes('cloudpath_session'))
    if (lessonOnly) {
      await require('./lesson-flows.cjs')({command,evaluate,waitFor,navigate,fill,click,clickContaining,api,check,delay,login})
      return
    }
    if (learningRoadOnly) {
      await require('./learning-road-flows.cjs')({command,evaluate,waitFor,navigate,fill,click,clickContaining,api,check,delay})
      return
    }
    if (streakOnly) {
      await require('./streak-flows.cjs')({command,evaluate,waitFor,navigate,fill,click,api,check,delay,login})
      return
    }
    if (motionOnly) {
      await require('./motion-flows.cjs')({command,evaluate,waitFor,navigate,fill,click,api,check,delay})
      return
    }
    if (leaderboardOnly) {
      await require('./leaderboard-flows.cjs')({ command, evaluate, waitFor, navigate, fill, click, api, check, delay })
      return
    }
    if (communityOnly) {
      await require('./community-flows.cjs')({ command,evaluate,waitFor,navigate,fill,click,api,check,delay })
      return
    }
    if (practiceOnly) {
      await require('./practice-flows.cjs')({ command, evaluate, waitFor, navigate, fill, click, clickContaining, api, check, delay })
      return
    }
    if (challengesOnly) {
      await require('./challenge-flows.cjs')({ preview, command, evaluate, waitFor, navigate, fill, click, clickContaining, api, check, delay })
      return
    }
    await api('/api/v1/learner-profiles/me', { method: 'PATCH', body: JSON.stringify({ display_name: 'Integration Learner A' }) })
    await navigate('/profile', 'Integration Learner A')
    check('session survives a full browser page reload', true)
    await click('Edit name'); await fill('Display name', 'Integration Mobile A'); await click('Save name')
    await waitFor('saved name', "document.body.innerText.includes('Name updated across your Cloud Learning account.')")
    check('profile name edit reaches the actual backend', (await api('/api/v1/learner-profiles/me')).data.display_name === 'Integration Mobile A')
    await click('Settings', 'tab'); await fill('Weekly target minutes', '420'); await click('Save weekly goal')
    await waitFor('saved goal', "document.body.innerText.includes('Weekly study target saved.')")
    check('study-goal UI write is persisted and refetched', (await api(`/api/v1/learners/${a.data.learner_id}/study-goal`)).data.weekly_minutes === 420)
    const learner = `/api/v1/learners/${a.data.learner_id}`
    const reads = ['/api/v1/catalog', `${learner}/progress`, `${learner}/dashboard`, `${learner}/certificates`, `${learner}/certifications`, `${learner}/practice-tests`, `${learner}/support-tickets`, '/api/v1/coins/wallet', '/api/v1/coins/transactions', '/api/v1/coins/leaderboard?period=daily&timezone=UTC', '/api/v1/learner-profiles/requests', '/api/v1/learner-profiles/me/followers', '/api/v1/learner-profiles/me/following', '/api/v1/quiz-challenges/courses', '/api/v1/quiz-challenges/recommendations', '/api/v1/quiz-challenges/notifications', '/api/v1/quiz-challenges?direction=all', '/api/v1/active-duels/courses', '/api/v1/active-duels/recommendations', '/api/v1/discussions?sort=trending', '/api/v1/discussions/courses', '/api/v1/exams', '/api/v1/providers', '/api/v1/help/articles']
    for (const route of reads) { const response = await api(route); check(`authenticated JSON ${route}`, response.status === 200) }
    const active = await api(`${learner}/active-path?path_id=aws-learning`, { method: 'PUT' })
    check('active course write persists for the authenticated learner', active.status === 200 && (await api(`${learner}/progress`)).data.active_path_id === 'aws-learning')
    if ((await api(`${learner}/saved-topics`)).data.some(topic => topic.topic_id === 'practice-topic-0')) await api(`${learner}/saved-topics/practice-topic-0`, { method: 'PUT' })
    const saved = await api(`${learner}/saved-topics/practice-topic-0`, { method: 'PUT' })
    check('saved topic write/read share the same account', saved.status === 200 && (await api(`${learner}/saved-topics`)).data.some(topic => topic.topic_id === 'practice-topic-0'))
    await navigate('/learn', 'My learning')
    await waitFor('next learning action', "document.body.innerText.includes('UP NEXT · LESSON')")
    check('phone shows five native section tabs', await evaluate('document.querySelectorAll(\'[role="tab"][aria-label]\').length >= 5'))
    await click('Continue learning')
    await waitFor('home continue opens the roadmap', "location.pathname === '/path/aws-learning' && Boolean(document.querySelector('[data-testid=\"learning-road\"]'))")
    check('Continue learning opens the path instead of skipping into a lesson', true)
    check('the first roadmap lesson is visible without scrolling through an introductory card', await evaluate("document.querySelector('[data-testid=\"lesson-stop-0\"]').getBoundingClientRect().top < innerHeight - 180"))
    await click('Practice topic 0. Up next')
    await waitFor('roadmap topic opens a lesson', "location.pathname.includes('/lesson/aws-learning/practice-topic-0') && document.body.innerText.includes('Practice topic 0')")
    await click('Back to learning path')
    await waitFor('lesson back returns to its path', "location.pathname === '/path/aws-learning' && Boolean(document.querySelector('[data-testid=\"learning-road\"]'))")
    check('selecting a roadmap topic and returning from its lesson preserves course context', true)
    await navigate('/learn', 'My learning')
    await waitFor('learning card after returning', "document.body.innerText.includes('UP NEXT · LESSON')")
    const learnImage = await command('Page.captureScreenshot', { format: 'png' })
    fs.writeFileSync(path.join(os.tmpdir(), 'mobile-real-backend-learn.png'), Buffer.from(learnImage.data, 'base64'))
    for (const width of [320, 390, 768]) {
      await command('Emulation.setDeviceMetricsOverride', { width, height: 844, deviceScaleFactor: 1, mobile: true })
      await delay(250)
      check(`learning layout fits ${width}px viewport`, await evaluate('document.documentElement.scrollWidth <= window.innerWidth'))
    }
    await command('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true })
    await click('Courses', 'tab')
    await waitFor('course discovery', "document.body.innerText.includes('AWS learning path') && Boolean(document.querySelector('[aria-label=\"Search learning paths\"]'))")
    check('course discovery is separate from the next-lesson view', true)
    await click('My learning', 'tab')
    check('signed-in header does not repeat bottom navigation or account tools', await evaluate("!document.querySelector('[aria-label=\"Open all sections\"]') && !document.querySelector('[aria-label=\"Open profile\"]') && !document.querySelector('[aria-label=\"Open XP wallet\"]')"))
    await click('Courses', 'tab')
    await click('Completed')
    await waitFor('completed courses filter', "document.body.innerText.includes('No matching paths')")
    await click('In progress')
    await waitFor('enrolled course filter', "document.body.innerText.includes('AWS learning path')")
    check('one course list retains progress and completion filters', true)
    await navigate('/practice', 'Build confidence')
    await click('Practice Tests')
    await waitFor('practice tests destination', "location.pathname === '/practice-tests' && document.body.innerText.includes('[Synthetic demo] Test exam')")
    await click('Back to Practice')
    await waitFor('practice hub return', "location.pathname === '/practice'")
    await click('Challenges')
    await waitFor('challenge destination', "location.pathname === '/challenges' && document.body.innerText.includes('Offline')")
    await click('Back to Practice')
    await waitFor('practice hub return from challenges', "location.pathname === '/practice'")
    check('Practice hub opens both activities and each activity returns to the hub', true)
    await navigate('/profile', 'Integration Mobile A')
    check('profile keeps wallet and support together with one visible sign-out action', await evaluate("document.body.innerText.includes('Wallet & rewards') && document.body.innerText.includes('Help & support') && !document.body.innerText.includes('My Courses') && [...document.querySelectorAll('[role=\"button\"]')].filter(node => node.getAttribute('aria-label') === 'Sign out').length === 1"))
    await click('Wallet & rewards')
    await waitFor('wallet destination', "document.body.innerText.includes('Learning wallet')")
    await click('Back to Profile')
    await waitFor('profile return', "document.body.innerText.includes('Integration Mobile A')")
    await click('Connections')
    await waitFor('connections destination', "document.body.innerText.includes('Your connections')")
    await click('Back to Profile')
    await waitFor('profile return', "document.body.innerText.includes('Integration Mobile A')")
    await click('Help & support')
    await waitFor('support destination', "document.body.innerText.includes('How can we help?')")
    check('profile account tools open existing backend screens', true)
    await navigate('/profile?tab=wallet', 'Learning wallet')
    check('previous wallet links still reach the canonical wallet screen', true)
    const discussions = await api('/api/v1/discussions?sort=trending&limit=30&offset=0')
    if (!discussions.data.items.some(item => item.title === 'How do you keep a study habit?')) {
      const question = await api('/api/v1/discussions', { method: 'POST', body: JSON.stringify({ title: 'How do you keep a study habit?', body: 'I am learning cloud fundamentals. What helps you make a little progress every day?', tags: ['cloud', 'study'], course_id: null }) })
      check('community content is created through the isolated backend API', question.status === 201)
    }
    await command('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] })
    const pages = [
      ['learn', '/learn', 'My learning', "document.body.innerText.includes('UP NEXT · LESSON')"],
      ['path', '/path/aws-learning', 'AWS learning path', "Boolean(document.querySelector('[data-testid=\"learning-road\"]')) && Boolean(document.querySelector('[data-testid=\"lesson-stop-1\"][aria-disabled=\"true\"]'))"],
      ['community', '/discussions', 'Community', "document.body.innerText.includes('How do you keep a study habit?')"],
      ['leaderboard', '/leaderboard', 'Leaderboard', "!document.querySelector('[aria-label=\"Loading section\"]')"],
      ['profile', '/profile', 'Integration Mobile A', "!document.body.innerText.includes('Loading profile…')"],
      ['practice', '/practice', 'Build confidence', "Boolean(document.querySelector('[aria-label=\"Practice Tests\"]'))"],
      ['practice-tests', '/practice-tests', '[Synthetic demo] Test exam', "document.body.innerText.includes('[Synthetic demo] Test exam')"],
      ['challenges', '/challenges', 'Select Opponent', "Boolean(document.querySelector('[aria-label=\"Offline\"][aria-selected=\"true\"]'))"],
      ['wallet', '/wallet', 'Learning wallet', "document.body.innerText.includes('AVAILABLE XP')"],
      ['connections', '/connections', 'Your connections', "!document.querySelector('[aria-label=\"Loading section\"]')"],
      ['help', '/help', 'How can we help?', "Boolean(document.querySelector('[aria-label=\"Support subject\"]'))"],
      ['notifications', '/notifications', 'Notifications', "!document.querySelector('[aria-label=\"Loading section\"]')"],
    ]
    for (const width of [390, 1440]) {
      await command('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: true })
      for (const [name, route, marker, ready] of pages) {
        await navigate(route, marker); await waitFor(name + ' content', ready); await delay(350)
        const frame = await evaluate(`(() => { const r = document.querySelector('[data-testid="mobile-app-frame"]').getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: Math.min(r.height, innerHeight), scale: 1 }; })()`)
        check(`${name} stays within the app canvas at ${width}px`, frame.width <= Math.min(width, 520) + 1 && await evaluate('document.documentElement.scrollWidth <= innerWidth'))
        if (name === 'path') {
          check(`path nodes remain round and lesson cards do not overlap at ${width}px`, await evaluate(`(() => { const nodes = [...document.querySelectorAll('[data-testid^="learning-node-"]')].map(node => node.getBoundingClientRect()); const cards = [...document.querySelectorAll('[data-testid^="lesson-stop-"]')].map(node => node.getBoundingClientRect()); return nodes.length >= 3 && nodes.every(r => Math.abs(r.width - r.height) < 1) && cards.every((r, i) => !i || r.top >= cards[i - 1].bottom); })()`))
        }
        if (name === 'profile') {
          check(`all three profile tabs fit the app canvas at ${width}px`, await evaluate(`(() => { const names = ['Overview', 'Achievements', 'Settings']; const tabs = [...document.querySelectorAll('[role="tab"]')].filter(node => names.includes(node.textContent.trim())); const frame = document.querySelector('[data-testid="mobile-app-frame"]').getBoundingClientRect(); return tabs.length === 3 && tabs.every(node => { const r = node.getBoundingClientRect(); return r.left >= frame.left && r.right <= frame.right; }); })()`))
        }
        const shot = await command('Page.captureScreenshot', { format: 'png', clip: frame })
        fs.writeFileSync(path.join(os.tmpdir(), `mobile-review-${name}-${width}.png`), Buffer.from(shot.data, 'base64'))
        if (name === 'profile' && width === 390) {
          for (const tab of ['Achievements', 'Settings']) {
            await click(tab, 'tab'); await delay(200)
            const tabShot = await command('Page.captureScreenshot', { format: 'png', clip: frame })
            fs.writeFileSync(path.join(os.tmpdir(), `mobile-review-profile-${tab.toLowerCase()}-390.png`), Buffer.from(tabShot.data, 'base64'))
          }
          await click('Overview', 'tab')
        }
        if (name === 'path' && width === 1440) {
          const wide = await command('Page.captureScreenshot', { format: 'png' })
          fs.writeFileSync(path.join(os.tmpdir(), 'mobile-review-wide-browser.png'), Buffer.from(wide.data, 'base64'))
        }
      }
    }
    await navigate('/learn', 'My learning')
    await waitFor('animated learning card', "Boolean(document.querySelector('[data-testid=\"floating-mascot\"]'))")
    await command('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] })
    await delay(450)
    const motionFirst = await evaluate("getComputedStyle(document.querySelector('[data-testid=\"floating-mascot\"]')).transform")
    await delay(450)
    check('mascot has gentle motion when enabled', motionFirst !== await evaluate("getComputedStyle(document.querySelector('[data-testid=\"floating-mascot\"]')).transform"))
    await command('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] })
    await delay(150)
    const stillFirst = await evaluate("getComputedStyle(document.querySelector('[data-testid=\"floating-mascot\"]')).transform")
    await delay(250)
    check('Reduce Motion stops the mascot animation', stillFirst === await evaluate("getComputedStyle(document.querySelector('[data-testid=\"floating-mascot\"]')).transform"))
    await command('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true })
    await navigate('/lesson/aws-learning/practice-topic-0', 'Practice topic 0')
    await waitFor('continuous lesson', "document.body.innerText.includes('Take topic quiz')")
    check('lesson hides the main tabs for focused reading', await evaluate('![...document.querySelectorAll(\'[role="tab"]\')].some(node => node.textContent.trim() === "Learn")'))
    await click('Open study bot')
    if (providerStub) {
      await waitFor('AI availability', "document.body.innerText.includes('Simple English')")
      const beforeAI = (await api(`${learner}/ai-usage`)).data.total_tokens_remaining
      await waitFor('initial bot answer', "document.body.innerText.includes('Integration tutor answer:') && !document.querySelector('[aria-label=\"Stop response\"]')")
      await click('Real example')
      await waitFor('streamed tutor response', "document.body.innerText.includes('Integration tutor answer:') && !document.querySelector('[aria-label=\"Stop response\"]')")
      check('lesson AI streams through the existing authenticated backend route', true)
      check('AI usage is debited by the backend', (await api(`${learner}/ai-usage`)).data.total_tokens_remaining < beforeAI)
    } else {
      await waitFor('AI disabled state', "document.body.innerText.includes('AI help is currently unavailable')")
      check('unconfigured AI preserves lessons with a clear availability message', true)
    }
    const aiImage = await command('Page.captureScreenshot', { format: 'png' })
    fs.writeFileSync(path.join(os.tmpdir(), 'mobile-review-ai-tutor.png'), Buffer.from(aiImage.data, 'base64'))
    await click('Minimize study bot')
    const lessonImage = await command('Page.captureScreenshot', { format: 'png' })
    fs.writeFileSync(path.join(os.tmpdir(), 'mobile-real-backend-lesson.png'), Buffer.from(lessonImage.data, 'base64'))
    await click('Take topic quiz')
    await waitFor('published topic quiz', "document.body.innerText.includes('Correct integration answer')")
    await clickContaining('Correct integration answer', 'radio'); await click('Submit quiz')
    await waitFor('server mastery', "document.body.innerText.includes('Topic mastered')")
    check('lesson-to-quiz UI receives server-confirmed mastery', (await api(`${learner}/progress`)).data.topic_status['aws-learning:practice-topic-0'] === 'mastered')
    await waitFor('level reward from graded quiz', "document.body.innerText.includes('Level 8 unlocked!') && Boolean(document.querySelector('[data-testid=\"scratch-reward-cover\"]'))")
    const earnedReward = (await api('/api/v1/coins/wallet')).data
    check('backend grading advances the level and assigns a real test voucher', earnedReward.level.number === 8 && earnedReward.level_rewards.some(item => item.level === 8 && item.can_reveal && item.voucher_code === null))
    await evaluate("document.querySelector('[data-testid=\"scratch-reward-cover\"]').scrollIntoView({block:'center'})")
    const cover = await evaluate("(() => { const r = document.querySelector('[data-testid=\"scratch-reward-cover\"]').getBoundingClientRect(); return { x:r.x, y:r.y, width:r.width, height:r.height }; })()")
    const covered = await command('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(os.tmpdir(), 'mobile-review-scratch-card.png'), Buffer.from(covered.data, 'base64'))
    const scratchPoints = []
    for (let row = 0; row < 4; row++) for (let column = 0; column < 7; column++) scratchPoints.push({ x:cover.x + (column + .5) / 7 * cover.width, y:cover.y + (row + .5) / 5 * cover.height })
    await command('Input.dispatchMouseEvent', { type:'mousePressed', ...scratchPoints[0], button:'left', clickCount:1 })
    for (const point of scratchPoints) { await command('Input.dispatchMouseEvent', { type:'mouseMoved', ...point, button:'left', buttons:1 }); await delay(10) }
    await command('Input.dispatchMouseEvent', { type:'mouseReleased', ...scratchPoints.at(-1), button:'left', clickCount:1 })
    await waitFor('scratch gesture reveals the server voucher', "document.body.innerText.includes('MOBILE-INTEGRATION-TEST-ONLY')")
    check('native scratch control reveals only the server-owned voucher code', (await api('/api/v1/coins/wallet')).data.level_rewards.some(item => item.revealed_at && item.voucher_code === 'MOBILE-INTEGRATION-TEST-ONLY'))
    if (providerStub) {
      await click('AI explanation')
      await waitFor('graded AI explanation control', "document.body.innerText.includes('Generate explanation')")
      await click('Generate explanation')
      await waitFor('graded AI response', "document.body.innerText.includes('Integration tutor answer:') && !document.body.innerText.includes('Stop response')")
      check('saved topic quiz review integrates the backend AI explanation flow', true)
    }
    for (const topicId of ['practice-topic-1', 'practice-topic-2']) {
      const quizzes = (await api(`/api/v1/quizzes?topic_id=${topicId}&limit=100`)).data
      const detail = (await api(`/api/v1/quizzes/${quizzes[0].id}`)).data
      const result = await api(`/api/v1/quizzes/${detail.id}/attempts?learner_id=${a.data.learner_id}`, { method: 'POST', body: JSON.stringify({ path_id: 'aws-learning', answers: detail.questions.map(question => ({ question_id: question.id, option_id: question.options[0].id })) }) })
      check(`backend grades the required checkpoint quiz ${topicId}`, result.status === 201 && result.data.passed)
    }
    await navigate('/lesson/aws-learning/practice-topic-0', 'PROGRESS SYNCED')
    check('reopening a mastered lesson preserves backend mastery', (await api(`${learner}/progress`)).data.topic_status['aws-learning:practice-topic-0'] === 'mastered')
    const exams = (await api('/api/v1/exams')).data
    const started = await api(`${learner}/practice-tests`, { method: 'POST', body: JSON.stringify({ mode: 'exam', exam_id: exams[0].id, question_count: 2, question_offset: 0 }) })
    check('practice attempt starts through the existing API', started.status === 201 && started.data.questions.length === 2)
    const answers = started.data.questions.map(question => ({ question_id: question.id, selected_option_id: question.options.find(option => option.text === 'Correct option').id }))
    const graded = await api(`/api/v1/practice-tests/${started.data.id}/submit`, { method: 'POST', body: JSON.stringify({ answers }) })
    check('choice IDs are graded correctly by the backend', graded.status === 200 && graded.data.score === 2)
    const review = await api(`${learner}/practice-tests/${started.data.id}`)
    check('saved practice review matches the backend result', review.status === 200 && review.data.result.score === graded.data.score)
    await navigate('/practice-tests', '[Synthetic demo] Test exam')
    await clickContaining('[Synthetic demo] Test exam')
    await waitFor('practice setup', "document.body.innerText.includes('Choose a test')")
    await click('Start practice test')
    await waitFor('focused practice screen', "document.body.innerText.includes('Question 1 of 20')")
    check('Next stays visible before the last question', await evaluate(`(() => { const button = [...document.querySelectorAll('[role="button"]')].find(node => node.textContent.trim() === 'Next'); const rect = button?.getBoundingClientRect(); return rect && rect.top >= 0 && rect.bottom <= innerHeight; })()`))
    await clickContaining('Correct option', 'radio')
    await click('View questions'); await click('Go to question 2')
    await waitFor('question grid jump', "document.body.innerText.includes('Question 2 of 20')")
    await click('View questions'); await click('Go to question 1')
    await waitFor('return to selected question', "document.body.innerText.includes('Question 1 of 20') && [...document.querySelectorAll('[role=\"radio\"]')].some(node => node.textContent.includes('Correct option') && node.getAttribute('aria-checked') === 'true')")
    check('View questions jumps between questions without losing the selected answer', await evaluate("[...document.querySelectorAll('[role=\"radio\"]')].some(node => node.textContent.includes('Correct option') && node.getAttribute('aria-checked') === 'true')"))
    report.selectedAnswerControl = await evaluate("[...document.querySelectorAll('[role=\"radio\"]')].find(node => node.textContent.includes('Correct option'))?.outerHTML")
    const practiceImage = await command('Page.captureScreenshot', { format: 'png' })
    fs.writeFileSync(path.join(os.tmpdir(), 'mobile-real-backend-practice.png'), Buffer.from(practiceImage.data, 'base64'))
    for (let index = 0; index < 20; index++) {
      await waitFor('practice question ' + (index + 1), `document.body.innerText.includes('Question ${index + 1} of 20')`)
      await clickContaining('Correct option', 'radio')
      if (index < 19) await click('Next')
    }
    check('submit appears as the final question action', await evaluate("![...document.querySelectorAll('[role=\"button\"]')].some(node => node.textContent.trim() === 'Next')"))
    await click('Submit practice test')
    await waitFor('submission confirmation', "document.body.innerText.includes('Submit your practice test?')")
    await click('Submit test')
    await waitFor('practice score', "document.body.innerText.includes('20 / 20')")
    check('actual mobile practice UI submits choice answers and receives 20/20', true)
    await click('View questions'); await click('Go to question 2')
    await waitFor('second saved result', "document.body.innerText.includes('2 of 20')")
    check('saved practice results expose question navigation', await evaluate("document.body.innerText.includes('2 of 20')"))
    await click('Back to practice tests')
    await waitFor('practice list after review', "document.body.innerText.includes('[Synthetic demo] Test exam') && !document.body.innerText.includes('20 / 20')")
    check('practice result back action returns to test discovery', true)
    await navigate('/wallet', 'Learning wallet')
    await waitFor('wallet balance', "document.body.innerText.includes('AVAILABLE XP') && !document.body.innerText.includes('Wallet:')")
    const image = await command('Page.captureScreenshot', { format: 'png' })
    fs.writeFileSync(path.join(os.tmpdir(), 'mobile-real-backend-wallet.png'), Buffer.from(image.data, 'base64'))
    check('wallet screen renders using actual API data', true)
    await navigate('/profile', 'Integration Mobile A')
    await click('Sign out'); await waitFor('sign-out confirmation', "document.body.innerText.includes('Sign out of Cloud Learning?')")
    await click('Stay signed in')
    check('cancelling sign-out keeps the account session', (await api('/api/v1/auth/me')).status === 200)
    await click('Sign out'); await click('Sign out', 'button', true)
    await waitFor('signed-out home', "document.body.innerText.includes('Log in')")
    check('confirmed profile sign-out revokes the backend session', (await api('/api/v1/auth/me')).status === 401)
    await login('b'); await waitFor('second login', "!document.querySelector('[aria-label=\"Password\"]')")
    const b = await api('/api/v1/auth/me')
    check('second learner receives their own account', b.status === 200 && b.data.learner_id !== a.data.learner_id)
    check('learner B cannot read learner A private progress', [403, 404].includes((await api(`${learner}/progress`)).status))
    await navigate('/profile', 'Integration Learner B')
    check('old learner name is absent after switching accounts', !(await evaluate('document.body.innerText')).includes('Integration Mobile A'))
    check('second learner has an independent study goal', (await api(`/api/v1/learners/${b.data.learner_id}/study-goal`)).data.weekly_minutes === 300)
    await api('/api/v1/auth/logout', { method: 'POST' })
  } finally { if (socket) socket.close(); chrome.kill() }
}
main().catch(error => { report.error = error.message; console.error(`FAIL ${error.message}`); process.exitCode = 1 }).finally(() => { const file = process.env.MOBILE_INTEGRATION_REPORT || path.join(os.tmpdir(), lessonOnly ? 'mobile-lesson-integration-report.json' : learningRoadOnly ? 'mobile-learning-road-integration-report.json' : streakOnly ? 'mobile-streak-integration-report.json' : motionOnly ? 'mobile-motion-integration-report.json' : invalidOnly ? 'mobile-preview-login-report.json' : challengesOnly ? 'mobile-challenge-integration-report.json' : practiceOnly ? 'mobile-practice-integration-report.json' : leaderboardOnly ? 'mobile-leaderboard-integration-report.json' : communityOnly ? 'mobile-community-integration-report.json' : 'mobile-backend-integration-report.json'); fs.writeFileSync(file, JSON.stringify(report, null, 2)); console.log(`Report: ${file}`) })
