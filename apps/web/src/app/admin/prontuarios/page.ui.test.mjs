import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const page = await readFile(fileURLToPath(new URL('./page.tsx', import.meta.url)), 'utf8');
const api = await readFile(fileURLToPath(new URL('../../../lib/api.ts', import.meta.url)), 'utf8');

assert.match(page, /\/v1\/admin\/prontuarios\/\$\{funcionarioId\}/);
assert.match(api, /config\.url\?\.startsWith\('\/v1\/admin\/'\).*config\.params = \{ \.\.\.config\.params, restauranteId: rid \}/s);
const consultar = page.slice(page.indexOf('async function consultar()'), page.indexOf('\n  return <main'));
assert.match(consultar, /setProntuario\(null\);[\s\S]*?await api\.get<Prontuario>/);
assert.match(consultar, /catch \(error\) \{\s*setErro\(getApiErrorMessage\(error, 'Erro ao consultar prontuário\.'\)\);/);
assert.match(page, /\/v1\/admin\/prontuarios\/\$\{funcionarioId\}\/documentos/);
assert.match(page, /Documentos indisponíveis/);
assert.match(page, /status === 503/);
assert.match(page, /Form\.Control[^>]*type="file"/);
assert.match(page, /Não foi possível enviar o documento\./);
assert.match(page, /api\.get\([^,]+, \{ responseType: 'blob' \}\)/);
assert.match(page, /URL\.createObjectURL/);
assert.match(page, /URL\.revokeObjectURL/);
assert.doesNotMatch(page, /storageKey|PRIVATE_DOCUMENT_STORAGE|window\.open/);
