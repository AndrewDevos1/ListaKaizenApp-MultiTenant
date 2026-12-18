import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

const page = () => readFile(new URL('./page.tsx', import.meta.url), 'utf8');
test('rota restringe ADMIN, busca projeção mínima e limpa estado ao trocar sessão/tenant', async () => {
  const source = await page();
  assert.match(source, /user\?\.role !== UserRole\.ADMIN \|\| user\?\.impersonating/);
  assert.match(source, /\/v1\/admin\/usuarios\/amigo-secreto\/funcionarios/);
  assert.match(source, /setParticipants\(\[\]\)/);
  assert.match(source, /setPairs\(\[\]\)/);
  assert.match(source, /AbortController/);
  assert.doesNotMatch(source, /'sessao', 'restauranteId'/);
});
test('edições invalidam sorteio; envio em lote exige confirmação; cópia e link usam mesmo texto', async () => {
  const source = await page();
  assert.match(source, /setPairs\(\[\]\)/);
  assert.match(source, /window\.confirm/);
  assert.match(source, /navigator\.clipboard\.writeText\(message\)/);
  assert.match(source, /whatsappUrl\(pair, countryCode, message\)/);
});
test('colagem inválida permanece para correção e bloqueia sorteio após outras edições', async () => {
  const source = await page();
  assert.match(source, /if \(parsed\.errors\.length\) \{ setErrors\(parsed\.errors\); setPasteInvalid\(true\); return; \}/);
  assert.match(source, /disabled=\{pasteInvalid \|\| problems\.length > 0\}/);
  assert.match(source, /const update = \(next: Participant\[\]\) => \{ setParticipants\(next\); setPairs\(\[\]\); if \(!pasteInvalid\) setErrors\(\[\]\)/);
});
test('menu expõe rota somente ao ADMIN autenticado', async () => {
  const sidebar = await readFile(new URL('../../../components/Sidebar.tsx', import.meta.url), 'utf8');
  assert.match(sidebar, /user\?\.role === UserRole\.ADMIN && !user\.impersonating \? \[\{ label: 'Amigo Secreto', href: '\/admin\/amigo-secreto'/);
});
