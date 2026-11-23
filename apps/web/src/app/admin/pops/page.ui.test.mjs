import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

const page = await readFile(new URL('./page.tsx', import.meta.url), 'utf8');
const api = await readFile(new URL('../../../lib/api.ts', import.meta.url), 'utf8');

test('POPs admin screen wires category, edit, assignment, reorder and restore actions', () => {
  for (const value of ['/v1/admin/pop/categorias', '/v1/admin/pop/listas/excluidas', '/v1/admin/pop/execucoes-listas', '/revisar', 'arquivar', 'desarquivar', 'Editar descrição POP', 'execution.status !== "EM_ANDAMENTO"']) assert.match(page, new RegExp(value.replaceAll('/', '\\/')));
  assert.match(page, /descricao: description\.trim\(\) \|\| null/);
  assert.match(page, /categoriaId: category \? Number\(category\) : null/);
});

test('tenant interceptor adds selected restaurant to collaborator POP requests only when absent', () => {
  assert.match(api, /config\.url\?\.startsWith\('\/v1\/collaborator\/'\).*?!config\.params\?\.restauranteId\) config\.params = \{ \.\.\.config\.params, restauranteId: rid \}/s);
});
