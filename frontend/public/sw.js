const CACHE = 'cloudpath-app-shell-v2'
self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE)
    const response = await fetch('./index.html', { cache: 'reload' })
    await cache.put('./index.html', response.clone())
    const html = await response.text()
    const assets = [...html.matchAll(/(?:src|href)="([^"]+\.(?:js|css|webmanifest))"/g)].map(match => match[1])
    await Promise.all(assets.map(async url => { try { const asset = await fetch(url); if (asset.ok) await cache.put(url, asset) } catch { /* Install can still cache the available shell files. */ } }))
    await self.skipWaiting()
  })())
})
self.addEventListener('activate', event => {
  event.waitUntil((async () => { for (const name of await caches.keys()) if (name.startsWith('cloudpath-app-shell-') && name !== CACHE) await caches.delete(name); await self.clients.claim() })())
})
self.addEventListener('fetch', event => {
  const request = event.request
  const url = new URL(request.url)
  if (request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return
  if (request.mode === 'navigate') {
    event.respondWith(fetch(request).then(response => { const copy = response.clone(); void caches.open(CACHE).then(cache => cache.put('./index.html', copy)); return response }).catch(async () => (await caches.match('./index.html')) || Response.error()))
    return
  }
  if (url.pathname.includes('/assets/')) {
    event.respondWith(fetch(request).then(response => { if (response.ok) void caches.open(CACHE).then(cache => cache.put(request, response.clone())); return response }).catch(async () => (await caches.match(request)) || Response.error()))
  }
})
