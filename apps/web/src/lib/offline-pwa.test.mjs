import assert from 'node:assert/strict';
import { access, readFile } from 'node:fs/promises';
import { test } from 'node:test';

const root = new URL('../../', import.meta.url);
const read = (path) => readFile(new URL(path, root), 'utf8');

test('service worker cacheia somente shell estático público com TTL de 24h', async () => {
  const source = await read('public/sw.js');
  assert.match(source, /MAX_AGE_MS = 24 \* 60 \* 60 \* 1000/);
  assert.match(source, /url\.pathname\.startsWith\('\/_next\/static\/'\)/);
  assert.match(source, /url\.pathname\.startsWith\('\/icons\/'\)/);
  assert.match(source, /url\.pathname === '\/manifest\.webmanifest'/);
});

test('service worker nunca intercepta ou grava navegação, API ou requests autenticados', async () => {
  const source = await read('public/sw.js');
  assert.doesNotMatch(source, /request\.mode === 'navigate'/);
  assert.doesNotMatch(source, /set-cookie|sensitiveQuery|cacheKey/);
  assert.match(source, /if \(!staticAsset\) return;/);
});

test('PWA não possui armazenamento, fila ou replay de mutations', async () => {
  await assert.rejects(access(new URL('src/lib/offline-pwa.mjs', root)));
  await assert.rejects(access(new URL('src/lib/offline-pwa.d.ts', root)));
  const api = await read('src/lib/api.ts');
  assert.doesNotMatch(api, /retryOfflineMutations|flushMutations|createOfflineStore|__kaizenOfflineStore|addEventListener\('online'/);
  assert.doesNotMatch(api, /offlineQueue|queue\(/);
});

test('shell não persiste token, segredo ou credencial', async () => {
  const source = await read('public/sw.js');
  assert.match(source, /!request\.headers\.has\('authorization'\)/);
  assert.doesNotMatch(source, /localStorage|sessionStorage|JSON\.stringify|request\.headers\.(?:get|entries)|authorization.*cache\.put/i);
});
