import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

const pagina = await readFile(new URL('./page.tsx', import.meta.url), 'utf8');

test('calendário exige tenant SUPER_ADMIN, envia seleção e renderiza conflitos acessíveis', () => {
  assert.match(pagina, /aria-label="Restaurante ativo"/);
  assert.match(pagina, /Selecione um restaurante para consultar o calendário/);
  assert.match(pagina, /restauranteId/);
  assert.match(pagina, /\/v1\/admin\/espelho-ponto\/calendario/);
  assert.match(pagina, /aria-label="Área"/);
  assert.match(pagina, /aria-label="Colaborador"/);
  assert.match(pagina, /role="status"/);
  assert.match(pagina, /dia\.conflitos\.motivos/);
  assert.match(pagina, /setColaboradores\(\[\]\)/);
  assert.match(pagina, /let ativo = true/);
  assert.match(pagina, /Planejado/);
  assert.match(pagina, /Realizado/);
  assert.match(pagina, /overnight/);
  assert.doesNotMatch(pagina, /api\.(post|patch|put|delete)\(/);
});
