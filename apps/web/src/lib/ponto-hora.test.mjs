import assert from 'node:assert/strict'; import { test } from 'node:test'; import { dataHoraSaoPaulo } from './ponto-hora.mjs';
test('dataHoraSaoPaulo aplica -03 em horário normal', () => assert.equal(dataHoraSaoPaulo('2026-11-04', '08:00'), '2026-11-04T08:00:00-03:00'));
test('dataHoraSaoPaulo usa DST histórico e recusa lacuna', () => { assert.equal(dataHoraSaoPaulo('2018-11-04', '01:30'), '2018-11-04T01:30:00-02:00'); assert.throws(() => dataHoraSaoPaulo('2018-11-04', '00:00'), /inexistente ou ambíguo/); });
