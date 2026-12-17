import { isValid, policy, transicao } from './session';
const actor = { id: 3, restauranteId: 8, role: 'ADMIN', credentialVersion: 5 };
const row = { usuarioId: 3, restauranteId: 8, role: 'ADMIN', credentialVersion: 5, revogadaEm: null, expiraEm: new Date(100_000_000), ultimaAtividade: new Date(0) };

test('a política do restaurante prevalece; preferência antiga do aparelho é ignorada', () => {
  expect(policy(0, 30, 15)).toEqual({ minutos: 30, origem: 'restaurante' });
  expect(policy(15, null, 120)).toEqual({ minutos: 120, origem: 'global' });
  expect(policy(null, 0, 15)).toEqual({ minutos: 0, origem: 'restaurante' });
  expect(policy(null, null, null).minutos).toBe(0);
});
test('o limite de 120 dias é inclusivo sem remover a expiração da credencial', () => {
  const limite = 120 * 86400000;
  expect(isValid({ ...row, expiraEm: new Date(limite + 1) }, actor, 172800, limite - 1)).toBe(true);
  expect(isValid({ ...row, expiraEm: new Date(limite + 1) }, actor, 172800, limite)).toBe(false);
  expect(isValid(row, actor, 172800, 100_000_000)).toBe(false);
});
test('o limite do servidor é exclusivo inclusive depois de consultas automáticas', () => {
  expect(isValid(row, actor, 15, 899999)).toBe(true);
  expect(isValid(row, actor, 15, 900000)).toBe(false);
  expect(isValid(row, actor, 0, 900000)).toBe(true);
  expect(isValid(row, actor, 0, 100_000_000)).toBe(false);
  expect(isValid({ ...row, revogadaEm: new Date() }, actor, 0, 1)).toBe(false);
  for (const change of [{id: 7}, {role: 'SUPER_ADMIN'}, {credentialVersion: 6}, {restauranteId: 9}]) {
    expect(isValid(row, { ...actor, ...change }, 0, 1)).toBe(false);
  }
});

test('um minuto de aviso, cancelável ao sair, sem estender a sessão mais antiga', () => {
  const a = { ordem: 1, criadaEm: new Date(0) };
  const b = { ordem: 2, criadaEm: new Date(100000) };
  const c = { ordem: 3, criadaEm: new Date(110000) };
  expect(transicao([a, b], 1, 159999).aviso).toEqual({ tipo: 'anterior', ate: 160000 });
  expect(transicao([a, b], 2, 159999).aviso).toEqual({ tipo: 'novo', ate: 160000 });
  expect(transicao([a], 1, 159999).aviso).toBeNull();
  expect(transicao([b], 2, 159999).aviso).toBeNull();
  expect(transicao([a, b, c], 1, 160000).encerrarAntes).toBe(2);
  expect(transicao([a, b, c], 2, 160000).aviso).toEqual({ tipo: 'anterior', ate: 170000 });
  expect(transicao([a, c], 1, 161000).aviso).toEqual({ tipo: 'anterior', ate: 170000 });
});
