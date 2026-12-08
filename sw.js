// Fuel Log service worker: app shell works offline. Food APIs always go to the network.
const VERSION = 'fuel-log-v1';
const SHELL = [
  './', 'index.html', 'styles.css', 'manifest.webmanifest',
  'js/app.js', 'js/core.js', 'js/seed.js', 'js/api.js',
  'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png', 'icons/apple-touch-icon.png',
];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL)));
  // First install activates right away; updates wait for the user to tap Reload.
  if (!self.registration.active) self.skipWaiting();
});
self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== VERSION) await caches.delete(k);
    await self.clients.claim();
  })());
});
self.addEventListener('message', e => { if (e.data === 'skipWaiting') self.skipWaiting(); });
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return; // APIs: network only
  e.respondWith((async () => {
    const cache = await caches.open(VERSION);
    if (e.request.mode === 'navigate') {
      // Network first for the page so updates show up; fall back to cache offline.
      try { const r = await fetch(e.request); if (r.ok) cache.put('index.html', r.clone()); return r; }
      catch { return (await cache.match('index.html')) || (await cache.match('./')); }
    }
    const hit = await cache.match(e.request, { ignoreSearch: true });
    if (hit) return hit;
    const r = await fetch(e.request);
    if (r.ok) cache.put(e.request, r.clone());
    return r;
  })());
});
