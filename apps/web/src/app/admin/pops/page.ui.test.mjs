import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

const page = await readFile(new URL('./page.tsx', import.meta.url), 'utf8');

test('POPs admin screen wires category, edit, assignment, reorder and restore actions', () => {
  for (const value of ['/v1/admin/pop/categorias', '/v1/admin/pop/listas/excluidas', '/reordenar', '/colaboradores', '/restore', 'Editar descrição POP']) assert.match(page, new RegExp(value.replaceAll('/', '\\/')));
  assert.match(page, /descricao: description\.trim\(\) \|\| null/);
  assert.match(page, /categoriaId: category \? Number\(category\) : null/);
});
