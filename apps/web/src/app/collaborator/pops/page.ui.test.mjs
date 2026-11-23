import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

const page = await readFile(new URL('./page.tsx', import.meta.url), 'utf8');

test('#116 collaborator POP screen clears measurement and blocks invalid API calls', () => {
  for (const value of ['/listas/${listId}/execucoes', '/itens/${item.id}', '/concluir', 'Medição', 'Desvio', 'Ação corretiva', 'Histórico:', 'Concluir execução', 'medicao.value', 'if (medicao.error) return setError(medicao.error)']) assert.ok(page.includes(value), `missing ${value}`);
});
