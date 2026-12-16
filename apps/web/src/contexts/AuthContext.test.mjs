import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import ts from 'typescript';
const root = path.resolve(import.meta.dirname, '..');
function load(relative, mocks = {}, globals = {}) {
  const file = path.join(root, relative);
  const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true }, fileName: file,
  }).outputText;
  const loaded = { exports: {} };
  vm.runInNewContext(code, { module: loaded, exports: loaded.exports, URLSearchParams, ...globals,
    require(name) {
      if (Object.hasOwn(mocks, name)) return mocks[name];
      if (name === 'react/jsx-runtime') return { jsx: (type, props) => ({ type, props }) };
      throw new Error(`Unconfigured boundary: ${name}`);
    },
  });
  return loaded.exports;
}
const pushModule = load('lib/push-subscription.ts');
function storage(initial = {}) {
  const values = new Map(Object.entries(initial));
  return { getItem: k => values.get(k) ?? null, setItem: (k, v) => values.set(k, String(v)), removeItem: k => values.delete(k) };
}
function harness(persistent, search = '') {
  const localStorage = storage();
  const sessionStorage = storage({ restauranteId: '101' });
  const selected = persistent ? localStorage : sessionStorage;
  const operator = { id: 1, role: 'SUPER_ADMIN', restauranteId: null };
  selected.setItem('accessToken', 'synthetic-operator');
  selected.setItem('user', JSON.stringify(operator));
  const window = { location: { href: '/admin/restaurantes', search } };
  const state = { loginAttempts: 0, failure: false, user: null, invalidations: 0, pushCleanups: [], cleanupSuccess: true, profileResolvers: [] };
  const effects = [];
  const api = { get: () => new Promise(resolve => state.profileResolvers.push(resolve)), post: async url => {
    if (url.endsWith('/login')) state.loginAttempts++;
    if (state.failure) throw new Error('network failure');
    return { data: url.endsWith('/login')
      ? { accessToken: 'synthetic-B', user: { id: 8, role: 'COLLABORATOR', restauranteId: 808 } }
      : url.endsWith('/start')
      ? { accessToken: 'synthetic-target', user: { id: 2, role: 'ADMIN', restauranteId: 202, impersonating: true } }
      : { accessToken: 'synthetic-return', user: operator } };
  } };
  const react = { createContext: () => ({ Provider: 'Provider' }), useContext: () => null,
    useState: v => [v, next => { if (typeof next !== 'boolean') state.user = typeof next === 'function' ? next(state.user) : next; }], useCallback: f => f, useEffect: fn => effects.push(fn) };
  const loaded = load('contexts/AuthContext.tsx', {
    react, '@/lib/api': { __esModule: true, default: api, bindIdentity() {}, sameIdentity: () => true, currentSession: () => null, invalidateTokenCache() { state.invalidations++; } },
    '@/lib/logout-local': load('lib/logout-local.ts'), '@/lib/impersonation-context': load('lib/impersonation-context.ts'),
    '@/lib/push-subscription': { ...pushModule, clearPushSubscription: async client => { state.pushCleanups.push({ server: Boolean(client), token: localStorage.getItem('accessToken') ?? sessionStorage.getItem('accessToken') }); return state.cleanupSuccess; } },
  }, { localStorage, sessionStorage, window });
  return { actions: loaded.AuthProvider({ children: null }).props.value, localStorage, sessionStorage, selected, state, window, startBootstrap: () => effects.forEach(effect => effect()) };
}
test('401 clears identity and saved tenant context in both stores', async () => {
  const localStorage = storage({ accessToken: 'synthetic', user: '{}', restauranteId: '101', impersonationOriginalTenant: '101' });
  const sessionStorage = storage({ accessToken: 'synthetic', user: '{}', restauranteId: '202', impersonationOriginalTenant: '101' });
  const window = { location: { href: '/' } };
  let reject;
  let browserRevocations = 0;
  const client = { interceptors: { request: { use() {} }, response: { use(_ok, failure) { reject = failure; } } } };
  load('lib/api.ts', { axios: { create: () => client }, './impersonation-context': load('lib/impersonation-context.ts'), './push-subscription': { ...pushModule, clearPushSubscription: async (...args) => { assert.deepEqual(args, [undefined, 0]); browserRevocations++; return true; } } }, { localStorage, sessionStorage, window, process: { env: {} } });
  await assert.rejects(reject({ response: { status: 401 }, config: { headers: { Authorization: 'Bearer synthetic' } } }));
  for (const store of [localStorage, sessionStorage]) for (const key of ['accessToken', 'user', 'restauranteId', 'impersonationOriginalTenant']) assert.equal(store.getItem(key), null, key);
  assert.equal(window.location.href, '/login');
  assert.equal(browserRevocations, 1);
});
for (const endpoint of ['login', 'profile']) test(`401 from ${endpoint} leaves the open login form and its return URL intact`, async () => {
  const localStorage = storage({ accessToken: 'synthetic-A', user: '{"id":1}' });
  const sessionStorage = storage();
  const href = '/login?returnUrl=/admin/listas';
  const window = { location: { pathname: '/login', href } };
  let reject, cleanups = 0;
  const client = { interceptors: { request: { use() {} }, response: { use(_ok, failure) { reject = failure; } } } };
  load('lib/api.ts', {
    axios: { create: () => client }, './impersonation-context': load('lib/impersonation-context.ts'),
    './push-subscription': { ...pushModule, clearPushSubscription: async () => { cleanups++; return true; } },
  }, { localStorage, sessionStorage, window, process: { env: {} } });
  const error = { response: { status: 401 }, config: { url: '/v1/auth/' + endpoint, headers: { Authorization: 'Bearer synthetic-A' } } };
  await assert.rejects(reject(error), reason => reason === error);
  assert.equal(window.location.href, href);
  assert.equal(cleanups, endpoint === 'login' ? 0 : 1);
  assert.equal(localStorage.getItem('accessToken'), endpoint === 'login' ? 'synthetic-A' : null);
});

test('a rejected bootstrap profile clears the expired user without relying on a page reload', async () => {
  const h = harness(false);
  h.startBootstrap();
  assert.equal(h.state.user.id, 1);
  h.selected.removeItem('accessToken');
  h.selected.removeItem('user');
  h.state.profileResolvers[0](Promise.reject(new Error('Expired session')));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(h.state.user, null);
});

test('late 401 from an old account preserves the newer session and its push subscription', async () => {
  const localStorage = storage({ accessToken: 'synthetic-B', user: '{"id":2}', restauranteId: '202' });
  const sessionStorage = storage();
  const window = { location: { href: '/collaborator/ponto' } };
  let reject, browserRevocations = 0;
  const client = { interceptors: { request: { use() {} }, response: { use(_ok, failure) { reject = failure; } } } };
  load('lib/api.ts', {
    axios: { create: () => client }, './impersonation-context': load('lib/impersonation-context.ts'),
    './push-subscription': { ...pushModule, clearPushSubscription: async () => { browserRevocations++; return true; } },
  }, { localStorage, sessionStorage, window, process: { env: {} } });
  await assert.rejects(reject({ response: { status: 401 }, config: { headers: { Authorization: 'Bearer synthetic-A' } } }));
  assert.equal(localStorage.getItem('accessToken'), 'synthetic-B');
  assert.equal(localStorage.getItem('restauranteId'), '202');
  assert.equal(window.location.href, '/collaborator/ponto');
  assert.equal(browserRevocations, 0);
});
for (const persistent of [false, true]) {
  for (const failure of [false, true]) test(`logout clears both tenant stores, persistent=${persistent}, failure=${failure}`, async () => {
    const h = harness(persistent);
    await h.actions.impersonate(2, 202);
    h.localStorage.setItem('restauranteId', '999');
    h.state.failure = failure;
    if (failure) await assert.rejects(h.actions.logout(), /network failure/);
    else await h.actions.logout();
    for (const store of [h.localStorage, h.sessionStorage]) {
      for (const key of ['restauranteId', 'impersonationOriginalTenant', 'accessToken', 'user']) assert.equal(store.getItem(key), null, key);
    }
    assert.equal(h.state.user, null);
    assert.equal(h.window.location.href, '/login');
    assert.deepEqual(h.state.pushCleanups[0], { server: true, token: 'synthetic-operator' });
    assert.deepEqual(h.state.pushCleanups[1], { server: false, token: 'synthetic-target' });
  });
  test(`start/end restores original selected tenant, persistent=${persistent}`, async () => {
    const h = harness(persistent);
    await h.actions.impersonate(2, 202);
    assert.equal(h.sessionStorage.getItem('restauranteId'), '202');
    assert.equal(h.localStorage.getItem('accessToken'), null);
    assert.equal(h.sessionStorage.getItem('accessToken'), 'synthetic-target');
    h.state.failure = true;
    await assert.rejects(h.actions.endImpersonation(), /network failure/);
    assert.equal(h.sessionStorage.getItem('restauranteId'), '202');
    h.state.failure = false;
    await h.actions.endImpersonation();
    assert.equal(h.sessionStorage.getItem('restauranteId'), '101');
    assert.equal(h.sessionStorage.getItem('accessToken'), 'synthetic-return');
    assert.equal(h.state.user.role, 'SUPER_ADMIN');
    assert.equal(h.state.invalidations, 2);
    assert.equal(h.window.location.href, '/admin/restaurantes');
    assert.deepEqual(h.state.pushCleanups, [
      { server: true, token: 'synthetic-operator' },
      { server: false, token: 'synthetic-target' },
      { server: false, token: 'synthetic-target' },
    ]);
  });
  test(`failed start preserves original identity, persistent=${persistent}`, async () => {
    const h = harness(persistent);
    h.state.failure = true;
    await assert.rejects(h.actions.impersonate(2, 202), /network failure/);
    assert.equal(h.selected.getItem('accessToken'), 'synthetic-operator');
    assert.equal(h.sessionStorage.getItem('restauranteId'), '101');
    assert.equal(h.state.invalidations, 0);
  });
}

test('login and impersonation fail closed when browser cleanup is not confirmed', async () => {
  const h = harness(false);
  h.state.cleanupSuccess = false;
  await assert.rejects(h.actions.login('synthetic@example.test', 'synthetic-password'), /Não foi possível desativar/);
  assert.equal(h.state.loginAttempts, 0);
  assert.equal(h.selected.getItem('accessToken'), 'synthetic-operator');
  assert.equal(JSON.parse(h.selected.getItem('user')).id, 1);
  await assert.rejects(h.actions.impersonate(2, 202), /Não foi possível desativar/);
  assert.equal(h.state.invalidations, 0);
  assert.equal(h.sessionStorage.getItem('restauranteId'), '101');
});

test('logout always clears local authentication even if push cleanup cannot finish', async () => {
  const h = harness(false); h.state.cleanupSuccess = false;
  await h.actions.logout();
  assert.equal(h.selected.getItem('accessToken'), null);
  assert.equal(h.selected.getItem('user'), null);
  assert.equal(h.state.user, null);
  assert.equal(h.window.location.href, '/login');
});

test('late bootstrap profile A cannot overwrite successfully authenticated account B', async () => {
  const h = harness(false); h.startBootstrap();
  await h.actions.login('synthetic@example.test', 'synthetic-password');
  h.state.profileResolvers[0]({ data: { id: 1, nome: 'Old A', role: 'SUPER_ADMIN', restauranteId: 101 } });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(h.selected.getItem('accessToken'), 'synthetic-B');
  assert.equal(JSON.parse(h.selected.getItem('user')).id, 8);
  assert.equal(h.state.user.id, 8);
});

test('late refreshUser A cannot merge tenant or role into account B', async () => {
  const h = harness(false);
  const refresh = h.actions.refreshUser();
  await h.actions.login('synthetic@example.test', 'synthetic-password');
  h.state.profileResolvers[0]({ data: { id: 1, nome: 'Old A', role: 'SUPER_ADMIN', restauranteId: 101 } });
  await refresh;
  assert.equal(JSON.parse(h.selected.getItem('user')).restauranteId, 808);
  assert.equal(h.state.user.role, 'COLLABORATOR');
});

test('401 cleanup finishing after a new login does not redirect that new session', async () => {
  const localStorage = storage({ accessToken: 'synthetic-A', user: '{"id":1}' });
  const sessionStorage = storage();
  const window = { location: { href: '/collaborator/ponto' } };
  let reject, finishCleanup;
  const client = { interceptors: { request: { use() {} }, response: { use(_ok, failure) { reject = failure; } } } };
  load('lib/api.ts', {
    axios: { create: () => client }, './impersonation-context': load('lib/impersonation-context.ts'),
    './push-subscription': { ...pushModule, clearPushSubscription: () => new Promise(resolve => { finishCleanup = resolve; }) },
  }, { localStorage, sessionStorage, window, process: { env: {} } });
  const rejection = reject({ response: { status: 401 }, config: { headers: { Authorization: 'Bearer synthetic-A' } } });
  localStorage.setItem('accessToken', 'synthetic-B');
  localStorage.setItem('user', '{"id":2}');
  finishCleanup(true);
  await assert.rejects(rejection);
  assert.equal(localStorage.getItem('accessToken'), 'synthetic-B');
  assert.equal(window.location.href, '/collaborator/ponto');
});

test('request token follows cross-tab storage changes instead of cached account A', () => {
  const localStorage = storage({ accessToken: 'synthetic-A' });
  const sessionStorage = storage();
  const window = { location: { search: '' } };
  let dispatch;
  const client = { interceptors: { request: { use(fn) { dispatch = fn; } }, response: { use() {} } } };
  load('lib/api.ts', { axios: { create: () => client }, './impersonation-context': load('lib/impersonation-context.ts'), './push-subscription': pushModule },
    { localStorage, sessionStorage, window, process: { env: {} } });
  assert.equal(dispatch({ headers: {}, url: '/v1/push/subscribe' }).headers.Authorization, 'Bearer synthetic-A');
  localStorage.setItem('accessToken', 'synthetic-B');
  assert.equal(dispatch({ headers: {}, url: '/v1/push/subscribe' }).headers.Authorization, 'Bearer synthetic-B');
});

test('identity cleanup errors have a safe actionable message without exposing arbitrary Error details', () => {
  const client = { interceptors: { request: { use() {} }, response: { use() {} } } };
  const { getApiErrorMessage } = load('lib/api.ts', {
    axios: { create: () => client, isAxiosError: () => false }, './impersonation-context': load('lib/impersonation-context.ts'), './push-subscription': pushModule,
  }, { process: { env: {} } });
  assert.match(getApiErrorMessage(new pushModule.PushIdentityChangeError(), 'fallback'), /notificações da conta anterior/);
  assert.equal(getApiErrorMessage(new Error('private-endpoint-or-token'), 'fallback'), 'fallback');
});

test('an unauthenticated request returning late 401 cannot clear an authenticated account', async () => {
  const localStorage = storage({ accessToken: 'synthetic-B', user: '{"id":2}' });
  const sessionStorage = storage();
  const window = { location: { href: '/collaborator/ponto' } };
  let reject, cleanups = 0;
  const client = { interceptors: { request: { use() {} }, response: { use(_ok, failure) { reject = failure; } } } };
  load('lib/api.ts', {
    axios: { create: () => client }, './impersonation-context': load('lib/impersonation-context.ts'),
    './push-subscription': { ...pushModule, clearPushSubscription: async () => { cleanups++; return true; } },
  }, { localStorage, sessionStorage, window, process: { env: {} } });
  await assert.rejects(reject({ response: { status: 401 }, config: { headers: {} } }));
  assert.equal(localStorage.getItem('accessToken'), 'synthetic-B');
  assert.equal(cleanups, 0);
});

test('aba personificada e contagem em andamento não escrevem pela conta aberta em outra aba', () => {
  const localStorage = storage();
  const sessionStorage = storage({ accessToken: 'personificada' });
  const window = { location: { search: '' } };
  let dispatch;
  const client = { interceptors: { request: { use(fn) { dispatch = fn; } }, response: { use() {} } } };
  const auth = load('lib/api.ts', { axios: { create: () => client }, './impersonation-context': load('lib/impersonation-context.ts'), './push-subscription': pushModule },
    { localStorage, sessionStorage, window, process: { env: {} } });
  auth.bindIdentity();
  localStorage.setItem('sessao', JSON.stringify({ id: 'sessao-1' }));
  localStorage.setItem('accessToken', 'outra-conta');
  const send = () => dispatch({ headers: {}, url: '/v1/collaborator/listas/1/submeter', method: 'POST' });
  assert.throws(send, /conta mudou/);
  auth.bindIdentity();
  localStorage.setItem('accessToken', 'mesma-sessao-renovada');
  assert.equal(send().headers.Authorization, 'Bearer mesma-sessao-renovada');
  localStorage.setItem('sessao', JSON.stringify({ id: 'sessao-2' }));
  assert.throws(send, /conta mudou/);
});

test('duas respostas 401 do mesmo acesso causam uma única saída', async () => {
  const localStorage = storage({ accessToken: 'sintetico', user: '{"id":9}' });
  const sessionStorage = storage();
  let reject, cleanups = 0, redirects = 0;
  const window = { location: { pathname: '/collaborator/listas/1', set href(v) { assert.equal(v, '/login'); redirects++; } } };
  const client = { interceptors: { request: { use() {} }, response: { use(_ok, fail) { reject = fail; } } } };
  load('lib/api.ts', {
    axios: { create: () => client }, './impersonation-context': load('lib/impersonation-context.ts'),
    './push-subscription': { ...pushModule, clearPushSubscription: async () => { cleanups++; return true; } },
  }, { localStorage, sessionStorage, window, process: { env: {} } });
  const stale = { response: { status: 401 }, config: { headers: { Authorization: 'Bearer sintetico' } } };
  await Promise.all([assert.rejects(reject(stale)), assert.rejects(reject(stale))]);
  assert.equal(cleanups, 1);
  assert.equal(redirects, 1);
});
