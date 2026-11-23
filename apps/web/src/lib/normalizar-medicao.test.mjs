import assert from 'node:assert/strict';
import { test } from 'node:test';
import { normalizarMedicao } from './normalizar-medicao.mjs';

test('normalizarMedicao converte texto finito e omite vazio ou inválido', () => {
  assert.equal(normalizarMedicao('4.2'), 4.2);
  assert.equal(normalizarMedicao(''), undefined);
  assert.equal(normalizarMedicao('  '), undefined);
  assert.equal(normalizarMedicao('Infinity'), undefined);
  assert.equal(normalizarMedicao('abc'), undefined);
});
