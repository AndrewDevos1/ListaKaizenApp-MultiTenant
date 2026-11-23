export const CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000;
const PREFIX = 'kaizen-offline-v1:';

export class MemoryOfflineStorage {
  values = new Map();
  getItem(key) { return this.values.get(key) ?? null; }
  setItem(key, value) { this.values.set(key, value); }
  removeItem(key) { this.values.delete(key); }
}

const browserStorage = () => typeof window === 'undefined' ? new MemoryOfflineStorage() : window.localStorage;
const key = (tenant, name) => `${PREFIX}${encodeURIComponent(tenant)}:${name}`;
const parse = (storage, name, fallback) => { try { return JSON.parse(storage.getItem(name) ?? ''); } catch { return fallback; } };

export function createOfflineStore(storage = browserStorage(), now = Date.now) {
  return {
    cache(tenant, url, data) {
      if (!tenant) throw new Error('Cache offline exige tenant');
      storage.setItem(key(tenant, `cache:${url}`), JSON.stringify({ data, savedAt: now() }));
    },
    cached(tenant, url, at = now()) {
      const item = parse(storage, key(tenant, `cache:${url}`), null);
      if (!item || at - item.savedAt > CACHE_MAX_AGE_MS) { storage.removeItem(key(tenant, `cache:${url}`)); return null; }
      return item.data;
    },
    queue(tenant) { return parse(storage, key(tenant, 'queue'), []); },
    saveQueue(tenant, queue) { storage.setItem(key(tenant, 'queue'), JSON.stringify(queue)); },
    clearTenant(tenant) {
      for (let index = storage.length - 1; index >= 0; index -= 1) {
        const storageKey = storage.key?.(index);
        if (storageKey?.startsWith(`${PREFIX}${encodeURIComponent(tenant)}:`)) storage.removeItem(storageKey);
      }
      if (storage.values) for (const storageKey of storage.values.keys()) if (storageKey.startsWith(`${PREFIX}${encodeURIComponent(tenant)}:`)) storage.removeItem(storageKey);
    },
  };
}

// No Lista mutation has a server-side idempotency contract; fail closed rather than queue it.
export const cacheSafeResponse = () => undefined;
export const getCachedResponse = () => null;
export const getQueue = (store, tenant) => store.queue(tenant);

export function enqueueMutation() {
  return false;
}

export async function flushMutations(store, tenant, send) {
  const queue = store.queue(tenant);
  while (queue.length) {
    const operation = queue[0];
    try {
      await send(operation);
      queue.shift();
      store.saveQueue(tenant, queue);
    } catch (error) {
      if (error?.response?.status === 409) return { status: 'conflict', operation };
      operation.attempts = (operation.attempts ?? 0) + 1;
      store.saveQueue(tenant, queue);
      return { status: 'retry', operation };
    }
  }
  return { status: 'synced' };
}

export function tenantScope(user) {
  return user?.restauranteId ? `restaurant:${user.restauranteId}:user:${user.id}` : null;
}
