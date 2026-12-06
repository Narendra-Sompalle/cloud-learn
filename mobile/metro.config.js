const { getDefaultConfig } = require('expo/metro-config')
const http = require('node:http')
const https = require('node:https')

const config = getDefaultConfig(__dirname)
const previous = config.server.enhanceMiddleware
// Only the Expo development server uses this fixed upstream. Native requests
// continue to use EXPO_PUBLIC_API_BASE_URL directly.
config.server.enhanceMiddleware = (middleware, server) => {
  const next = previous ? previous(middleware, server) : middleware
  return (req, res, done) => {
    if (!/^\/(api\/|health\/|media\/)/.test(req.url || '')) return next(req, res, done)
    let target
    try { target = new URL(process.env.EXPO_PUBLIC_API_BASE_URL) }
    catch { res.writeHead(503, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ error: { message: 'Configure EXPO_PUBLIC_API_BASE_URL and restart Expo.' } })); return }
    if (!['http:', 'https:'].includes(target.protocol)) { res.writeHead(503); res.end(); return }
    const transport = target.protocol === 'https:' ? https : http
    const upstream = transport.request(new URL(req.url, target), {
      method: req.method,
      headers: { ...req.headers, host: target.host },
    }, response => {
      res.writeHead(response.statusCode || 502, response.headers)
      response.pipe(res)
    })
    upstream.setTimeout(30000, () => upstream.destroy(new Error('API timeout')))
    upstream.on('error', () => {
      if (res.headersSent) { res.destroy(); return }
      res.writeHead(502, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ error: { message: 'The mobile preview could not reach the configured backend.' } }))
    })
    req.on('aborted', () => upstream.destroy())
    req.pipe(upstream)
  }
}
module.exports = config
