import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const origin = 'https://kaizen.test';
const now = Date.parse('2026-12-04T18:00:00Z');
function worker() {
  const listeners = new Map(), notifications = [], opened = [];
  const existingClients = [];
  class Clock extends Date { static now() { return now; } }
  vm.runInNewContext(fs.readFileSync(new URL('../../public/sw.js', import.meta.url), 'utf8'), {
    URL, Date: Clock,
    clients: { matchAll: async () => existingClients, openWindow: async url => { opened.push(url); } },
    self: {
      location: { origin }, addEventListener: (name, listener) => listeners.set(name, listener), skipWaiting() {},
      registration: { showNotification: async (title, options) => { notifications.push({ title, options }); } },
    },
  });
  return { notifications, opened, existingClients,
    async push(payload, malformed = false) {
      let pending;
      listeners.get('push')({ data: { json: () => { if (malformed) throw new Error('Malformed'); return payload; } }, waitUntil: value => { pending = value; } });
      await pending;
    },
    async click(url) {
      let pending, closed = false;
      listeners.get('notificationclick')({ notification: { data: { url }, close: () => { closed = true; } }, waitUntil: value => { pending = value; } });
      await pending;
      assert.equal(closed, true);
    },
  };
}

test('fresh push retains optional deduplication tag and internal deep link', async () => {
  const w = worker();
  await w.push({ title: 'Intervalo', body: 'Retorno previsto', url: '/collaborator/ponto', tag: 'intervalo-12', expiresAt: new Date(now + 120000).toISOString() });
  assert.equal(w.notifications[0].title, 'Intervalo');
  assert.equal(w.notifications[0].options.data.url, `${origin}/collaborator/ponto`);
  assert.equal(w.notifications[0].options.tag, 'intervalo-12');
  assert.equal(w.notifications[0].options.renotify, false);
});

test('silent só é propagado quando booleano; vibração apenas em teste ou lembrete', async () => {
  for (const payload of [{ title: 'Legada' }, { title: 'Inválida', silent: 'false' }]) {
    const w = worker(); await w.push(payload);
    assert.equal('silent' in w.notifications[0].options, false);
    assert.equal('vibrate' in w.notifications[0].options, false);
  }
  for (const payload of [
    { title: 'Teste de notificação', silent: false },
    { title: 'Intervalo', tag: 'intervalo-12', silent: false },
  ]) {
    const w = worker(); await w.push(payload);
    assert.equal(w.notifications[0].options.silent, false);
    assert.deepEqual(Array.from(w.notifications[0].options.vibrate), [200, 100, 200]);
    assert.equal('sound' in w.notifications[0].options, false);
  }
});

test('expired and invalid expiry push show neutral visible fallback without stale content', async () => {
  for (const expiresAt of [new Date(now).toISOString(), 'invalid', 123]) {
    const w = worker();
    await w.push({ title: 'Private stale title', body: 'Private stale body', url: '/admin/private', expiresAt });
    assert.equal(w.notifications.length, 1, 'userVisibleOnly must be preserved');
    assert.equal(w.notifications[0].title, 'Gestão Kaizen');
    assert.equal(w.notifications[0].options.body, 'Abra o aplicativo para consultar suas notificações.');
    assert.equal(w.notifications[0].options.data.url, `${origin}/collaborator/ponto`);
  }
});

test('malformed payload remains visible without crashing the event handler', async () => {
  const w = worker();
  await w.push(null, true);
  assert.equal(w.notifications.length, 1);
  assert.equal(w.notifications[0].title, 'Gestão Kaizen');
  assert.equal(w.notifications[0].options.data.url, `${origin}/`);
});

test('activation replaces only old shell cache, preserving user data caches', async () => {
  const listeners = new Map(), removed = [];
  vm.runInNewContext(fs.readFileSync(new URL('../../public/sw.js', import.meta.url), 'utf8'), {
    self: { addEventListener: (name, fn) => listeners.set(name, fn), clients: { claim() {} } },
    caches: { keys: async () => ['kaizen-shell-v6', 'user-data', 'kaizen-shell-v7'], delete: async key => { removed.push(key); } },
  });
  let pending;
  listeners.get('activate')({ waitUntil: value => { pending = value; } });
  await pending;
  assert.deepEqual(removed, ['kaizen-shell-v6', 'kaizen-shell-v7']);
});

test('push retains emblem icon and monochrome badge', async () => {
  const w = worker(); await w.push({ title: 'Aviso' });
  assert.equal(w.notifications[0].options.icon, '/icons/icon-192.png');
  assert.equal(w.notifications[0].options.badge, '/icons/badge-96.png');
});

test('external, executable and credentialed links cannot escape application origin', async () => {
  for (const url of ['https://evil.test/collaborator/ponto', '//evil.test', 'javascript:alert(1)', 'blob:https://kaizen.test/synthetic', `https://user:password@kaizen.test/private`]) {
    const w = worker();
    await w.push({ title: 'Notice', url });
    assert.equal(w.notifications[0].options.data.url, `${origin}/`);
    await w.click(url);
    assert.deepEqual(w.opened, [`${origin}/`]);
  }
});

test('notification click focuses exact internal URL instead of a substring match', async () => {
  const w = worker(); let wrongFocus = 0, rightFocus = 0;
  w.existingClients.push({ url: `${origin}/other?next=/collaborator/ponto`, focus: () => { wrongFocus++; } });
  w.existingClients.push({ url: `${origin}/collaborator/ponto`, focus: () => { rightFocus++; } });
  await w.click('/collaborator/ponto');
  assert.equal(wrongFocus, 0);
  assert.equal(rightFocus, 1);
  assert.equal(w.opened.length, 0);
});

function registrationHarness({ production = true, hostname = 'kaizen.test', readyState = 'complete' } = {}) {
  const listeners = new Map(), registrations = [], removed = [];
  let effect;
  const loaded = { exports: {} };
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(new URL('../components/SwRegister.tsx', import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText, {
    module: loaded, exports: loaded.exports,
    require(name) { assert.equal(name, 'react'); return { useEffect: fn => { effect = fn; } }; },
    process: { env: { NODE_ENV: production ? 'production' : 'development' } },
    document: { readyState },
    window: { location: { hostname }, addEventListener: (name, fn) => listeners.set(name, fn), removeEventListener: name => listeners.delete(name) },
    navigator: { serviceWorker: {
      register: async path => { registrations.push(path); return { update: async () => {}, addEventListener() {} }; },
      getRegistrations: async () => [{ unregister: async () => { removed.push('sw'); } }],
    } },
    caches: { keys: async () => ['old'], delete: async key => { removed.push(key); } },
    console: { log() {}, warn() {} },
  });
  loaded.exports.default(); effect();
  return { listeners, registrations, removed };
}

test('SW registers even when hydration happens after the load event', async () => {
  const h = registrationHarness(); await Promise.resolve();
  assert.deepEqual(h.registrations, ['/sw.js']);
  assert.equal(h.listeners.size, 0);
});

test('SW waits for load when document is still loading', async () => {
  const h = registrationHarness({ readyState: 'loading' });
  assert.equal(h.registrations.length, 0);
  h.listeners.get('load')(); await Promise.resolve();
  assert.deepEqual(h.registrations, ['/sw.js']);
});

test('development and localhost keep the existing SW/cache cleanup policy', async () => {
  for (const settings of [{ production: false }, { hostname: 'localhost' }, { hostname: '127.0.0.1' }]) {
    const h = registrationHarness(settings); await Promise.resolve(); await Promise.resolve();
    assert.equal(h.registrations.length, 0);
    assert.deepEqual(h.removed.sort(), ['old', 'sw']);
  }
});
