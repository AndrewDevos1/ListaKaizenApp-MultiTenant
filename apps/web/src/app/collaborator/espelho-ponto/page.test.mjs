import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const source = await readFile(new URL('./page.tsx', import.meta.url), 'utf8');

test('renderiza ausência de referência sem ocultar realizado e ajustes', () => {
  assert.match(source, /minutosPrevistos: number \| null/);
  assert.match(source, /saldoOperacionalMinutos: number \| null/);
  assert.match(source, /dia\.minutosPrevistos === null \? 'Sem referência'/);
  assert.match(source, /dia\.saldoOperacionalMinutos === null \? 'Não apurável'/);
  assert.match(source, /horas\(dia\.minutosRealizados\)/);
  assert.match(source, /horas\(dia\.minutosBancoHoras\)/);
  assert.match(source, /espelho\.totais\.minutosPrevistos === null \? 'Sem referência'/);
  assert.match(source, /espelho\.totais\.saldoOperacionalMinutos === null \? 'Não apurável'/);
  assert.match(source, /horas\(espelho\.totais\.minutosRealizados\)/);
  assert.match(source, /horas\(espelho\.totais\.minutosBancoHoras\)/);
});
