import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { after, before, test } from 'node:test';

const webPort = 31000 + (process.pid % 1000);
const chromePort = 31094;
const apiCalls = [];
let falharEspelho = false;
let apiServer;
let next;
let chrome;
let cdp;
let profile;

function resposta(res, status, body) {
  res.writeHead(status, { 'access-control-allow-origin': '*', 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
}

function iniciarApi() {
  return new Promise((resolve) => {
    apiServer = createServer((req, res) => {
      if (req.method === 'OPTIONS') {
        res.writeHead(204, { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'GET, OPTIONS' });
        return res.end();
      }
      const url = new URL(req.url, 'http://localhost');
      apiCalls.push(url.pathname + url.search);
      if (falharEspelho && url.pathname.includes('/espelho-ponto')) return resposta(res, 500, { message: 'offline' });
      if (url.pathname === '/api/v1/auth/profile') return resposta(res, 200, { id: 1, nome: 'Admin', email: 'admin@teste.local', role: 'ADMIN', restauranteId: 3 });
      if (url.pathname === '/api/v1/admin/usuarios') return resposta(res, 200, [{ id: 7, nome: 'Ana', role: 'COLLABORATOR' }]);
      if (url.pathname === '/api/v1/admin/escalas-trabalho' || url.pathname === '/api/v1/admin/banco-horas/lancamentos') return resposta(res, 200, []);
      if (url.pathname === '/api/v1/admin/espelho-ponto') return resposta(res, 200, { totais: { minutosRealizados: 480, minutosPrevistos: 480, saldoOperacionalMinutos: 0, diasPendentes: 0 } });
      if (url.pathname === '/api/v1/admin/espelho-ponto/resumo') return resposta(res, 200, { colaboradores: [{ usuarioId: 7, nome: 'Ana', pendente: false, minutosRealizados: 480, minutosPrevistos: 480, saldoOperacionalMinutos: 0, diasPendentes: 0 }] });
      return resposta(res, 404, { message: 'not found' });
    }).listen(0, '127.0.0.1', () => resolve(apiServer.address().port));
  });
}

async function esperar(url, tentativas = 120) {
  for (let tentativa = 0; tentativa < tentativas; tentativa += 1) {
    try { if ((await fetch(url)).ok) return; } catch {}
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`Serviço indisponível: ${url}`);
}

async function iniciarChrome() {
  profile = await mkdtemp(join(tmpdir(), 'espelho-rh-ui-'));
  const chromeBin = process.env.CHROME_BIN || '/mnt/c/Program Files/Google/Chrome/Application/chrome.exe';
  const windowsProfile = execFileSync('wslpath', ['-w', profile], { encoding: 'utf8' }).trim();
  chrome = spawn(chromeBin, [`--headless=new`, `--remote-debugging-port=${chromePort}`, `--user-data-dir=${windowsProfile}`, '--no-first-run', '--no-default-browser-check', 'about:blank'], { stdio: 'ignore' });
  await esperar(`http://127.0.0.1:${chromePort}/json/version`);
  const target = await (await fetch(`http://127.0.0.1:${chromePort}/json/new?about:blank`, { method: 'PUT' })).json();
  cdp = await conectarCdp(target.webSocketDebuggerUrl);
  await cdp.comando('Page.enable');
  await cdp.comando('Runtime.enable');
  await cdp.comando('Page.addScriptToEvaluateOnNewDocument', { source: `localStorage.setItem('accessToken', 'teste'); localStorage.setItem('user', JSON.stringify({ id: 1, nome: 'Admin', email: 'admin@teste.local', role: 'ADMIN', restauranteId: 3 }));` });
  await cdp.comando('Page.navigate', { url: `http://127.0.0.1:${webPort}/admin/ponto` });
  await esperarDom('Ponto e banco de horas');
}

function conectarCdp(url) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(url);
    let proximoId = 0;
    const pendentes = new Map();
    socket.addEventListener('message', ({ data }) => {
      const mensagem = JSON.parse(data);
      if (mensagem.id) {
        const pendente = pendentes.get(mensagem.id);
        if (!pendente) return;
        pendentes.delete(mensagem.id);
        mensagem.error ? pendente.reject(new Error(mensagem.error.message)) : pendente.resolve(mensagem.result);
      }
    });
    socket.addEventListener('open', () => resolve({
      comando(method, params = {}) {
        return new Promise((resolveComando, rejectComando) => {
          const id = ++proximoId;
          pendentes.set(id, { resolve: resolveComando, reject: rejectComando });
          socket.send(JSON.stringify({ id, method, params }));
        });
      },
      fechar() { socket.close(); },
    }));
    socket.addEventListener('error', reject);
  });
}

async function avaliar(expression) {
  const result = await cdp.comando('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.text);
  return result.result.value;
}

async function esperarDom(texto, tentativas = 120) {
  for (let tentativa = 0; tentativa < tentativas; tentativa += 1) {
    try {
      if ((await avaliar('document.body.innerText')).includes(texto)) return;
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`Texto não renderizado: ${texto}; chamadas=${apiCalls.join(',')}`);
}

before(async () => {
  const apiPort = await iniciarApi();
  next = spawn('../../node_modules/.bin/next', ['dev', '--port', String(webPort)], {
    env: { ...process.env, NEXT_PUBLIC_API_URL: `http://127.0.0.1:${apiPort}/api` },
    stdio: 'ignore',
  });
  await esperar(`http://127.0.0.1:${webPort}/admin/ponto`);
  await iniciarChrome();
});

after(async () => {
  cdp?.fechar();
  chrome?.kill();
  next?.kill();
  await new Promise((resolve) => apiServer?.close(resolve));
  if (profile) await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
});

test('consulta espelho RH pela UI renderizada e mostra resultado', async () => {
  await avaliar(`(() => {
    const select = document.querySelector('#espelho-colaborador');
    const set = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set;
    set.call(select, '7');
    select.dispatchEvent(new Event('input', { bubbles: true }));
    select.dispatchEvent(new Event('change', { bubbles: true }));
    const competencia = document.querySelector('#espelho-competencia');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(competencia, '2026-11');
    competencia.dispatchEvent(new Event('input', { bubbles: true }));
    competencia.dispatchEvent(new Event('change', { bubbles: true }));
    [...document.querySelectorAll('button')].find((button) => button.textContent.includes('Consultar período')).click();
  })()`);
  await esperarDom('08:00');
  for (let tentativa = 0; tentativa < 120; tentativa += 1) {
    if (await avaliar(`Boolean([...document.querySelectorAll('button')].find((button) => button.textContent.includes('Ver espelho')))`)) break;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  await avaliar(`(() => { const button = [...document.querySelectorAll('button')].find((item) => item.textContent.includes('Ver espelho')); if (!button) throw new Error('Ver espelho ausente'); button.click(); })()`);
  await esperarDom('Espelho individual: realizado 08:00');
  assert.deepEqual(apiCalls.filter((url) => url.includes('/espelho-ponto')), [
    '/api/v1/admin/espelho-ponto?competencia=2026-11&usuarioId=7',
    '/api/v1/admin/espelho-ponto/resumo?competencia=2026-11',
  ]);
});

test('mostra erro quando a consulta real falha', async () => {
  falharEspelho = true;
  await avaliar(`(() => [...document.querySelectorAll('button')].find((button) => button.textContent.includes('Consultar período')).click())()`);
  await esperarDom('Não foi possível consultar o espelho do período.');
  assert.equal(await avaliar('document.body.innerText.includes("Não foi possível consultar o espelho do período.")'), true);
});
