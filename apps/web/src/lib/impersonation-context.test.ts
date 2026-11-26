import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveRestauranteId, storeEffectiveTenant } from './impersonation-context';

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
