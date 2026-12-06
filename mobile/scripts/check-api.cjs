// Read-only checks against the running browser preview; no credentials needed.
const fs = require('node:fs')
const path = require('node:path')
const preview = new URL(process.argv[2] || 'http://localhost:8081')
if (!['http:', 'https:'].includes(preview.protocol)) throw new Error('Use an HTTP(S) preview address.')
async function main() {
  let failed = false
  for (const [route, statuses] of [['/health/live', [200]], ['/api/v1/public/catalog', [200]], ['/api/v1/auth/me', [200, 401]]]) {
    try {
      const response = await fetch(new URL(route, preview), { redirect: 'manual', signal: AbortSignal.timeout(12000) })
      const type = response.headers.get('content-type') || ''
      if (!/\bjson\b/.test(type)) throw new Error(`HTTP ${response.status} returned ${type || 'no content type'} instead of JSON. Restart the Expo process serving this port from the mobile folder.`)
      await response.json()
      if (!statuses.includes(response.status)) throw new Error(`Unexpected HTTP ${response.status}`)
      console.log(`PASS ${route}: HTTP ${response.status}, JSON${route.endsWith('/me') && response.status === 401 ? ' (signed out, expected)' : ''}`)
    } catch (error) { failed = true; console.error(`FAIL ${route}: ${error.message}`) }
  }
  if (failed) process.exitCode = 1
}
main().catch(error => { console.error(error.message); process.exitCode = 1 })
