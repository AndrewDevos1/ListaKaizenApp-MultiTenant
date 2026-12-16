import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveRestauranteId, resolveSidebarRestauranteId, storeEffectiveTenant } from './impersonation-context';

test('mesmo tenant para query/listagem/ação; query inválida falha fechada', () => {
  assert.equal(resolveRestauranteId('2', '1'), 2);
  assert.equal(resolveRestauranteId(null, '1'), 1);
  for (const value of ['', '0', '-1', 'abc', '1.5']) assert.equal(resolveRestauranteId(value, '1'), null);
  assert.equal(resolveRestauranteId(null, null), null);
});
test('troca de identidade remove tenant residual; não restaura privilégio local', () => {
  const storage = new Map([['restauranteId', '1']]);
  const adapter = { setItem: (k: string, v: string) => { storage.set(k, v); }, removeItem: (k: string) => { storage.delete(k); } };
  storeEffectiveTenant(adapter, 2);
  assert.equal(storage.get('restauranteId'), '2');
  storeEffectiveTenant(adapter, null);
  assert.equal(storage.has('restauranteId'), false);
});

test('o título acompanha a seleção da sessão apenas nas telas que a utilizam', () => {
  for (const route of ['/admin/entregas-epi', '/admin/usuarios', '/admin/ponto', '/admin/fornecedores/9/catalogo']) {
    assert.equal(resolveSidebarRestauranteId(route, null, '3'), 3);
    assert.equal(resolveSidebarRestauranteId(route, '4', '3'), 4);
    assert.equal(resolveSidebarRestauranteId(route, '', '3'), null);
    assert.equal(resolveSidebarRestauranteId(route, 'abc', '3'), null);
    assert.equal(resolveSidebarRestauranteId(route, null, '0'), null);
  }
  for (const route of ['/admin/global', '/admin/restaurantes', '/admin/configuracoes', '/admin/dashboard', '/admin/listas', '/collaborator/ponto']) {
    assert.equal(resolveSidebarRestauranteId(route, null, '3'), null);
  }
  assert.equal(resolveSidebarRestauranteId('/admin/configuracoes', '4', '3'), 4);
});
