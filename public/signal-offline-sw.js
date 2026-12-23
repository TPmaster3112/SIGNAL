// Only the public, static text board is cached. Never cache camera, model, API or user data.
const scope = self.registration.scope;
const cachePrefix = 'signal-offline:' + scope + ':';
const cacheName = cachePrefix + 'v2';
const offlineUrl = new URL('offline.html', scope).href;
const indexUrl = new URL('index.html', scope).href;

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName);
    await cache.add(new Request(offlineUrl, { cache: 'reload', credentials: 'omit' }));
    await self.skipWaiting();
  })());
});
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) {
      if (name.startsWith(cachePrefix) && name !== cacheName) await caches.delete(name);
    }
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET' || request.mode !== 'navigate') return;
  // HashRouter routes can arrive with a fragment on navigation requests.
  const url = new URL(request.url);
  url.hash = '';
  if (![scope, indexUrl, offlineUrl].includes(url.href)) return;
  event.respondWith((async () => {
    try { return await fetch(request); }
    catch (error) {
      const cache = await caches.open(cacheName);
      const response = await cache.match(offlineUrl);
      if (response) return response;
      throw error;
    }
  })());
});
