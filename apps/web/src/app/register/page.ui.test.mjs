import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

const page = readFileSync(new URL('./page.tsx', import.meta.url), 'utf8');

test('cadastro público envia apenas dados do restaurante e exige confirmação de senha', () => {
  assert.match(page, /registerRestaurant\(\{ nome: nome\.trim\(\), email: email\.trim\(\)\.toLowerCase\(\), senha, restauranteNome: restauranteNome\.trim\(\), telefone: telefone\.trim\(\)/);
  assert.match(page, /As senhas não coincidem/);
  assert.match(page, /type="email"/);
  assert.match(page, /type=\{showPassword \? 'text' : 'password'\}/);
  assert.match(page, /Confirmar senha/);
  assert.match(page, /Nome do restaurante/);
  assert.doesNotMatch(page, /CNPJ|cnpj/);
  assert.doesNotMatch(page, /router\.push|setTimeout|\/v1\/auth\/register['`]/);
});

test('cadastro confirma verificação e reenvia sem revelar existência da conta', () => {
  assert.match(page, /Confira seu e-mail para verificar a conta/);
  assert.match(page, /requestVerification\(email\.trim\(\)\.toLowerCase\(\)\)/);
  assert.match(page, /Se houver uma conta elegível/);
  assert.match(page, /href="\/login"/);
  assert.doesNotMatch(page, /getApiErrorMessage/);
});

test('cliente público envia contrato exato sem cookies nem confirmação de senha', async () => {
  const client = readFileSync(new URL('../../lib/restaurant-registration.ts', import.meta.url), 'utf8');
  const requests = [];
  const exports = {};
  vm.runInNewContext(client.replace(/export function registerRestaurant\(details: \{[^}]+\}\): Promise<Response>/, 'exports.registerRestaurant = function registerRestaurant(details)'), {
    exports, process: { env: { NEXT_PUBLIC_API_URL: 'https://api.example.test/api', NEXT_PUBLIC_LEGAL_APPROVED: 'true' } },
    fetch: async (url, options) => { requests.push({ url, ...options }); return { ok: true }; },
  });
  const details = { nome: 'Ana', email: 'ana@example.test', senha: 'password123', restauranteNome: 'Bistrô', telefone: '11999999999', acceptedTerms: true, termsVersion: '2026-12-13-draft-1', privacyVersion: '2026-12-13-draft-1' };
  await exports.registerRestaurant(details);
  assert.equal(requests.length, 1);
  for (const request of requests) {
    assert.equal(request.url, 'https://api.example.test/api/v1/auth/register-restaurant');
    assert.equal(request.method, 'POST');
    assert.equal(request.credentials, 'omit');
    assert.equal(request.referrerPolicy, 'no-referrer');
    assert.equal(request.cache, 'no-store');
  }
  assert.deepEqual(JSON.parse(requests[0].body), details);
});

test('sem aprovação jurídica cadastro não realiza requisição', async () => {
  const client = readFileSync(new URL('../../lib/restaurant-registration.ts', import.meta.url), 'utf8');
  const exports = {};
  let calls = 0;
  vm.runInNewContext(client.replace(/export function registerRestaurant\(details: \{[^}]+\}\): Promise<Response>/, 'exports.registerRestaurant = function registerRestaurant(details)'), {
    exports, process: { env: {} }, fetch: () => { calls++; },
  });
  await assert.rejects(exports.registerRestaurant({}));
  assert.equal(calls, 0);
});
