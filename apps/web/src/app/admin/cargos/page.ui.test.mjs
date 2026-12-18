import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
const source = readFileSync(new URL('./page.tsx', import.meta.url), 'utf8');
test('cargos: criação, concessão setorial e atribuição pelo endpoint protegido', () => {
  assert.match(source, /api\.post\('\/v1\/admin\/cargos'/);
  assert.match(source, /api\.put\(`\/v1\/admin\/cargos\/usuario\/\$\{usuarioId\}`/);
  assert.match(source, /PONTO_ESPELHO_EQUIPE_LER/);
  assert.match(source, /SETOR/);
  assert.match(source, /api\.put\(`\/v1\/admin\/cargos\/\$\{c\.id\}`/);
});
