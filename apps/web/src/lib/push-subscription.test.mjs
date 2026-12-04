import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import { createECDH, createHash } from 'node:crypto';

const tick = () => new Promise(resolve => setImmediate(resolve));
const vapid = createECDH('prime256v1').generateKeys().toString('base64url');
function load(relative, mocks = {}, globals = {}) {
  const url = new URL(relative, import.meta.url);
  const loaded = { exports: {} };
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(url, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX },
    fileName: url.pathname,
  }).outputText, {
    module: loaded, exports: loaded.exports, setTimeout, clearTimeout, URL, AbortController, TextEncoder,
    require(name) { if (Object.hasOwn(mocks, name)) return mocks[name]; throw new Error(`Unexpected import ${name}`); },
    ...globals,
  });
  return loaded.exports;
}
function storage(initial = {}) {
  const entries = new Map(Object.entries(initial));
  return { getItem: key => entries.get(key) ?? null, setItem: (key, value) => entries.set(key, String(value)), removeItem: key => entries.delete(key) };
}
function harness({ status = false, permission = 'granted', registrationAvailable = true, existing = true, impersonating = false, publicKey = vapid, conflict = false } = {}) {
  const slots = [], effects = [], calls = [], events = new Map();
  let cursor = 0;
  const h = { user: { id: 7, restauranteId: 3, impersonating }, permissionRequests: 0, unsubscribes: [], subscriptionCreates: 0 };
  const localStorage = storage();
  const sessionStorage = storage({ accessToken: 'synthetic-A', user: JSON.stringify(h.user) });
  const subscription = name => ({
    endpoint: `https://fcm.googleapis.com/fcm/send/${name}`,
    toJSON() { return { endpoint: this.endpoint, expirationTime: null, keys: { p256dh: 'synthetic-key', auth: 'synthetic-auth' } }; },
    async unsubscribe() { h.unsubscribes.push(name); return true; },
  });
  h.oldSubscription = subscription('old');
  const reg = { active: {}, getNotifications: async () => [], pushManager: {
    getSubscription: async () => existing ? h.oldSubscription : null,
    subscribe: async () => { h.subscriptionCreates++; return subscription(`new-${h.subscriptionCreates}`); },
  } };
  const navigator = { locks: { request: async (_name, _options, operation) => operation() }, serviceWorker: { getRegistration: async () => registrationAvailable ? reg : undefined, ready: new Promise(() => {}) } };
  const Notification = { permission, requestPermission: async () => { h.permissionRequests++; return permission; } };
  const window = { crypto: { subtle: { digest: async (_algorithm, data) => Uint8Array.from(createHash('sha256').update(data).digest()).buffer } }, isSecureContext: true, Notification, PushManager: {}, atob: value => Buffer.from(value, 'base64').toString('binary'), addEventListener: (name, callback) => events.set(name, callback), removeEventListener: name => events.delete(name) };
  const document = { visibilityState: 'visible', addEventListener() {}, removeEventListener() {} };
  const globals = { window, document, navigator, Notification, localStorage, sessionStorage };
  const helper = load('./push-subscription.ts', {}, globals);
  const api = {
    get: async url => { calls.push({ url }); return { data: { publicKey } }; },
    post: async (url, body) => {
      calls.push({ url, body });
      if (url.endsWith('/subscription-status')) return { data: { subscribed: status } };
      if (conflict && body.endpoint === h.oldSubscription.endpoint) throw { response: { status: 409 } };
      return { data: { subscribed: true, id: 12 } };
    },
    delete: async (url, config) => { calls.push({ url, config }); },
  };
  const same = (a, b) => a && b && a.length === b.length && a.every((v, i) => Object.is(v, b[i]));
  const react = {
    useState(initial) { const i = cursor++; if (!(i in slots)) slots[i] = initial; return [slots[i], value => { slots[i] = value; }]; },
    useRef(initial) { const i = cursor++; return slots[i] ??= { current: initial }; },
    useCallback(fn, deps) { const i = cursor++; if (!same(slots[i]?.deps, deps)) slots[i] = { deps, value: fn }; return slots[i].value; },
    useEffect(fn, deps) { const i = cursor++; if (!same(slots[i]?.deps, deps)) effects.push(() => { slots[i]?.cleanup?.(); slots[i] = { deps, cleanup: fn() }; }); },
  };
  const { usePushNotifications } = load('../hooks/usePushNotifications.ts', {
    react, '@/lib/api': { default: api, getApiErrorStatus: error => error?.response?.status },
    '@/contexts/AuthContext': { useAuth: () => ({ user: h.user }) }, '@/lib/push-subscription': helper,
  }, globals);
  function RenderHook() { cursor = 0; const result = usePushNotifications(); while (effects.length) effects.shift()(); return result; }
  Object.assign(h, { api, reg, helper, calls, localStorage, sessionStorage, navigator, window, render: RenderHook,
    async settle() { await tick(); return this.render(); },
  });
  return h;
}

test('browser subscription alone is not active: verifies current account without prompting', async () => {
  const h = harness(); h.render();
  assert.equal((await h.settle()).state, 'idle');
  assert.equal(h.permissionRequests, 0);
  assert.equal(h.subscriptionCreates, 0);
  const call = h.calls.find(call => call.url.endsWith('/subscription-status'));
  assert.ok(call);
  assert.deepEqual(Object.keys(call.body).sort(), ['endpoint', 'keys']);
});

test('server-confirmed ownership is required for subscribed state', async () => {
  const h = harness({ status: true }); h.render();
  assert.equal((await h.settle()).state, 'subscribed');
});

test('explicit account B opt-in replaces browser-controlled A endpoint after conflict', async () => {
  const h = harness({ conflict: true }); const actions = h.render(); await h.settle();
  assert.equal(await actions.subscribe(), true);
  assert.deepEqual(h.unsubscribes, ['old']);
  assert.equal(h.subscriptionCreates, 1);
  assert.equal(h.render().state, 'subscribed');
  const registrations = h.calls.filter(call => call.url === '/v1/push/subscribe');
  assert.equal(registrations.length, 2);
  assert.ok(registrations[1].body.endpoint.endsWith('/new-1'));
});

test('denied permission never registers or asks again', async () => {
  const h = harness({ permission: 'denied' }); const actions = h.render(); await h.settle();
  assert.equal(await actions.subscribe(), false);
  assert.equal(h.permissionRequests, 0);
  assert.equal(h.calls.length, 0);
  assert.equal(h.render().state, 'denied');
});

test('impersonation cannot inspect or register the target user push', async () => {
  const h = harness({ impersonating: true }); const actions = h.render(); await h.settle();
  assert.equal(await actions.subscribe(), false);
  assert.equal(await actions.unsubscribe(), false);
  assert.equal(h.calls.length, 0);
  assert.equal(h.render().state, 'unsupported');
});

test('absent SW fails without waiting on serviceWorker.ready', async () => {
  const h = harness({ registrationAvailable: false }); const actions = h.render(); await h.settle();
  assert.equal(await actions.subscribe(), false);
  assert.equal(h.subscriptionCreates, 0);
  assert.match(h.render().error, /Não foi possível ativar/);
});

test('absent VAPID key does not create or register a subscription', async () => {
  const h = harness({ publicKey: '', existing: false }); const actions = h.render(); await h.settle();
  assert.equal(await actions.subscribe(), false);
  assert.equal(h.subscriptionCreates, 0);
  assert.equal(h.calls.filter(call => call.url === '/v1/push/subscribe').length, 0);
});

test('account changes during an async opt-in prevent registering the new endpoint', async () => {
  const h = harness({ existing: false }); const actions = h.render(); await h.settle();
  let completeSubscription;
  h.reg.pushManager.subscribe = () => new Promise(resolve => { completeSubscription = resolve; });
  const attempt = actions.subscribe(); await tick();
  h.sessionStorage.setItem('accessToken', 'synthetic-B');
  h.sessionStorage.setItem('user', JSON.stringify({ id: 8, restauranteId: 4 }));
  completeSubscription(h.oldSubscription);
  assert.equal(await attempt, false);
  assert.equal(h.calls.filter(call => call.url === '/v1/push/subscribe').length, 0);
  assert.deepEqual(h.unsubscribes, ['old']);
});

test('browser revocation still executes when server cleanup fails; notification closes', async () => {
  const h = harness(); let closed = 0;
  h.reg.getNotifications = async () => [{ close: () => { closed++; } }];
  assert.equal(await h.helper.clearPushSubscription({ delete: async () => { throw new Error('offline'); } }), true);
  assert.deepEqual(h.unsubscribes, ['old']);
  assert.equal(closed, 1);
});

test('cleanup timeout cannot later remove a new account subscription', async () => {
  const timers = [];
  let resolveRegistration;
  let unsubscribes = 0;
  const helper = load('./push-subscription.ts', {}, {
    navigator: { locks: { request: async (_name, _options, operation) => operation() }, serviceWorker: { getRegistration: () => new Promise(resolve => { resolveRegistration = resolve; }) } },
    setTimeout: (callback, ms) => { timers.push({ callback, ms }); return timers.length; }, clearTimeout() {},
  });
  const pending = helper.clearPushSubscription();
  timers.find(timer => timer.ms === 2500).callback();
  assert.equal(await pending, false);
  resolveRegistration({ pushManager: { getSubscription: async () => ({ unsubscribe: async () => { unsubscribes++; return true; } }) } });
  await tick();
  assert.equal(unsubscribes, 0);
});

test('cleanup failure in both browser and server is reported, never thrown', async () => {
  const h = harness();
  h.oldSubscription.unsubscribe = async () => { throw new Error('offline'); };
  assert.equal(await h.helper.clearPushSubscription({ delete: async () => { throw new Error('offline'); } }), false);
});

test('server deletion alone does not approve identity change while browser subscription remains', async () => {
  const h = harness(); let deletes = 0;
  h.oldSubscription.unsubscribe = async () => false;
  assert.equal(await h.helper.clearPushSubscription({ delete: async () => { deletes++; } }), false);
  assert.equal(deletes, 1);
});

test('unsubscribe false is safe only after browser confirms no subscription remains', async () => {
  const h = harness(); let reads = 0;
  h.oldSubscription.unsubscribe = async () => false;
  h.reg.pushManager.getSubscription = async () => reads++ ? null : h.oldSubscription;
  assert.equal(await h.helper.clearPushSubscription(), true);
});

test('logout A does not remove the endpoint confirmed for B in another tab', async () => {
  const h = harness(); let deletes = 0;
  await h.helper.withPushDeviceLock(() => h.helper.rememberPushOwner(8, h.oldSubscription, () => true));
  const owner = h.localStorage.getItem('kaizenPushDeviceOwner');
  assert.equal(JSON.parse(owner).usuarioId, 8);
  assert.doesNotMatch(owner, /fcm.googleapis.com|synthetic-key|synthetic-auth/);
  assert.equal(await h.helper.clearPushSubscription({ delete: async () => { deletes++; } }, 7), true);
  assert.equal(deletes, 0);
  assert.deepEqual(h.unsubscribes, []);
  assert.equal(h.localStorage.getItem('kaizenPushDeviceOwner'), owner);
});

test('a newer cleanup invalidates an earlier lookup even before its timeout', async () => {
  const h = harness(); let finishFirst, reads = 0;
  h.reg.pushManager.getSubscription = async () => h.oldSubscription;
  const globals = {
    navigator: { locks: { request: async (_name, _options, operation) => operation() }, serviceWorker: {
      getRegistration: () => ++reads === 1 ? new Promise(resolve => { finishFirst = resolve; }) : Promise.resolve(undefined),
    } },
  };
  const helper = load('./push-subscription.ts', {}, globals);
  const first = helper.clearPushSubscription();
  const second = helper.clearPushSubscription();
  assert.equal(await second, true);
  finishFirst(h.reg);
  assert.equal(await first, false);
  assert.deepEqual(h.unsubscribes, []);
});

test('queued cleanup cancels on timeout and cannot perform a late browser mutation', async () => {
  const timers = [];
  let queuedOperation, signal, registrationReads = 0;
  const helper = load('./push-subscription.ts', {}, {
    navigator: { locks: { request: (_name, options, operation) => {
      queuedOperation = operation; signal = options.signal;
      return new Promise((_, reject) => signal.addEventListener('abort', () => reject(new Error('Aborted'))));
    } }, serviceWorker: { getRegistration: async () => { registrationReads++; } } },
    setTimeout: (callback, ms) => { timers.push({ callback, ms }); return timers.length; }, clearTimeout() {},
  });
  const cleanup = helper.clearPushSubscription();
  timers.find(timer => timer.ms === 2500).callback();
  assert.equal(await cleanup, false);
  assert.equal(signal.aborted, true);
  assert.throws(() => queuedOperation(), /cancelled/);
  assert.equal(registrationReads, 0);
});

function fifoLocks() {
  let held = false;
  const queue = [];
  const drain = () => {
    if (held) return;
    const next = queue.shift();
    if (!next) return;
    if (next.cancelled) { drain(); return; }
    held = true; next.started = true;
    Promise.resolve().then(() => next.callback()).then(next.resolve, next.reject).finally(() => { held = false; drain(); });
  };
  return { request(_name, { signal }, callback) {
    return new Promise((resolve, reject) => {
      const entry = { callback, resolve, reject, started: false, cancelled: false };
      const cancel = () => { if (!entry.started) { entry.cancelled = true; reject(new Error('Aborted')); } };
      if (signal?.aborted) { cancel(); return; }
      signal?.addEventListener('abort', cancel, { once: true });
      queue.push(entry); drain();
    });
  } };
}

test('401 inside the device lock releases the request before queued cleanup, without self-deadlock', async () => {
  const h = harness();
  h.navigator.locks = fifoLocks();
  h.window.location = { href: '/collaborator/ponto', search: '' };
  await h.helper.withPushDeviceLock(() => h.helper.rememberPushOwner(7, h.oldSubscription, () => true));
  let reject;
  const client = { interceptors: { request: { use() {} }, response: { use(_ok, failure) { reject = failure; } } } };
  load('./api.ts', {
    axios: { default: { create: () => client } }, './impersonation-context': { resolveRestauranteId: () => null }, './push-subscription': h.helper,
  }, { window: h.window, localStorage: h.localStorage, sessionStorage: h.sessionStorage, process: { env: {} } });
  const started = Date.now();
  await assert.rejects(h.helper.withPushDeviceLock(() => reject({ response: { status: 401 }, config: { headers: { Authorization: 'Bearer synthetic-A' } } })));
  for (let i = 0; i < 20 && h.unsubscribes.length === 0; i++) await tick();
  assert.deepEqual(h.unsubscribes, ['old']);
  assert.ok(Date.now() - started < 1000, 'cleanup must not wait for its own 2500ms timeout');
  assert.equal(h.sessionStorage.getItem('accessToken'), null);
});

test('finite UI wait invalidates pending work while the native lock remains held until it settles', async () => {
  const timers = [];
  let finishOperation, isActive, lockReleased = false;
  const helper = load('./push-subscription.ts', {}, {
    navigator: { locks: { request: async (_name, _options, callback) => {
      try { return await callback(); } finally { lockReleased = true; }
    } } },
    setTimeout: (callback, ms) => { timers.push({ callback, ms }); return timers.length; }, clearTimeout() {},
  });
  const operation = helper.withPushDeviceLock(active => { isActive = active; return new Promise(resolve => { finishOperation = resolve; }); });
  timers.find(timer => timer.ms === 15000).callback();
  await assert.rejects(operation, /timed out/);
  assert.equal(isActive(), false);
  assert.equal(lockReleased, false);
  finishOperation('finished');
  await tick();
  assert.equal(lockReleased, true);
});
