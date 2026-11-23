import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import {
  MemoryOfflineStorage,
  createOfflineStore,
  enqueueMutation,
  flushMutations,
  getCachedResponse,
  getQueue,
} from './offline-pwa.mjs';

const tenantA = 'tenant-a';
const tenantB = 'tenant-b';

test('não persiste resposta de lista offline sem DTO seguro contratado', () => {
  const store = createOfflineStore(new MemoryOfflineStorage(), () => 1);
  assert.equal(getCachedResponse(store, tenantA, '/v1/listas/1'), null);
});

test('não serializa headers, credenciais ou segredo em mutação pendente', () => {
  const storage = new MemoryOfflineStorage();
  const store = createOfflineStore(storage, () => 1);
  const queued = enqueueMutation(store, tenantA, {
    method: 'PUT', url: '/v1/unsupported', data: { quantidade: 2 }, idempotencyKey: 'k-1',
    headers: { Authorization: 'Bearer secret', Cookie: 'session=secret', 'X-Arbitrary': 'secret' },
  });
  assert.equal(queued, false);
  assert.equal(getQueue(store, tenantA).length, 0);
  assert.doesNotMatch([...storage.values.values()].join(''), /Authorization|Cookie|secret|X-Arbitrary/);
});

test('conflito Axios preserva fila e bloqueia itens posteriores', async () => {
  const store = createOfflineStore(new MemoryOfflineStorage(), () => 1);
  store.saveQueue(tenantA, [
    { method: 'PUT', url: '/v1/safe', data: {}, idempotencyKey: 'k-1', attempts: 0 },
    { method: 'PUT', url: '/v1/safe', data: {}, idempotencyKey: 'k-2', attempts: 0 },
  ]);
  const attempted = [];
  const error = Object.assign(new Error('conflict'), { response: { status: 409 } });
  const result = await flushMutations(store, tenantA, async (operation) => { attempted.push(operation.idempotencyKey); throw error; });
  assert.equal(result.status, 'conflict');
  assert.deepEqual(attempted, ['k-1']);
  assert.deepEqual(getQueue(store, tenantA).map((item) => item.idempotencyKey), ['k-1', 'k-2']);
});

test('logout limpa somente dados do tenant atual', () => {
  const store = createOfflineStore(new MemoryOfflineStorage(), () => 1);
  store.saveQueue(tenantA, [{ method: 'PUT', url: '/v1/safe', idempotencyKey: 'a' }]);
  store.saveQueue(tenantB, [{ method: 'PUT', url: '/v1/safe', idempotencyKey: 'b' }]);
  store.clearTenant(tenantA);
  assert.equal(getQueue(store, tenantA).length, 0);
  assert.equal(getQueue(store, tenantB).length, 1);
});

test('service worker cacheia shell/navegação 24h, nunca API ou credenciais', async () => {
  const source = await readFile(new URL('../../public/sw.js', import.meta.url), 'utf8');
  assert.match(source, /request\.mode === 'navigate'/);
  assert.match(source, /url\.pathname\.startsWith\('\/v1\/'\)/);
  assert.match(source, /MAX_AGE_MS/);
  assert.doesNotMatch(source, /Authorization|Cookie/);
});
