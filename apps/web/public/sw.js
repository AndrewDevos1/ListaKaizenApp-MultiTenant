const CACHE_NAME = 'kaizen-shell-v6';
const MAX_AGE_MS = 24 * 60 * 60 * 1000;
const STATIC_ASSETS = ['/icons/icon-192.png', '/icons/icon-512.png', '/manifest.webmanifest'];

const isStaticAsset = (url) => !url.search && (url.pathname.startsWith('/_next/static/') || url.pathname.startsWith('/icons/') || url.pathname === '/manifest.webmanifest');
const cacheResponse = async (cache, request, response) => {
  const headers = new Headers(response.headers);
  headers.set('x-kaizen-cached-at', String(Date.now()));
  await cache.put(request, new Response(await response.blob(), { status: response.status, statusText: response.statusText, headers }));
};

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then(async (cache) => {
    await Promise.all(STATIC_ASSETS.map(async (path) => {
      const response = await fetch(path);
      if (response.ok) await cacheResponse(cache, path, response);
    }));
  }).catch(() => undefined));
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
  const staticAsset = request.method === 'GET' && request.mode !== 'navigate' && url.origin === self.location.origin && !request.headers.has('authorization') && isStaticAsset(url);
  if (!staticAsset) return;
  event.respondWith(fetch(request).then(async (response) => {
    if (response.ok) await cacheResponse(await caches.open(CACHE_NAME), request, response.clone());
    return response;
  }).catch(async () => {
    const cached = await (await caches.open(CACHE_NAME)).match(request);
    const savedAt = Number(cached?.headers.get('x-kaizen-cached-at'));
    return savedAt && Date.now() - savedAt <= MAX_AGE_MS ? cached : Response.error();
  }));
});
