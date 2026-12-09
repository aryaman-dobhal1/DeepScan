// DeepScan service worker: works offline once visited, and receives photos shared from other apps.
// The detector model itself is cached by Transformers.js in its own cache.
const VERSION = 'deepscan-v1'
const SHELL = ['/', '/manifest.webmanifest', '/favicon.svg', '/icons/icon-192.png']

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()))
})

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('deepscan-v') && k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('fetch', (e) => {
  const req = e.request
  const url = new URL(req.url)

  // Share target: park the file, then open the app, which picks it up
  if (req.method === 'POST' && url.pathname === '/share-target') {
    e.respondWith((async () => {
      const form = await req.formData()
      const file = form.get('media')
      if (file) {
        const cache = await caches.open('deepscan-share')
        await cache.put('/shared-file', new Response(file, { headers: { 'content-type': file.type, 'x-name': encodeURIComponent(file.name) } }))
      }
      return Response.redirect('/?shared=1', 303)
    })())
    return
  }

  if (req.method !== 'GET' || url.origin !== location.origin) return

  // Pages: network first, so updates arrive; the cached app when offline
  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req)
        .then((res) => { const copy = res.clone(); caches.open(VERSION).then((c) => c.put('/', copy)); return res })
        .catch(() => caches.match('/')),
    )
    return
  }

  // Fingerprinted assets, samples and the face model never change: cache first
  if (/^\/(assets|samples|models|mediapipe|icons)\//.test(url.pathname)) {
    e.respondWith(
      caches.match(req).then((hit) => hit || fetch(req).then((res) => {
        if (res.ok) { const copy = res.clone(); caches.open(VERSION).then((c) => c.put(req, copy)) }
        return res
      })),
    )
  }
})
