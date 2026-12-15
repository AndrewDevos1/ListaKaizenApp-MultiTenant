const CACHE_NAME = 'kaizen-shell-v7';
const MAX_AGE_MS = 24 * 60 * 60 * 1000;
const STATIC_ASSETS = ['/icons/icon-192.png', '/icons/icon-512.png', '/icons/maskable-192.png', '/icons/maskable-512.png', '/icons/badge-96.png', '/manifest.webmanifest'];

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
  // Only retire this worker's shell generations; other application caches belong to their owners.
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((key) => /^kaizen-shell-v\d+$/.test(key) && key !== CACHE_NAME).map((key) => caches.delete(key)))));
  self.clients.claim();
});
self.addEventListener('push', (event) => {
  let data = {};
  try {
    const parsed = event.data?.json();
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) data = parsed;
  } catch {
    // A malformed payload still needs a visible notification (userVisibleOnly).
  }
  const expiresAt = typeof data.expiresAt === 'string' ? Date.parse(data.expiresAt) : NaN;
  const stale = data.expiresAt !== undefined && (!Number.isFinite(expiresAt) || expiresAt <= Date.now());
  const title = !stale && typeof data.title === 'string' && data.title.trim()
    ? data.title.slice(0, 120) : 'Gestão Kaizen';
  const body = !stale && typeof data.body === 'string' && data.body.trim()
    ? data.body.slice(0, 500) : 'Abra o aplicativo para consultar suas notificações.';
  // TTL at the sender is the primary expiry control. A delayed push must remain visible,
  // but must not assert that an old interval is ending now or expose its stale payload.
  event.waitUntil(self.registration.showNotification(title, {
    body, icon: '/icons/icon-192.png', badge: '/icons/badge-96.png',
    data: { url: safeNotificationUrl(stale ? '/collaborator/ponto' : data.url) },
    ...(typeof data.tag === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(data.tag) ? { tag: data.tag } : {}),
    renotify: false,
    ...(typeof data.silent === 'boolean' ? { silent: data.silent } : {}),
    ...((data.title === 'Teste de notificação' || (typeof data.tag === 'string' && data.tag.startsWith('intervalo-'))) ? { vibrate: [200, 100, 200] } : {}),
  }));
});

function safeNotificationUrl(value) {
  try {
    const url = new URL(typeof value === 'string' ? value : '/', self.location.origin);
    if (['https:', 'http:'].includes(url.protocol) && url.origin === self.location.origin && !url.username && !url.password) return url.href;
  } catch { /* Use the application root for invalid or external links. */ }
  return `${self.location.origin}/`;
}

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = safeNotificationUrl(event.notification.data?.url);
  event.waitUntil(clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
    for (const client of list) if (client.url === url && 'focus' in client) return client.focus();
    return clients.openWindow?.(url);
  }));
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
