const CACHE_NAME = 'kaizen-shell-v5';
const MAX_AGE_MS = 24 * 60 * 60 * 1000;
const STATIC_ASSETS = ['/icons/icon-192.png', '/icons/icon-512.png'];
const sensitiveQuery = /(?:token|secret|password|authorization|cookie)/i;
const cacheKey = (request) => new Request(`${request.url}${request.url.includes('?') ? '&' : '?'}__kaizen_cached_at=${Date.now()}`);

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(STATIC_ASSETS)).catch(() => undefined));
  self.skipWaiting();
});
self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key)))));
  self.clients.claim();
});
self.addEventListener('push', (event) => {
  const data = event.data?.json() ?? {};
  event.waitUntil(self.registration.showNotification(data.title || 'Kaizen Lists', { body: data.body || 'Nova notificação', icon: '/icons/icon-192.png', badge: '/icons/icon-192.png', data: { url: data.url || '/' }, vibrate: [200, 100, 200] }));
});
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = event.notification.data?.url || '/';
  event.waitUntil(clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => { for (const client of list) if (client.url.includes(url) && 'focus' in client) return client.focus(); return clients.openWindow?.(url); }));
});
self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);
  const appShell = request.method === 'GET' && url.origin === self.location.origin && request.mode === 'navigate';
  const staticAsset = request.method === 'GET' && url.origin === self.location.origin && (url.pathname.startsWith('/icons/') || url.pathname.startsWith('/_next/static/'));
  if (url.pathname.startsWith('/v1/') || (!appShell && !staticAsset) || sensitiveQuery.test(url.search)) return;
  event.respondWith(fetch(request).then(async (response) => {
    if (response.ok && !response.headers.has('set-cookie')) (await caches.open(CACHE_NAME)).put(cacheKey(request), response.clone());
    return response;
  }).catch(async () => {
    const matches = await (await caches.open(CACHE_NAME)).matchAll(request, { ignoreSearch: true });
    return matches.find((match) => {
      const savedAt = Number(new URL(match.url).searchParams.get('__kaizen_cached_at'));
      return savedAt && Date.now() - savedAt <= MAX_AGE_MS;
    }) || Response.error();
  }));
});
