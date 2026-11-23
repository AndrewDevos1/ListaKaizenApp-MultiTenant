import assert from 'node:assert/strict';
import { access, readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { test } from 'node:test';

const root = new URL('../../', import.meta.url);
const read = (path) => readFile(new URL(path, root), 'utf8');
const origin = 'https://kaizen.test';

const loadWorker = async ({ now = 1_000, fetch = async () => Response.error() } = {}) => {
  const listeners = new Map();
  const entries = new Map();
  const cache = {
    async put(request, response) { entries.set(typeof request === 'string' ? new URL(request, origin).href : request.url, response); },
    async match(request) { return entries.get(typeof request === 'string' ? new URL(request, origin).href : request.url); },
  };
  vm.runInNewContext(await read('public/sw.js'), {
    URL, Headers, Request, Response, fetch,
    Date: { now: () => now },
    caches: { open: async () => cache, keys: async () => [], delete: async () => true },
    self: { location: { origin }, addEventListener: (type, listener) => listeners.set(type, listener), skipWaiting() {}, clients: { claim() {} } },
  });
  return { entries, request: (path, options = {}) => ({ method: 'GET', mode: 'cors', headers: new Headers(), url: new URL(path, origin).href, ...options }), async dispatch(request) {
    let response;
    listeners.get('fetch')({ request, respondWith: (value) => { response = value; } });
    return response && await response;
  } };
};

test('service worker caches permitted same-origin static GET with timestamp', async () => {
  const worker = await loadWorker({ now: 42, fetch: async () => new Response('asset', { status: 200, headers: { 'content-type': 'text/javascript' } }) });
  const request = worker.request('/_next/static/app.js');

  const response = await worker.dispatch(request);

  assert.equal(await response.text(), 'asset');
  const cached = worker.entries.get(request.url);
  assert.equal(await cached.text(), 'asset');
  assert.equal(cached.headers.get('x-kaizen-cached-at'), '42');
  assert.equal(cached.headers.get('content-type'), 'text/javascript');
});

test('service worker does not intercept non-public static candidates', async () => {
  const worker = await loadWorker();
  const cases = [
    worker.request('/_next/static/app.js', { headers: new Headers({ authorization: 'Bearer secret' }) }),
    worker.request('/v1/listas'),
    worker.request('/_next/static/app.js', { mode: 'navigate' }),
    worker.request('/_next/data/build/page.rsc'),
    { ...worker.request('/_next/static/app.js'), url: 'https://other.test/_next/static/app.js' },
  ];

  for (const request of cases) assert.equal(await worker.dispatch(request), undefined, request.url);
  assert.equal(worker.entries.size, 0);
});

test('service worker returns only a fresh cached asset after network failure', async () => {
  const fresh = await loadWorker({ now: 1_000 + 24 * 60 * 60 * 1000, fetch: async () => { throw new Error('offline'); } });
  const freshRequest = fresh.request('/icons/icon-192.png');
  fresh.entries.set(freshRequest.url, new Response('fresh', { headers: { 'x-kaizen-cached-at': '1000' } }));
  assert.equal(await (await fresh.dispatch(freshRequest)).text(), 'fresh');

  const expired = await loadWorker({ now: 1_000 + 24 * 60 * 60 * 1000 + 1, fetch: async () => { throw new Error('offline'); } });
  const expiredRequest = expired.request('/manifest.webmanifest');
  expired.entries.set(expiredRequest.url, new Response('expired', { headers: { 'x-kaizen-cached-at': '1000' } }));
  assert.equal((await expired.dispatch(expiredRequest)).type, 'error');
});

test('PWA does not provide mutation storage or replay', async () => {
  await assert.rejects(access(new URL('src/lib/offline-pwa.mjs', root)));
  await assert.rejects(access(new URL('src/lib/offline-pwa.d.ts', root)));
  const api = await read('src/lib/api.ts');
  assert.doesNotMatch(api, /retryOfflineMutations|flushMutations|createOfflineStore|__kaizenOfflineStore|addEventListener\('online'/);
  assert.doesNotMatch(api, /offlineQueue|queue\(/);
});
