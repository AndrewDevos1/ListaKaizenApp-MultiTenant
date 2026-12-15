import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { createRequire } from 'node:module';

const source = readFileSync(new URL('./intervalo-alerta.ts', import.meta.url), 'utf8');
const require = createRequire(import.meta.url);
const mod = { exports: {} };
new Function('module', 'exports', 'require', ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText)(mod, mod.exports, require);
const { estadoAlertaIntervalo } = mod.exports;

test('alerta baseado no vencimento escolhido e não no máximo administrativo', () => {
  const due = Date.parse('2026-12-14T22:02:53Z');
  assert.deepEqual(estadoAlertaIntervalo(due, due - 61000), { fase: 'normal', segundos: 61 });
  assert.deepEqual(estadoAlertaIntervalo(due, due - 60000), { fase: 'minuto', segundos: 60 });
  assert.deepEqual(estadoAlertaIntervalo(due, due - 1000), { fase: 'minuto', segundos: 1 });
  assert.deepEqual(estadoAlertaIntervalo(due, due), { fase: 'vencido', segundos: 0 });
  assert.deepEqual(estadoAlertaIntervalo(due, due + 30000), { fase: 'vencido', segundos: 0 });
  assert.equal(estadoAlertaIntervalo(NaN, due).fase, 'indisponivel');
});
