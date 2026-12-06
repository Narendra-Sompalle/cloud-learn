// Read-only browser regression for the public catalog and its animated course cards.
const { spawn } = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const WS = require('ws')
const origin = new URL(process.argv[2] || 'http://localhost:8091')
const executable = process.env.MOBILE_TEST_CHROME || path.join(os.homedir(), '.cache/ms-playwright/chromium-1254/chrome-linux64/chrome')
const report = { origin: origin.origin, checks: [], exceptions: [], consoleErrors: [] }
const delay = ms => new Promise(resolve => setTimeout(resolve, ms))
const suffix = origin.port || 'default'
const refresh = process.argv.includes('--refresh')
async function main() {
  const chrome = spawn(executable, ['--headless', '--no-sandbox', '--disable-gpu', '--remote-debugging-port=0', `--user-data-dir=${fs.mkdtempSync(path.join(os.tmpdir(), 'catalog-card-browser-'))}`, 'about:blank'])
  let socket
  try {
    const endpoint = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Chrome startup timed out')), 20000)
      chrome.stderr.on('data', value => { const match = String(value).match(/DevTools listening on (ws:\/\/[^\s]+)/); if (match) { clearTimeout(timer); resolve(match[1]) } })
      chrome.once('error', reject)
    })
    socket = new WS(endpoint)
    await new Promise((resolve, reject) => { socket.once('open', resolve); socket.once('error', reject) })
    let serial = 0
    let refreshUpdates = 0
    const pending = new Map()
    const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
      const id = ++serial, timer = setTimeout(() => { pending.delete(id); reject(new Error(`Timed out: ${method}`)) }, 30000)
      pending.set(id, { resolve, reject, timer })
      socket.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }))
    })
    socket.on('message', raw => {
      const message = JSON.parse(raw)
      if (message.id) {
        const item = pending.get(message.id)
        if (item) { clearTimeout(item.timer); pending.delete(message.id); message.error ? item.reject(new Error(message.error.message)) : item.resolve(message.result) }
      }
      if (message.method === 'Runtime.exceptionThrown') report.exceptions.push(message.params.exceptionDetails.exception?.description || message.params.exceptionDetails.text)
      if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') report.consoleErrors.push(message.params.args.map(arg => arg.value ?? arg.description ?? '').join(' '))
      if (message.method === 'Network.webSocketFrameReceived' && /"type":"update-done"/.test(message.params.response.payloadData)) refreshUpdates++
    })
    const { targetId } = await send('Target.createTarget', { url: 'about:blank' })
    const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true })
    const command = (method, params) => send(method, params, sessionId)
    const evaluate = async expression => {
      const result = await command('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
      if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text)
      return result.result.value
    }
    const check = (name, passed) => { report.checks.push({ name, passed: Boolean(passed) }); if (!passed) throw new Error(name); process.stdout.write(`PASS ${name}\n`) }
    const waitFor = async expression => {
      for (let i = 0; i < 60; i++) { if (await evaluate(expression).catch(() => false)) return; await delay(300) }
      throw new Error(`Catalog did not render: ${(await evaluate('document.body.innerText')).slice(-900)}`)
    }
    const cards = `[...document.querySelectorAll('[role="button"]')].filter(n => /\\d+ topics?/.test(n.textContent) && /Explore|View path/.test(n.textContent))`
    await command('Page.enable'); await command('Runtime.enable'); await command('Network.enable')
    await command('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true })
    await command('Page.navigate', { url: new URL('/learn', origin).href })
    await waitFor(`${cards}.length > 0 || document.body.innerText.includes('Uncaught Error')`)
    check('public catalog renders course cards without the error overlay', await evaluate(`${cards}.length > 0 && !document.body.innerText.includes('Uncaught Error')`))
    await command('Page.reload', { ignoreCache: true })
    await waitFor(`${cards}.length > 0 || document.body.innerText.includes('Uncaught Error')`)
    check('course cards survive a full reload', await evaluate(`${cards}.length > 0 && !document.body.innerText.includes('Uncaught Error')`))
    if (refresh) {
      const source = path.join(__dirname, '../components/PathCard.tsx')
      const original = fs.readFileSync(source, 'utf8'), probe = original + '\n// Catalog Fast Refresh regression probe.\n'
      const previousUpdates = refreshUpdates
      try {
        fs.writeFileSync(source, probe)
        for (let i = 0; i < 80 && refreshUpdates === previousUpdates; i++) await delay(250)
        check('Metro delivered the course-card Fast Refresh update', refreshUpdates > previousUpdates)
        await delay(400)
        check('course cards survive Fast Refresh without the error overlay', await evaluate(`${cards}.length > 0 && !document.body.innerText.includes('Uncaught Error')`))
      } finally {
        if (fs.readFileSync(source, 'utf8') === probe) fs.writeFileSync(source, original)
      }
      await delay(500)
    }
    await evaluate(`${cards}[0].scrollIntoView({ block: 'center' })`)
    await delay(350)
    const catalogShot = await command('Page.captureScreenshot', { format: 'png' })
    fs.writeFileSync(path.join(os.tmpdir(), `mobile-catalog-card-list-${suffix}.png`), Buffer.from(catalogShot.data, 'base64'))
    const point = await evaluate(`(() => { const r = ${cards}[0].getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`)
    await command('Input.dispatchMouseEvent', { type: 'mousePressed', button: 'left', clickCount: 1, ...point })
    await delay(150)
    check('pressing a course card does not crash its style callback', await evaluate(`location.pathname === '/learn' && ${cards}.length > 0 && !document.body.innerText.includes('Uncaught Error')`))
    await command('Input.dispatchMouseEvent', { type: 'mouseReleased', button: 'left', clickCount: 1, ...point })
    await waitFor(`location.pathname.startsWith('/path/') || location.pathname === '/login'`)
    check('releasing a course card opens the course or sign-in route', true)
    check('no uncaught JavaScript exceptions occurred', report.exceptions.length === 0)
    const shot = await command('Page.captureScreenshot', { format: 'png' })
    fs.writeFileSync(path.join(os.tmpdir(), `mobile-catalog-card-${suffix}.png`), Buffer.from(shot.data, 'base64'))
  } finally { socket?.close(); chrome.kill() }
}
main().catch(error => { report.error = error.message; process.stderr.write(`${error.stack}\n`); process.exitCode = 1 }).finally(() => {
  const file = path.join(os.tmpdir(), `mobile-catalog-card-${suffix}.json`)
  fs.writeFileSync(file, JSON.stringify(report, null, 2)); process.stdout.write(`Report: ${file}\n`)
})
