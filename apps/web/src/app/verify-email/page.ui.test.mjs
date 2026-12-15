import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { createRequire } from 'node:module';
import vm from 'node:vm';
const require = createRequire(import.meta.url);
const ts = require('typescript');
const source = async path => readFile(new URL(path, import.meta.url), 'utf8');

test('public verification posts token in body without session or URL leakage', async () => {
  const requests = [];
  const code = ts.transpileModule(await source('../../lib/email-verification.ts'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  const exports = {};
  vm.runInNewContext(code, { exports, fetch: async (...args) => { requests.push(args); return { ok: true }; }, process: { env: { NEXT_PUBLIC_API_URL: 'https://api.example.test/api' } } });
  await exports.verifyEmail('secret');
  assert.equal(requests[0][0], 'https://api.example.test/api/v1/auth/email/verify');
  assert.deepEqual(JSON.parse(requests[0][1].body), { token: 'secret' });
  assert.equal(requests[0][1].credentials, 'omit');
  assert.equal(requests[0][1].referrerPolicy, 'no-referrer');
  assert.equal(requests[0][1].cache, 'no-store');
});

test('verification strips token, reports expiration generically, blocks indexing and referrer', async () => {
  const page = await source('./page.tsx');
  assert.match(page, /history\.replaceState/);
  assert.match(page, /searchParams\.get\('token'\)/);
  assert.match(page, /verifyEmail\(token\)/);
  assert.match(page, /onClick=\{confirm\}/);
  assert.doesNotMatch(page.slice(page.indexOf('useEffect('), page.indexOf('async function confirm')), /verifyEmail\(/);
  assert.match(page, /inválido ou expirado/);
  assert.match(page, /if \(!token \|\| busy\) return/);
  assert.match(page, /else if \(response\.status === 400\) \{\s*setToken\(null\)/);
  assert.match(page, /else \{\s*setResult\('Não foi possível confirmar agora/);
  assert.match(page, /catch \{\s*setResult\('Não foi possível confirmar agora/);
  assert.doesNotMatch(page.slice(page.indexOf('catch {'), page.indexOf('finally {')), /setToken\(null\)/);
  assert.doesNotMatch(page, /console\.|getApiErrorMessage/);
  const layout = await source('./layout.tsx');
  assert.match(layout, /referrer: 'no-referrer'/);
  assert.match(layout, /robots: \{ index: false/);
});

test('both profiles separate email change from unprotected profile update', async () => {
  for (const path of ['../admin/editar-perfil/page.tsx', '../collaborator/perfil/page.tsx']) {
    const page = await source(path);
    assert.match(page, /<ProtectedEmail/);
    assert.match(page, /email: profile\.email/);
    assert.doesNotMatch(page, /onChange=\{\(e\) => setFormData\(\(p\) => \(\{ \.\.\.p, email: e\.target\.value \}\)\)\}/);
  }
  const component = await source('../../components/ProtectedEmail.tsx');
  assert.match(component, /\/v1\/auth\/email\/change/);
  assert.match(component, /\{ email: newEmail\.trim\(\), senhaAtual \}/);
  assert.match(component, /requestVerification\(email\)/);
  assert.doesNotMatch(component, /resend-verification/);
  assert.match(component, /type="password"/);
  assert.match(component, /emailVerificationRequired && !emailVerifiedAt/);
  assert.match(component, /emailVerifiedAt/);
  assert.doesNotMatch(component, /getApiErrorMessage/);
});
