import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const page = new URL('./page.tsx', import.meta.url);

test('oculta reverter e arquivar para conclusão sem compra', async () => {
  const source = await readFile(page, 'utf8');
  assert.match(
    source,
    /submissao\.status !== 'CANCELADO'\s*&&\s*submissao\.status !== 'CONCLUIDO_SEM_COMPRA'/,
  );
});
