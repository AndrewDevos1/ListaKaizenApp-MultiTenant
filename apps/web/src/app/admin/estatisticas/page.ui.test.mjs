import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

const page = await readFile(new URL('./page.tsx', import.meta.url), 'utf8');

test('#102 restores ADMIN statistics with explicit stock and submission scope', () => {
  assert.ok(page.includes("api.get('/v1/items/estatisticas')"));
  assert.ok(page.includes('SUBMISSOES_WINDOW_DAYS = 30'));
  assert.ok(page.includes('Referências elegíveis com mínimo positivo'));
  assert.ok(page.includes("user.role !== 'ADMIN'"));
});
