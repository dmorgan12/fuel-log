// Fuel Log service worker: app shell works offline. Food APIs always go to the network.
const VERSION = 'fuel-log-v13';
const SHELL = [
  './', 'index.html', 'styles.css', 'manifest.webmanifest',
  'js/app.js', 'js/core.js', 'js/seed.js', 'js/api.js',
  'js/scanner.js', 'js/sync.js', 'js/features.js', 'js/charts.js', 'vendor/zxing-wasm/zxing-reader.js', 'vendor/zxing-wasm/share.js', 'vendor/zxing-wasm/zxing_reader.wasm',
  'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png', 'icons/apple-touch-icon.png',
];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL)));
  // First install activates right away; updates wait for the user to tap Reload.
  self.skipWaiting();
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
    // Scanner library/wasm: cache first (immutable for a release). Other files: network first so updates arrive together.
    const cacheFirst = url.pathname.includes('/vendor/');
    const hit = await cache.match(e.request, { ignoreSearch: true });
    if (cacheFirst && hit) return hit;
    try {
      const r = await fetch(e.request);
      if (r.ok) cache.put(e.request, r.clone());
      return r;
    } catch (err) {
      if (hit) return hit;
      throw err;
    }
  })());
});
