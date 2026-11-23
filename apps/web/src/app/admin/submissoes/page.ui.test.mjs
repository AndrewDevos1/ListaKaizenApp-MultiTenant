import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const page = await readFile(new URL('./page.tsx', import.meta.url), 'utf8');

assert.match(page, /s\.status !== 'CONCLUIDO_SEM_COMPRA'[\s\S]{0,800}'Reverter'/);
assert.match(page, /s\.status !== 'CONCLUIDO_SEM_COMPRA'[\s\S]{0,800}'Arquivar'/);
