import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

const pagina = await readFile(new URL('./page.tsx', import.meta.url), 'utf8');

test('calendário mantém consulta read-only com filtros e marcadores', () => {
  assert.match(pagina, /\/v1\/admin\/espelho-ponto\/calendario/);
  assert.match(pagina, /aria-label="Área"/);
  assert.match(pagina, /aria-label="Colaborador"/);
  assert.match(pagina, /Planejado/);
  assert.match(pagina, /Realizado/);
  assert.match(pagina, /overnight/);
  assert.doesNotMatch(pagina, /api\.(post|patch|put|delete)\(/);
});
