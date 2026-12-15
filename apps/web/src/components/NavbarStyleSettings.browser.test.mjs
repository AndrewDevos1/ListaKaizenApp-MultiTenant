import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { access, constants, cp, mkdtemp, mkdir, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { after, before, test } from 'node:test';
import { chromium } from 'playwright-core';

const appDir = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const repoDir = resolve(appDir, '../..');
const browserExecutable = process.env.CFT_BROWSER_EXECUTABLE
  ?? (process.platform === 'win32'
    ? join(process.env.LOCALAPPDATA ?? '', 'hermes/tools/chromium-1254/chrome-win64/chrome.exe')
    : '/home/andrew_devos/.hermes/tools/chromium-1254/chrome-linux64/chrome');
const nextBin = resolve(repoDir, 'node_modules/next/dist/bin/next');
const webPort = 32000 + process.pid % 10000;
const origin = `http://127.0.0.1:${webPort}`;
const calls = [];
const preferences = new Map();
let apiServer, next, browser, scratch;
let holdGet = null;

const accounts = {
  collaborator: { id: 7, nome: 'Ana', email: 'ana@teste.local', role: 'COLLABORATOR', restauranteId: 3 },
  admin: { id: 8, nome: 'Bia', email: 'bia@teste.local', role: 'ADMIN', restauranteId: 3 },
  impersonatedCollaborator: { id: 17, nome: 'Caio', email: 'caio@teste.local', role: 'COLLABORATOR', restauranteId: 4, impersonating: true },
  impersonatedAdmin: { id: 18, nome: 'Dora', email: 'dora@teste.local', role: 'ADMIN', restauranteId: 4, impersonating: true },
};
const routeFor = (user) => user.role === 'ADMIN' ? '/admin/configuracoes' : '/collaborator/configuracoes';
const tokenFor = (user) => `synthetic-${user.id}`;
const accountFor = (req) => Object.values(accounts).find(user => req.headers.authorization === `Bearer ${tokenFor(user)}`);
function reply(res, status, body) {
  res.writeHead(status, { 'access-control-allow-origin': '*', 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
}
async function waitForServer(url) {
  for (let attempt = 0; attempt < 120; attempt++) {
    try { if ((await fetch(url)).ok) return; } catch {}
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  throw new Error(`Next unavailable: ${url}`);
}
async function session(user) {
  const context = await browser.newContext();
  await context.addInitScript(({ account, token }) => {
    if (!localStorage.getItem('accessToken')) {
      localStorage.setItem('accessToken', token);
      localStorage.setItem('user', JSON.stringify(account));
    }
  }, { account: user, token: tokenFor(user) });
  const page = await context.newPage();
  await page.goto(origin + routeFor(user));
  await page.getByRole('heading', { name: 'Configurações' }).waitFor();
  return { context, page };
}
async function loaded(page, style) {
  const select = page.getByLabel('Visualização do menu');
  await select.waitFor();
  assert.equal(await select.inputValue(), style);
  return select;
}

before(async () => {
  await access(browserExecutable, constants.X_OK);
  const apiPort = await new Promise(resolve => {
    apiServer = createServer((req, res) => {
      if (req.method === 'OPTIONS') {
        res.writeHead(204, { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'GET, PUT, OPTIONS' });
        return res.end();
      }
      const user = accountFor(req);
      const path = new URL(req.url, 'http://localhost').pathname;
      if (!user) return reply(res, 401, { message: 'Unauthorized' });
      if (path === '/api/v1/auth/profile' && req.method === 'GET') return reply(res, 200, user);
      if (path !== '/api/v1/auth/navbar-style') return reply(res, 404, {});
      if (req.method === 'GET') {
        calls.push({ method: 'GET', id: user.id });
        if (holdGet?.id === user.id) {
          holdGet.resolve(res);
          holdGet = null;
          return;
        }
        return reply(res, 200, { style: preferences.get(user.id) ?? 'current' });
      }
      if (req.method === 'PUT') {
        let body = '';
        req.on('data', chunk => { body += chunk; });
        return req.on('end', () => {
          const payload = JSON.parse(body);
          calls.push({ method: 'PUT', id: user.id, payload });
          if (!['current', 'next'].includes(payload.style)) return reply(res, 400, {});
          preferences.set(user.id, payload.style);
          reply(res, 200, { style: payload.style });
        });
      }
      reply(res, 405, {});
    }).listen(0, '127.0.0.1', () => resolve(apiServer.address().port));
  });
  scratch = await mkdtemp(join(process.env.TMPDIR ?? tmpdir(), 'navbar-settings-browser-'));
  await mkdir(join(scratch, 'apps'), { recursive: true });
  await cp(appDir, join(scratch, 'apps/web'), { recursive: true, filter: source => basename(source) !== 'node_modules' && !basename(source).startsWith('.next') });
  await symlink(join(repoDir, 'node_modules'), join(scratch, 'node_modules'), 'junction');
  await symlink(join(repoDir, 'packages'), join(scratch, 'packages'), 'junction');
  next = spawn(process.execPath, [nextBin, 'dev', '--port', String(webPort)], {
    cwd: join(scratch, 'apps/web'),
    env: { ...process.env, NODE_ENV: 'development', NEXT_PUBLIC_API_URL: `http://127.0.0.1:${apiPort}/api` },
    stdio: 'ignore',
  });
  await waitForServer(origin + '/login');
  browser = await chromium.launch({ executablePath: browserExecutable, headless: true });
});
after(async () => {
  await browser?.close();
  if (next && next.exitCode === null) { const exited = once(next, 'exit'); next.kill(); await exited; }
  await new Promise(resolve => apiServer?.close(resolve) ?? resolve());
  if (scratch) await rm(scratch, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
});

for (const [name, user] of Object.entries(accounts)) {
  test(`${name}: changes menu style both directions through the effective account API`, async () => {
    preferences.set(user.id, 'current');
    calls.length = 0;
    const { context, page } = await session(user);
    try {
      const select = await loaded(page, 'current');
      assert.match(await page.locator('section[aria-label="Configurações da conta"]').innerText(), user.impersonating ? new RegExp(`${user.nome} \\(restaurante ${user.restauranteId}\\)`) : /Preferências da conta/);
      for (const [choice, expected] of [['next', 'Ecrã Parcial'], ['current', 'Ecrã Full']]) {
        await select.selectOption(choice);
        assert.equal(await page.getByRole('button', { name: 'Salvar preferência' }).isEnabled(), true);
        await page.getByRole('button', { name: 'Salvar preferência' }).click();
        await page.waitForFunction(() => document.querySelector('section[aria-label="Configurações da conta"] button[type="submit"]')?.disabled);
        assert.equal(preferences.get(user.id), choice);
        assert.equal(await page.evaluate(id => localStorage.getItem(`navbarStyle:${id}`), user.id), choice);
        assert.equal(await select.locator(`option[value="${choice}"]`).textContent(), expected);
        await page.reload();
        await loaded(page, choice);
      }
      assert.deepEqual(calls.filter(call => call.method === 'PUT'), [
        { method: 'PUT', id: user.id, payload: { style: 'next' } },
        { method: 'PUT', id: user.id, payload: { style: 'current' } },
      ]);
    } finally { await context.close(); }
  });
}

test('collaborator cannot open admin settings route or request its preference there', async () => {
  const { context, page } = await session(accounts.collaborator);
  try {
    await loaded(page, 'current');
    await page.waitForLoadState('networkidle');
    calls.length = 0;
    await page.goto(origin + '/admin/configuracoes');
    await page.waitForURL('**/collaborator/dashboard');
    assert.equal(await page.getByRole('heading', { name: 'Configurações' }).count(), 0);
    assert.equal(calls.filter(call => call.id === accounts.collaborator.id && call.method === 'PUT').length, 0);
  } finally { await context.close(); }
});

test('late preference from prior account does not replace effective account', async () => {
  preferences.set(accounts.admin.id, 'next');
  preferences.set(accounts.impersonatedAdmin.id, 'current');
  let received;
  const pending = new Promise(resolve => { received = resolve; });
  holdGet = { id: accounts.admin.id, resolve: received };
  const { context, page } = await session(accounts.admin);
  let oldResponse;
  try {
    oldResponse = await pending;
    await page.evaluate(({ account, token }) => {
      localStorage.setItem('accessToken', token);
      localStorage.setItem('user', JSON.stringify(account));
    }, { account: accounts.impersonatedAdmin, token: tokenFor(accounts.impersonatedAdmin) });
    await page.reload();
    await loaded(page, 'current');
    try { reply(oldResponse, 200, { style: 'next' }); } catch { /* navigation may abort the old connection */ }
    await page.waitForTimeout(150);
    assert.equal(await page.getByLabel('Visualização do menu').inputValue(), 'current');
    assert.equal(await page.evaluate(id => localStorage.getItem(`navbarStyle:${id}`), accounts.impersonatedAdmin.id), 'current');
    assert.equal(calls.some(call => call.method === 'GET' && call.id === accounts.impersonatedAdmin.id), true);
  } finally {
    if (oldResponse && !oldResponse.writableEnded) oldResponse.destroy();
    holdGet = null;
    await context.close();
  }
});
