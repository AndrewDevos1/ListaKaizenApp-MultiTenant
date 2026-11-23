import assert from 'node:assert/strict';
import { test } from 'node:test';
import { normalizarMedicao } from './normalizar-medicao';

test('normalizarMedicao distingue número, limpeza e entrada inválida', () => {
  assert.deepEqual(normalizarMedicao('4.2'), { value: 4.2 });
  assert.deepEqual(normalizarMedicao(''), { value: null });
  assert.deepEqual(normalizarMedicao('  '), { value: null });
  assert.deepEqual(normalizarMedicao('Infinity'), { value: null, error: 'Medição inválida' });
  assert.deepEqual(normalizarMedicao('abc'), { value: null, error: 'Medição inválida' });
});
