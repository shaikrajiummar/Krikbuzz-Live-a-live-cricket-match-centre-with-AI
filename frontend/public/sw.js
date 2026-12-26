/* global self, caches, URL, fetch, Response, Headers */
const CACHE = 'krikbuzz-shell-v1'
const SHELL = ['/', '/index.html', '/manifest.webmanifest', '/krikbuzz-icon.svg']
self.addEventListener('install', event => event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(SHELL)).then(() => self.skipWaiting())))
self.addEventListener('activate', event => event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key !== CACHE).map(key => caches.delete(key)))).then(() => self.clients.claim())))
self.addEventListener('fetch', event => {
  const request = event.request
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  if (/^\/api\/matches\/[a-zA-Z0-9_-]+\/scorecard$/.test(url.pathname)) {
    event.respondWith(fetch(request).then(response => {
      if (!response.ok) return response
      const copy = response.clone()
      return caches.open(CACHE).then(cache => cache.put(request, copy)).then(() => response)
    }).catch(async () => {
      const cached = await caches.match(request)
      if (!cached) return new Response(JSON.stringify({ error: 'Scorecard is unavailable offline' }), { status: 503, headers: { 'Content-Type': 'application/json' } })
      const headers = new Headers(cached.headers); headers.set('X-Krikbuzz-Stale', 'true')
      return new Response(await cached.arrayBuffer(), { status: cached.status, headers })
    }))
    return
  }
  if (url.origin !== self.location.origin) return
  if (request.mode === 'navigate') event.respondWith(fetch(request).catch(async () => await caches.match('/index.html') ?? Response.error()))
  else if (['script', 'style', 'image', 'font'].includes(request.destination)) event.respondWith(caches.match(request).then(cached => cached ?? fetch(request).then(response => { if (response.ok) void caches.open(CACHE).then(cache => cache.put(request, response.clone())); return response })))
})
