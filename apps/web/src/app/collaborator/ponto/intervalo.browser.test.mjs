import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { access, cp, mkdtemp, mkdir, rm, symlink } from 'node:fs/promises';
import { join, resolve, dirname, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { after, test } from 'node:test';
import { chromium } from 'playwright-core';

const web = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const root = resolve(web, '../..');
const scratchRoot = join(process.env.LOCALAPPDATA, 'hermes', 'cache', 'scratch');
const executablePath = join(process.env.LOCALAPPDATA, 'hermes', 'tools', 'chromium-1254', 'chrome-win64', 'chrome.exe');
const now = Date.now();
const pause = { id: 17, tipo: 'PAUSA', registradoEm: new Date(now - 3_537_000).toISOString(), dataOperacional: new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now) };
const user = { id: 77, nome: 'Pessoa Sintética', email: 'synthetic@example.invalid', role: 'COLLABORATOR', restauranteId: 5 };
let statusCalls = 0;
let registrations = 0;
let api;
let next;
let browser;
let scratch;

after(async () => {
  await browser?.close();
  if (next && next.exitCode === null) {
    // Windows: taskkill /T closes the owned Next process tree, including its worker.
    await new Promise(resolve => { const killer = spawn('taskkill', ['/PID', String(next.pid), '/T', '/F'], { stdio: 'ignore' }); killer.once('error', resolve); killer.once('exit', resolve); });
  }
  if (api) await new Promise(resolve => api.close(resolve));
  if (scratch) await rm(scratch, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
});

function response(res, code, body) {
  res.writeHead(code, { 'content-type': 'application/json', 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'GET, POST, OPTIONS' });
  res.end(JSON.stringify(body));
}

async function ready(url) {
  for (let i = 0; i < 120; i++) {
    if (next?.exitCode !== null && next?.exitCode !== undefined) throw new Error(`Next exited: ${next.exitCode}`);
    try { if ((await fetch(url)).ok) return; } catch {}
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  throw new Error(`Next not ready: ${url}`);
}

test('alerta local real no Chromium: 61/60/1/0, modal único, navegação e teclado', { timeout: 120_000 }, async () => {
  await access(executablePath);
  assert.ok(scratchRoot.toLowerCase().includes('hermes'), 'scratch must be Hermes-owned');
  api = createServer((req, res) => {
    if (req.method === 'OPTIONS') return response(res, 204, null);
    const path = new URL(req.url, 'http://localhost').pathname;
    if (path === '/api/v1/auth/profile') return response(res, 200, user);
    if (path === '/api/v1/collaborator/ponto/status') { statusCalls++; return response(res, 200, { ultimoRegistro: pause, registrosHoje: [pause], jornadaEncerrada: false, tiposDisponiveis: ['RETORNO'] }); }
    if (path === '/api/v1/collaborator/espelho-ponto') return response(res, 200, { dias: [{ data: pause.dataOperacional, minutosPrevistos: 480, intervaloPrevistoMinutos: 60, fonteJornada: 'MODELO', excecao: false, overnight: false }], totais: { minutosRealizados: 0, minutosAbonados: 0, minutosBancoHoras: 0, minutosPrevistos: 480, saldoOperacionalMinutos: 0, diasPendentes: 0 } });
    if (path === '/api/v1/collaborator/ponto/registrar') { registrations++; return response(res, 500, { message: 'Unexpected registration' }); }
    return response(res, 404, { message: 'Synthetic endpoint absent' });
  });
  await new Promise(resolve => api.listen(0, '127.0.0.1', resolve));
  await mkdir(scratchRoot, { recursive: true });
  scratch = await mkdtemp(join(scratchRoot, 'intervalo-browser-'));
  await mkdir(join(scratch, 'apps'), { recursive: true });
  await cp(web, join(scratch, 'apps', 'web'), { recursive: true, filter: p => !['.next', 'node_modules'].includes(basename(p)) });
  await symlink(join(root, 'node_modules'), join(scratch, 'node_modules'), 'junction');
  await symlink(join(root, 'packages'), join(scratch, 'packages'), 'junction');
  const portServer = createServer();
  await new Promise(resolve => portServer.listen(0, '127.0.0.1', resolve));
  const port = portServer.address().port;
  await new Promise(resolve => portServer.close(resolve));
  next = spawn(process.execPath, [join(root, 'node_modules', 'next', 'dist', 'bin', 'next'), 'dev', '--hostname', '127.0.0.1', '--port', String(port)], { cwd: join(scratch, 'apps', 'web'), env: { ...process.env, NODE_ENV: 'development', NEXT_PUBLIC_API_URL: `http://127.0.0.1:${api.address().port}/api` }, stdio: 'ignore' });
  const origin = `http://127.0.0.1:${port}`;
  await ready(`${origin}/collaborator/ponto`);
  browser = await chromium.launch({ executablePath, headless: true });
  const context = await browser.newContext({ permissions: [] });
  const page = await context.newPage();
  await page.clock.install({ time: now });
  await page.addInitScript(u => { if (!sessionStorage.getItem('synthetic-seeded')) { localStorage.setItem('accessToken', 'synthetic-not-a-credential'); localStorage.setItem('user', JSON.stringify(u)); sessionStorage.setItem('synthetic-seeded', '1'); } }, user);
  await page.goto(`${origin}/collaborator/ponto`);
  await page.getByRole('heading', { name: 'Seu intervalo previsto' }).waitFor();
  await page.getByRole('button', { name: 'Ativar aviso local com app aberto' }).click();
  const banner = page.locator('aside[role="status"]');
  const modal = page.getByRole('dialog', { name: 'Seu intervalo acabou' });
  assert.equal(await banner.count(), 0, '61s: no banner');
  assert.equal(await modal.count(), 0, '61s: no modal');
  const dueAt = Date.parse(await page.evaluate(() => sessionStorage.getItem([...Array(sessionStorage.length)].map((_, i) => sessionStorage.key(i)).find(key => key?.startsWith('intervalo-local:')))));
  await page.clock.setSystemTime(dueAt - 61_000);
  await page.clock.runFor(1000);
  assert.equal(await banner.count(), 0, '61s: no banner após atualização');
  await page.clock.runFor(1000);
  await banner.getByText('Falta 1 minuto para voltar').waitFor({ timeout: 5000 });
  assert.match(await banner.textContent(), /60s restantes/);
  assert.equal(await modal.count(), 0, '60s: no modal');
  await page.clock.runFor(59_000);
  assert.match(await banner.textContent(), /1s restantes/);
  assert.equal(await modal.count(), 0, '1s: no modal');
  await page.clock.runFor(1000);
  await banner.getByText('Seu intervalo acabou').waitFor({ timeout: 10_000 });
  await modal.waitFor({ timeout: 5000 });
  assert.equal(await banner.getByText('Seu intervalo acabou').count(), 1);
  assert.ok(statusCalls >= 2, 'modal waits for confirmed status');
  await page.keyboard.press('Tab');
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('aria-label')), 'Close');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await modal.waitFor({ state: 'hidden' });
  await page.getByRole('link', { name: 'Espelho mensal e histórico' }).click();
  await page.waitForURL('**/collaborator/espelho-ponto');
  await page.goto(`${origin}/collaborator/ponto`);
  await page.getByRole('heading', { name: 'Seu intervalo previsto' }).waitFor();
  assert.equal(await modal.count(), 0, 'dismissal persists across navigation');
  assert.equal(await banner.getByText('Seu intervalo acabou').count(), 1);
  pause.versao = 2;
  const refreshed = page.waitForResponse(response => response.url().includes('/collaborator/ponto/status'));
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await refreshed;
  await banner.waitFor({ state: 'hidden' });
  await page.evaluate(() => { localStorage.removeItem('accessToken'); localStorage.removeItem('user'); sessionStorage.removeItem('accessToken'); sessionStorage.removeItem('user'); });
  await page.reload();
  await page.waitForURL('**/login');
  assert.equal(await modal.count(), 0, 'sem sessão não exibe alerta anterior');
  assert.equal(registrations, 0, 'no automatic time registration');
});
