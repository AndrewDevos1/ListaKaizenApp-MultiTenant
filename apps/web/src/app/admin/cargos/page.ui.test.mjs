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
  assert.match(source, /api\.get.*\/v1\/areas/);
  assert.match(source, /api\.get.*\/v1\/admin\/cargos\/colaboradores/);
  assert.match(source, /<select[^>]+id="cargo-setor"/);
  assert.match(source, /<select[^>]+id="cargo-usuario"/);
  assert.match(source, /Editar concessões/);
  const menu = readFileSync(new URL('../../../components/Sidebar.tsx', import.meta.url), 'utf8');
  assert.match(menu, /href: '\/admin\/cargos'/);
  assert.match(source, /c\.concessoes\.some\(g\s*=>\s*g\.escopo\s*!==\s*'SETOR'\s*\|\|\s*g\.acao\s*!==\s*'PONTO_ESPELHO_EQUIPE_LER'\)/);
});
