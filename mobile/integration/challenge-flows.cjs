const fs = require('node:fs'), path = require('node:path'), os = require('node:os')
// Two independent cookie sessions; all data and grading come from the real routes.
module.exports = async ({ preview, command, evaluate, waitFor, navigate, click, fill, api, check, delay }) => {
  const login = await fetch(new URL('/api/v1/auth/login', preview), { method:'POST', headers: { 'Content-Type':'application/json', Origin:preview.origin }, body:JSON.stringify({ email:'mobile-integration-b@example.invalid', password:'Integration-only-passphrase-2026' }) })
  const cookies = login.headers.getSetCookie?.() ?? [login.headers.get('set-cookie') || '']
  const cookie = cookies.map(value => value.split(';')[0]).find(value => value.startsWith('cloudpath_session='))
  check('opponent signs in with an independent backend session', login.ok && Boolean(cookie))
  const opponent = async (route, options = {}) => {
    const response = await fetch(new URL(route, preview), { ...options, headers:{ 'Content-Type':'application/json', Origin:preview.origin, Cookie:cookie } })
    return { status:response.status, data:await response.json() }
  }
  const initialHistory = (await api('/api/v1/quiz-challenges')).data.length
  const shot = async name => {
    await delay(400)
    const r = await evaluate(`(() => {const r=document.querySelector('[data-testid="mobile-app-frame"]').getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:Math.min(r.height,innerHeight),scale:1};})()`)
    const image = await command('Page.captureScreenshot', { format:'png', clip:r }); fs.writeFileSync(path.join(os.tmpdir(), `mobile-challenge-${name}.png`), Buffer.from(image.data, 'base64'))
    check(`${name} fits the phone viewport`, await evaluate('document.documentElement.scrollWidth <= innerWidth'))
  }
  try {
    await opponent('/api/v1/active-duels/presence?course_id=aws-learning', { method:'POST' })
    await navigate('/practice', 'Build confidence')
    await shot('practice-hub')
    check('Practice artwork renders without a warning overlay', await evaluate("!document.body.innerText.includes('non-boolean') && !document.body.innerText.includes('Uncaught Error')"))
    for (const width of [320, 1440]) {
      await command('Emulation.setDeviceMetricsOverride', { width, height:844, deviceScaleFactor:1, mobile:true })
      await shot(`practice-hub-${width}`)
      check(`both activity cards remain inside the app at ${width}px`, await evaluate("(() => {const frame=document.querySelector('[data-testid=\"mobile-app-frame\"]').getBoundingClientRect();return ['Practice Tests','Challenges'].every(name=>{const r=document.querySelector('[aria-label=\"'+name+'\"]').getBoundingClientRect();return r.left>=frame.left&&r.right<=frame.right;});})()"))
    }
    await command('Emulation.setDeviceMetricsOverride', { width:390, height:844, deviceScaleFactor:1, mobile:true })
    check('Practice hub exposes two activity cards without duplicate section tabs', await evaluate("Boolean(document.querySelector('[role=\"button\"][aria-label=\"Practice Tests\"]')) && Boolean(document.querySelector('[role=\"button\"][aria-label=\"Challenges\"]')) && !document.querySelector('[role=\"tab\"][aria-label=\"Challenges\"]')"))
    await click('Practice Tests'); await waitFor('test catalog', "location.pathname === '/practice-tests' && document.body.innerText.includes('[Synthetic demo] Test exam')")
    check('Practice Tests still loads its backend exam catalog', true)
    await shot('practice-tests')
    await click('Back to Practice'); await waitFor('hub back from tests', "location.pathname === '/practice'")
    await click('Challenges'); await waitFor('challenge section', "location.pathname === '/challenges' && document.body.innerText.includes('Offline')")
    check('challenge modes are inside the Challenges section', await evaluate("Boolean(document.querySelector('[role=\"tab\"][aria-label=\"Online\"]')) && Boolean(document.querySelector('[role=\"tab\"][aria-label=\"Offline\"][aria-selected=\"true\"]'))"))
    await click('Online', 'tab'); await waitFor('online mode selected', "Boolean(document.querySelector('[aria-label=\"Online\"][aria-selected=\"true\"]')) && document.body.innerText.includes('Live match')")
    await shot('online-opponents')
    await click('Offline', 'tab'); await waitFor('offline mode selected', "Boolean(document.querySelector('[aria-label=\"Offline\"][aria-selected=\"true\"]')) && document.body.innerText.includes('Take turns')")
    await click('Back to Practice'); await waitFor('hub back from challenges', "location.pathname === '/practice'")
    check('both activities return to the Practice hub', true)
    await click('Challenges'); await waitFor('reopen challenges', "location.pathname === '/challenges' && document.body.innerText.includes('Offline')")
    await waitFor('opponent list', "document.body.innerText.includes('Integration Learner B')")
    await shot('opponents')
    check('opponent selection removes the brand header and bottom tabs', await evaluate("document.body.innerText.includes('Select Opponent') && ![...document.querySelectorAll('[role=\"tab\"][aria-label=\"Practice\"], [aria-label=\"Cloud Learning home\"]')].some(node => node.getClientRects().length && getComputedStyle(node).visibility !== 'hidden')"))
    check('search starts collapsed to leave room for player rows', await evaluate("!document.querySelector('[aria-label=\"Search learners\"]')"))
    const fixture = (await api('/api/v1/__mobile_integration__')).data
    if (fixture.roster_fixture || fixture.leaderboard_fixture) {
      for (const [width,height] of [[320,667], [390,844]]) {
        await command('Emulation.setDeviceMetricsOverride', { width,height,deviceScaleFactor:1,mobile:true })
        await delay(200)
        check(`at least ${width === 320 ? 6 : 8} full opponent rows fit at ${width}x${height}`, await evaluate(`(() => {const list=document.querySelector('[data-testid="opponent-list"]').getBoundingClientRect();const rows=[...document.querySelectorAll('[data-testid="opponent-row"]')].map(node=>node.getBoundingClientRect());return rows.filter(r=>r.top>=list.top&&r.bottom<=list.bottom).length>=${width===320?6:8};})()`))
        await shot(`compact-opponents-${width}`)
      }
    }
    await click('Search opponents'); await fill('Search learners', 'Integration Learner B')
    await waitFor('opponent name search', "document.querySelectorAll('[data-testid=\"opponent-row\"]').length === 1 && document.body.innerText.includes('Integration Learner B')")
    check('expanded search filters the actual backend players', true)
    await click('Close search'); await waitFor('search closed', "!document.querySelector('[aria-label=\"Search learners\"]')")
    await click('Search opponents'); await fill('Search learners', 'Integration Learner B')
    await waitFor('random opponent narrowed to eligible learner', "document.querySelectorAll('[data-testid=\"opponent-row\"]').length === 1")
    await waitFor('random opponent is enabled after search refresh', "document.querySelector('[aria-label=\"Random opponent\"]')?.getAttribute('aria-disabled') !== 'true'")
    await click('Random opponent'); await waitFor('shared course popup', "document.body.innerText.includes('Choose a shared course')")
    await shot('shared-course-popup')
    check('the course popup offers both learners’ studying/completed courses', await evaluate("Boolean(document.querySelector('[role=\"radio\"][aria-label=\"AWS learning path\"]')) && Boolean(document.querySelector('[role=\"radio\"][aria-label=\"Data Fundamentals\"]')) && document.body.innerText.includes('Completed') && document.body.innerText.includes('Studying')"))
    await click('Data Fundamentals', 'radio'); await click('Continue'); await waitFor('versus preview', "document.body.innerText.includes('Ready to challenge?')")
    await shot('quiz-matchup')
    check('selecting an opponent opens a preview before a challenge is created', (await api('/api/v1/quiz-challenges')).data.length === initialHistory)
    await click('Start challenge'); await waitFor('first quiz question', "document.body.innerText.includes('Question 1 of 5')")
    const quizId = await evaluate("location.pathname.split('/').pop()")
    const draft = (await api(`/api/v1/quiz-challenges/${quizId}`)).data
    check('non-live start creates a private draft without sending the invitation', draft.status === 'draft' && !(await opponent('/api/v1/quiz-challenges')).data.some(item => item.id === quizId))
    check('the chosen secondary course controls the actual question bank', draft.course_name === 'Data Fundamentals' && draft.questions.every(question=>question.prompt.startsWith('Data course question')))
    await shot('quiz-question')
    await evaluate("[...document.querySelectorAll('[role=\"radio\"]')].find(node=>node.textContent.includes('Correct option')).click()")
    await delay(1800)
    check('the non-live question countdown decreases within ten seconds', await evaluate("(() => {const text=document.querySelector('[role=\"timer\"]').textContent;const seconds=parseInt(text,10);return seconds>0 && seconds<10;})()"))
    await waitFor('automatic next question on timeout', "document.body.innerText.includes('Question 2 of 5')")
    check('a timed-out question advances automatically with earlier answers locked', await evaluate("!document.querySelector('[aria-label=\"Previous\"]') && !document.querySelector('[role=\"radio\"][aria-checked=\"true\"]')"))
    await waitFor('unanswered timeout advances again', "document.body.innerText.includes('Question 3 of 5')")
    for (let i = 2; i < 5; i++) {
      await waitFor(`quiz question ${i+1}`, `document.body.innerText.includes('Question ${i+1} of 5')`)
      await evaluate(`(() => { const node=[...document.querySelectorAll('[role="radio"]')].find(node=>node.textContent.includes('Correct option'));if(!node)throw new Error('Missing answer');node.click();})()`)
      if (i < 4) await click('Next question')
    }
    await click('Submit & send invitation')
    await waitFor('invitation sent', "document.body.innerText.includes('Your turn is complete')")
    const sent = (await api(`/api/v1/quiz-challenges/${quizId}`)).data
    check('non-live invitation is sent only after answers are saved', sent.status === 'pending' && sent.my_submitted)
    await shot('quiz-waiting')
    const accepted = await opponent(`/api/v1/quiz-challenges/${quizId}/decision`, { method:'POST', body:JSON.stringify({ decision:'accept' }) })
    check('the opponent accepts the same challenge through their own account', accepted.status === 200 && accepted.data.questions.length === 5)
    const responses = accepted.data.questions.map((question,index) => ({ question_id:question.id, response:question.options.find(option=>option.text === (index >= 2 ? 'Correct option' : 'Wrong option')).id }))
    const finished = await opponent(`/api/v1/quiz-challenges/${quizId}/submit`, { method:'POST', body:JSON.stringify({ answers:responses }) })
    check('backend grades both non-live players and settles the match', finished.status === 200 && finished.data.status === 'completed')
    check('the unanswered timed-out question is graded incorrect by the backend', (await api(`/api/v1/quiz-challenges/${quizId}`)).data.results.my_score === 4)
    await click('Refresh status'); await waitFor('quiz result', "document.body.innerText.includes('Nice win!')")
    await shot('quiz-result'); await click('Review questions'); await waitFor('review content', "document.body.innerText.includes('Correct answer')")
    check('non-live result review includes the backend answer explanation', await evaluate("document.body.innerText.includes('Synthetic test explanation.') && document.body.innerText.includes('AI explanation')"))
    await shot('quiz-review')

    await opponent('/api/v1/active-duels/presence?course_id=aws-learning', { method:'POST' })
    await navigate('/challenges?mode=live', 'Select Opponent')
    await waitFor('live opponents', "document.body.innerText.includes('Integration Learner B')")
    await click('Challenge Integration Learner B'); await waitFor('live shared-course popup', "document.body.innerText.includes('Choose a shared course')"); await click('AWS learning path', 'radio'); await click('Continue'); await waitFor('live preview', "document.body.innerText.includes('Invite & play')")
    await shot('live-matchup'); await click('Invite & play')
    await waitFor('live route', "location.pathname.startsWith('/challenge/')")
    await waitFor('waiting for live acceptance', "document.body.innerText.includes('Your live invitation is on its way')")
    const liveId = await evaluate("location.pathname.split('/').pop()")
    const pending = await api(`/api/v1/active-duels/${liveId}`)
    check('live start sends a pending invitation', pending.status === 200 && pending.data.status === 'pending')
    check('live questions stay hidden before acceptance', await evaluate("!document.body.innerText.includes('Check answer') && !document.querySelector('[role=\"radio\"]')"))
    await shot('live-waiting')
    const decision = await opponent(`/api/v1/active-duels/${liveId}/decision`, { method:'POST', body:JSON.stringify({ decision:'accept' }) })
    check('live invitation is accepted without changing quiz challenge history', decision.status === 200 && (await api('/api/v1/quiz-challenges')).data.length === initialHistory + 1)
    for (let i = 0; i < 5; i++) {
      await opponent(`/api/v1/active-duels/${liveId}`)
      await waitFor(`live question ${i+1}`, `document.body.innerText.includes('Question ${i+1} of 5') && document.body.innerText.includes('Check answer')`)
      const state = (await api(`/api/v1/active-duels/${liveId}`)).data
      check(`live question ${i+1} uses a server deadline`, Boolean(state.question_deadline_at) && state.questions?.length === 1)
      if (!i) await shot('live-question')
      await evaluate(`(() => {const node=[...document.querySelectorAll('[role="radio"]')].find(node=>node.textContent.includes('Correct option'));if(!node)throw new Error('Missing live answer');node.click();})()`)
      await click('Check answer'); await waitFor('live answer saved', "document.body.innerText.includes('Answer sent')")
      const question = state.questions[0]
      const answer = await opponent(`/api/v1/active-duels/${liveId}/answer`, { method:'POST', body:JSON.stringify({ question_id:question.id, response:question.options.find(option=>option.text === 'Correct option').id }) })
      check(`both players submit live question ${i+1}`, answer.status === 200)
    }
    await waitFor('live final result', "document.body.innerText.includes('Evenly matched!')")
    await shot('live-result')
    const result = (await api(`/api/v1/active-duels/${liveId}`)).data
    check('live scores and XP settlement come from the final backend result', result.results?.my_score === 5 && result.results?.opponent_score === 5 && result.xp_stake?.status === 'settled')
    await click('Review questions'); await waitFor('live review', "document.body.innerText.includes('Review your answers')")
    check('live review preserves backend answer-key and AI restrictions', await evaluate("!document.body.innerText.includes('Correct answer') && !document.body.innerText.includes('AI explanation')"))
    await shot('live-review')
  } finally { await opponent('/api/v1/auth/logout', { method:'POST' }) }
}
