import assert from 'node:assert/strict'; import { test } from 'node:test'; import { criarConsultaAtual } from './consulta-atual.mjs';
test('consulta obsoleta não pode atualizar UI', () => { const c = criarConsultaAtual(), velha = c.iniciar(), nova = c.iniciar(), tela = []; if (c.atual(nova)) tela.push('nova'); if (c.atual(velha)) tela.push('velha'); assert.deepEqual(tela, ['nova']); });
