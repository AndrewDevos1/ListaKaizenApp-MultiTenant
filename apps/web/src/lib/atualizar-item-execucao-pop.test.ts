import assert from 'node:assert/strict';
import { test } from 'node:test';
import { montarAtualizacaoItemExecucaoPop } from './atualizar-item-execucao-pop';

const item = { concluido: false, medicao: null, unidade: null, desvio: null, acaoCorretiva: null };

test('montarAtualizacaoItemExecucaoPop distingue omissão, limpeza e número', () => {
  assert.deepEqual(montarAtualizacaoItemExecucaoPop(item, { concluido: true }), { concluido: true, unidade: null, desvio: null, acaoCorretiva: null });
  assert.deepEqual(montarAtualizacaoItemExecucaoPop({ ...item, medicao: 4.2 }, { desvio: 'fora' }), { concluido: false, unidade: null, desvio: 'fora', acaoCorretiva: null });
  assert.deepEqual(montarAtualizacaoItemExecucaoPop(item, { medicao: '4.2' }), { concluido: false, medicao: 4.2, unidade: null, desvio: null, acaoCorretiva: null });
  assert.deepEqual(montarAtualizacaoItemExecucaoPop(item, { medicao: '' }), { concluido: false, medicao: null, unidade: null, desvio: null, acaoCorretiva: null });
  assert.throws(() => montarAtualizacaoItemExecucaoPop(item, { medicao: 'abc' }), /Medição inválida/);
});
