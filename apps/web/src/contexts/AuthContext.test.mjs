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
  const state = { failure: false, user: null, invalidations: 0 };
  const api = { post: async url => {
    if (state.failure) throw new Error('network failure');
    return { data: url.endsWith('/start')
      ? { accessToken: 'synthetic-target', user: { id: 2, role: 'ADMIN', restauranteId: 202, impersonating: true } }
      : { accessToken: 'synthetic-return', user: operator } };
  } };
  const react = { createContext: () => ({ Provider: 'Provider' }), useContext: () => null,
    useState: v => [v, next => { if (typeof next !== 'boolean') state.user = next; }], useCallback: f => f, useEffect: () => {} };
  const loaded = load('contexts/AuthContext.tsx', {
    react, '@/lib/api': { __esModule: true, default: api, invalidateTokenCache() { state.invalidations++; } },
    '@/lib/logout-local': load('lib/logout-local.ts'), '@/lib/impersonation-context': load('lib/impersonation-context.ts'),
  }, { localStorage, sessionStorage, window });
  return { actions: loaded.AuthProvider({ children: null }).props.value, localStorage, sessionStorage, selected, state, window };
}
test('401 clears identity and saved tenant context in both stores', async () => {
  const localStorage = storage({ accessToken: 'synthetic', user: '{}', restauranteId: '101', impersonationOriginalTenant: '101' });
  const sessionStorage = storage({ accessToken: 'synthetic', user: '{}', restauranteId: '202', impersonationOriginalTenant: '101' });
  const window = { location: { href: '/' } };
  let reject;
  const client = { interceptors: { request: { use() {} }, response: { use(_ok, failure) { reject = failure; } } } };
  load('lib/api.ts', { axios: { create: () => client }, './impersonation-context': load('lib/impersonation-context.ts') }, { localStorage, sessionStorage, window, process: { env: {} } });
  await assert.rejects(reject({ response: { status: 401 } }));
  for (const store of [localStorage, sessionStorage]) for (const key of ['accessToken', 'user', 'restauranteId', 'impersonationOriginalTenant']) assert.equal(store.getItem(key), null, key);
  assert.equal(window.location.href, '/login');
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
  });
  test(`start/end restores original selected tenant, persistent=${persistent}`, async () => {
    const h = harness(persistent);
    await h.actions.impersonate(2, 202);
    assert.equal(h.sessionStorage.getItem('restauranteId'), '202');
    assert.equal(h.selected.getItem('accessToken'), 'synthetic-target');
    h.state.failure = true;
    await assert.rejects(h.actions.endImpersonation(), /network failure/);
    assert.equal(h.sessionStorage.getItem('restauranteId'), '202');
    h.state.failure = false;
    await h.actions.endImpersonation();
    assert.equal(h.sessionStorage.getItem('restauranteId'), '101');
    assert.equal(h.selected.getItem('accessToken'), 'synthetic-return');
    assert.equal(h.state.user.role, 'SUPER_ADMIN');
    assert.equal(h.state.invalidations, 2);
    assert.equal(h.window.location.href, '/admin/restaurantes');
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
