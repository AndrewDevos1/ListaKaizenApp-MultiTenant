import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const source = await readFile(fileURLToPath(new URL('./page.tsx', import.meta.url)), 'utf8');
assert.match(source, /\/v1\/admin\/prontuarios\/\$\{funcionarioId\}/);
assert.match(source, /Atestados/);
assert.match(source, /Ausências/);
assert.doesNotMatch(source, /documento|arquivo|upload/i);
