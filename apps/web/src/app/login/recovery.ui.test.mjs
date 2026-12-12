import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { createRequire } from 'node:module';
import vm from 'node:vm';
const require = createRequire(import.meta.url);
const ts = require('typescript');

const source = async (path) => readFile(new URL(path, import.meta.url), 'utf8');

async function recoveryClient(fetch) {
  const code = ts.transpileModule(await source('../../lib/password-recovery.ts'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS },
  }).outputText;
  const exports = {};
  vm.runInNewContext(code, { exports, fetch, process: { env: { NEXT_PUBLIC_API_URL: 'https://api.example.test/api' } } });
  return exports;
}

test('forgot sends only email and reset sends token in JSON body without credentials', async () => {
  const requests = [];
  const client = await recoveryClient(async (url, options) => {
    requests.push({ url, ...options });
    return { ok: true };
  });
  await client.forgotPassword('user@example.test');
  await client.resetPassword('secret-token', 'a-new-password');
  assert.equal(requests.length, 2);
  assert.equal(requests[0].url, 'https://api.example.test/api/v1/auth/forgot-password');
  assert.deepEqual(JSON.parse(requests[0].body), { email: 'user@example.test' });
  assert.equal(requests[1].url, 'https://api.example.test/api/v1/auth/reset-password');
  assert.deepEqual(JSON.parse(requests[1].body), { token: 'secret-token', newPassword: 'a-new-password' });
  assert.equal(requests[1].credentials, 'omit');
  assert.equal(requests[1].referrerPolicy, 'no-referrer');
  assert.equal(requests[1].cache, 'no-store');
});

test('public verification resend omits credentials and sends only email', async () => {
  const requests = [];
  const code = ts.transpileModule(await source('../../lib/email-verification.ts'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS },
  }).outputText;
  const exports = {};
  vm.runInNewContext(code, { exports, fetch: async (url, options) => { requests.push({ url, ...options }); return { ok: true }; }, process: { env: { NEXT_PUBLIC_API_URL: 'https://api.example.test/api' } } });
  await exports.requestVerification('user@example.test');
  assert.equal(requests[0].url, 'https://api.example.test/api/v1/auth/email/request-verification');
  assert.deepEqual(JSON.parse(requests[0].body), { email: 'user@example.test' });
  assert.equal(requests[0].credentials, 'omit');
  assert.equal(requests[0].referrerPolicy, 'no-referrer');
});

test('login offers password recovery', async () => {
  assert.match(await source('./page.tsx'), /href="\/forgot-password"[^>]*>Esqueci minha senha/);
});

test('forgot form has labeled email, neutral result, and no account-disclosing error', async () => {
  const page = await source('../forgot-password/page.tsx');
  assert.match(page, /type="email"/);
  assert.match(page, /htmlFor="email"/);
  assert.match(page, /forgotPassword\(email\.trim\(\)\)/);
  assert.match(page, /Se existir uma conta elegível/);
  assert.match(page, /Reenviar confirmação de e-mail/);
  assert.match(page, /requestVerification\(email\.trim\(\)\)/);
  assert.match(page, /if \(response\.ok\) setSent\(true\)/);
  assert.doesNotMatch(page, /response\.status === 404/);
  assert.match(page, /href="\/login"/);
  assert.doesNotMatch(page, /getApiErrorMessage/);
});

test('reset form removes token from URL, validates confirmation, handles invalid token', async () => {
  const page = await source('../reset-password/page.tsx');
  assert.match(page, /history\.replaceState/);
  assert.match(page, /searchParams\.get\('token'\)/);
  assert.match(page, /newPassword/);
  assert.match(page, /confirmPassword/);
  assert.match(page, /As senhas não coincidem/);
  assert.match(page, /inválido ou expirado/);
  assert.match(page, /response\.status === 410/);
  assert.doesNotMatch(page, /response\.status === 404/);
  assert.match(page, /href="\/login"/);
  const layout = await source('../reset-password/layout.tsx');
  assert.match(layout, /referrer: 'no-referrer'/);
  assert.match(layout, /robots: \{ index: false/);
});

test('recovery requests bypass session interceptor and never send token in URL', async () => {
  const client = await source('../../lib/password-recovery.ts');
  assert.match(client, /fetch\(`/);
  assert.match(client, /\/v1\/auth\/forgot-password/);
  assert.match(client, /\/v1\/auth\/reset-password/);
  assert.match(client, /post\('\/v1\/auth\/reset-password', \{ token, newPassword \}\)/);
  assert.match(client, /cache: 'no-store'/);
  assert.doesNotMatch(client, /console\.|localStorage|sessionStorage/);
});
