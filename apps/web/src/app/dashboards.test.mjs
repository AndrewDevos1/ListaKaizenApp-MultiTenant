import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import vm from 'node:vm';
const require = createRequire(import.meta.url);
const ts = require('typescript');
function load(path, user, responses = {}, loading = false) {
  const effects = [], calls = [], redirects = [];
  const react = { useEffect: f => effects.push(f), useMemo: f => f(), useCallback: f => f, useState: v => [v, () => {}] };
  const loaded = { exports: {} };
  const mocks = { react, 'react/jsx-runtime': { jsx: () => null, jsxs: () => null }, 'next/navigation': { useSearchParams: () => new URLSearchParams(), useRouter: () => ({ replace: p => redirects.push(p) }) }, '@/contexts/AuthContext': { useAuth: () => ({ user, loading, isSuperAdmin: user?.role === 'SUPER_ADMIN' }) }, '@/lib/api': { __esModule: true, default: { get: async url => { calls.push(url); return { data: responses[url] ?? [] }; } } } };
  vm.runInNewContext(ts.transpileModule(readFileSync(new URL(path, import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } }).outputText, { module: loaded, exports: loaded.exports, require: n => mocks[n] ?? { default: {} }, console });
  loaded.exports.default();
  return { effects, calls, redirects };
}
test('landing distingue cinco perfis', () => {
  for (const [role, target] of Object.entries({ SUPER_ADMIN: '/admin/global', ADMIN: '/admin/dashboard', COLLABORATOR: '/collaborator/dashboard', SUPPLIER: '/supplier', CONTADOR: '/contador' })) {
    const h = load('./page.tsx', { role }); h.effects.forEach(f => f()); assert.deepEqual(h.redirects, [target]);
  }
});
test('home mantém o visitante na apresentação pública durante e depois do carregamento', () => {
  for (const loading of [true, false]) {
    const h = load('./page.tsx', null, {}, loading);
    h.effects.forEach(f => f());
    assert.deepEqual(h.redirects, []);
  }
});
test('home aguarda a sessão antes de encaminhar qualquer perfil autenticado', () => {
  for (const role of ['SUPER_ADMIN', 'ADMIN', 'COLLABORATOR', 'SUPPLIER', 'CONTADOR']) {
    const h = load('./page.tsx', { role }, {}, true);
    h.effects.forEach(f => f());
    assert.deepEqual(h.redirects, []);
  }
});
test('painel admin mantém operação básica com Funcionários OFF', async () => {
  const h = load('./admin/dashboard/page.tsx', { role: 'ADMIN', restauranteId: 1, modulos: { moduloFuncionarios: false } });
  h.effects.forEach(f => f()); await new Promise(r => setImmediate(r));
  assert.ok(h.calls.includes('/v1/listas'));
  assert.ok(h.calls.includes('/v1/admin/usuarios'));
  assert.ok(h.calls.includes('/v1/admin/submissoes'));
});
test('dashboard admin expõe cobertura acionável sem chamar jornada livre de irregular', () => {
  const source = readFileSync(new URL('./admin/dashboard/page.tsx', import.meta.url), 'utf8');
  assert.match(source, /cobertura-jornadas/);
  assert.match(source, /Jornada livre continua disponível/);
  assert.match(source, /\/admin\/ponto/);
});
test('painel pessoal consulta somente listas atribuídas mesmo com Funcionários OFF', async () => {
  for (const enabled of [true, false]) {
    const h = load('./collaborator/dashboard/page.tsx', { id: 7, role: 'COLLABORATOR', restauranteId: 1, modulos: { moduloFuncionarios: enabled } });
    h.effects.forEach(f => f()); await new Promise(r => setImmediate(r));
    assert.deepEqual(h.calls, ['/v1/collaborator/minhas-listas']);
  }
});
