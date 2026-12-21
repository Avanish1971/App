const CACHE_NAME = 'geoattend-offline-perm-v1';
self.addEventListener('install', (e) => { self.skipWaiting(); });
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  const u = new URL(e.request.url);
  if (u.pathname.startsWith('/api/') || u.pathname.endsWith('version.json')) return;
  e.respondWith(
    fetch(e.request).then((r) => {
      if (r && r.status === 200) { const c = r.clone(); caches.open(CACHE_NAME).then((ca) => ca.put(e.request, c)); }
      return r;
    }).catch(() => caches.match(e.request).then((c) => c || caches.match('/index.html')))
  );
});