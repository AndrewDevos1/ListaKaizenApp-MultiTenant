import assert from 'node:assert/strict';
import { test } from 'node:test';
import { montarAtualizacaoItemExecucaoPop } from './atualizar-item-execucao-pop';

const item = { concluido: false, medicao: null, unidade: null, desvio: null, acaoCorretiva: null };

test('montarAtualizacaoItemExecucaoPop prepara transições equivalentes à UI sem enviar valor inválido', () => {
  assert.deepEqual(montarAtualizacaoItemExecucaoPop(item, { concluido: true }), { payload: { concluido: true, unidade: null, desvio: null, acaoCorretiva: null } });
  assert.deepEqual(montarAtualizacaoItemExecucaoPop({ ...item, medicao: 4.2 }, { desvio: 'fora' }), { payload: { concluido: false, unidade: null, desvio: 'fora', acaoCorretiva: null } });
  assert.deepEqual(montarAtualizacaoItemExecucaoPop(item, { medicao: '4.2' }), { payload: { concluido: false, medicao: 4.2, unidade: null, desvio: null, acaoCorretiva: null } });
  assert.deepEqual(montarAtualizacaoItemExecucaoPop(item, { medicao: '' }), { payload: { concluido: false, medicao: null, unidade: null, desvio: null, acaoCorretiva: null } });
  assert.deepEqual(montarAtualizacaoItemExecucaoPop(item, { medicao: 'abc' }), { error: 'Medição inválida' });
});
