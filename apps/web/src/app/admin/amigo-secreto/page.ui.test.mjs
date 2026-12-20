import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

const page = () => readFile(new URL('./page.tsx', import.meta.url), 'utf8');
test('rota restringe ADMIN, busca projeção mínima e limpa estado ao trocar sessão/tenant', async () => {
  const source = await page();
  assert.match(source, /user\?\.role !== UserRole\.ADMIN \|\| user\?\.impersonating/);
  assert.match(source, /\/v1\/admin\/usuarios\/amigo-secreto\/funcionarios/);
  assert.match(source, /setParticipants\(\[\]\)/);
  assert.match(source, /sessionStorage\.setItem\(draftKey/);
  assert.doesNotMatch(source, /localStorage\.setItem\(draftKey/);
  assert.match(source, /sessionStorage\.removeItem\(draftKey\)/);
  assert.match(source, /if \(loading \|\| user\?\.role !== UserRole\.ADMIN \|\| user\?\.impersonating \|\| sessionChanged\) \{[\s\S]*?sessionStorage\.removeItem\(draftKey\)/);
  assert.match(source, /key\?\.startsWith\('amigo-secreto-draft:'\)/);
  assert.match(source, /sessionStorage\.getItem\(key\).*sessionStorage\.setItem\(key/);
  const auth = await readFile(new URL('../../../contexts/AuthContext.tsx', import.meta.url), 'utf8');
  assert.match(auth, /const key = sessionStorage\.key\(i\);\s*if \(key\?\.startsWith\('amigo-secreto-draft:'\)\) sessionStorage\.removeItem\(key\)/);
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
  assert.match(source, /disabled=\{!entryId \|\| pasteInvalid \|\| problems\.length > 0\}/);
  assert.match(source, /const update = \(next: Participant\[\]\) => \{ drawRevision\.current\+\+; setParticipants\(next\); setPairs\(\[\]\); setDrawn\(false\); setDirty\(true\)/);
});
test('histórico, ordem manual e revelação explícita independem da colagem', async () => {
  const source = await page();
  assert.match(source, /parsed\.groupName && !groupName\.trim\(\)/);
  assert.match(source, /setHistory\(data\)/);
  assert.match(source, /revision !== drawRevision\.current \|\| identity !== currentIdentity\.current\) return;\s*setPairs\(result\.data\.pairs/);
  assert.match(source, /Subir \{p\.name\}/);
  assert.match(source, /Descer \{p\.name\}/);
  assert.match(source, /\/reveal`/);
  assert.match(source, /setPairs\(\(data\.pairs \|\| \[\]\)/);
});
test('fila simulada invalida respostas antigas e consentimentos ao trocar sorteio', async () => {
  const source = await page();
  assert.match(source, /const envioVersion = \+\+envioRevision\.current; setEnvio\(null\);[^\n]*setOwnerConsent\(false\); setRecipientConsentIds\(\[\]\)/);
  assert.match(source, /envioRevision\.current\+\+; entryIdRef\.current = null; setEntryId\(null\);[^\n]*setEnvio\(null\);[^\n]*setOwnerConsent\(false\); setRecipientConsentIds\(\[\]\)/);
  assert.match(source, /envioVersion === envioRevision\.current && identity === currentIdentity\.current\) \{ setEnvio\(response\.data\); if \(response\.data\.mode === 'REAL'\) void loadItemStatus\(id, scope, envioVersion\)/);
  assert.match(source, /getApiErrorStatus\(error\) !== 404\) setEnvioError\(true\)/);
  assert.match(source, /if \(!entryId \|\| envioActionPending\.current\) return/);
  assert.match(source, /setEnvioPending\(true\); setEnvioLoading\(false\)/);
  assert.match(source, /finally \{ envioActionPending\.current = false; setEnvioPending\(false\); \}/);
  assert.match(source, /!envio && !envioLoading && !envioError/);
  assert.match(source, /const envioAction = async[\s\S]*?const envioVersion = \+\+envioRevision\.current;[\s\S]*?envioVersion === envioRevision\.current/);
  assert.match(source, /const refreshEnvio = async[\s\S]*?const envioVersion = \+\+envioRevision\.current;[\s\S]*?envioVersion === envioRevision\.current/);
});
test('menu expõe rota somente ao ADMIN autenticado', async () => {
  const sidebar = await readFile(new URL('../../../components/Sidebar.tsx', import.meta.url), 'utf8');
  assert.match(sidebar, /user\?\.role === UserRole\.ADMIN && !user\.impersonating \? \[\{ label: 'Amigo Secreto', href: '\/admin\/amigo-secreto'/);
});
