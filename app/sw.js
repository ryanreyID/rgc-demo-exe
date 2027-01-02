/* RGC POS beta 2.1.11 service worker — offline app shell. RG Studio @ryanreynaldy */
const CACHE = 'rgc-pos-beta-2.1.11';
const ASSETS = ['./', 'index.html', 'manifest.json', 'icon.svg', 'icon.png', 'icon-192.png', 'icon-512.png', 'js/core.js', 'js/app.js', 'js/firebase-config.js'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  e.respondWith(fetch(e.request).then(r => {
    const copy = r.clone();
    caches.open(CACHE).then(c => c.put(e.request, copy));
    return r;
  }).catch(() => caches.match(e.request, { ignoreSearch: true }).then(m => m || caches.match('index.html'))));
});
