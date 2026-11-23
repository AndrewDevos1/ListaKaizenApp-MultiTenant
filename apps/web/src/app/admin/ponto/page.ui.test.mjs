import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { realpath, readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { execFile } from 'node:child_process';

const execFileAsync = promisify(execFile);
const webDir = dirname(fileURLToPath(import.meta.url));
const appDir = resolve(webDir, '../../../..');
const repoDir = resolve(appDir, '../..');
const canonicalLauncher = '/mnt/c/Projetos/AROS-Skills-Library/scripts/browser-isolado.ps1';
const canonicalLauncherSha256 = 'c119b5a7b5eb2fa5d89dc9c493571f3082419c15e3284ddc588bab02f911933b';
const pwsh = '/mnt/c/Program Files/PowerShell/7/pwsh.exe';
const launcher = await realpath(canonicalLauncher);
assert.equal(launcher, canonicalLauncher);
assert.equal(createHash('sha256').update(await readFile(launcher)).digest('hex'), canonicalLauncherSha256);
const launcherWin = process.platform === 'linux' ? (await execFileAsync('wslpath', ['-w', launcher])).stdout.trim() : launcher;
const nextBin = resolve(repoDir, 'node_modules/next/dist/bin/next');
import { after, before, test } from 'node:test';

const webPort = 31000 + (process.pid % 1000);
const apiCalls = [];
let falharEspelho = false;
let apiServer;
let next;
let cdp;
let cftSession;
const lifecycle = [];

function resposta(res, status, body) {
  res.writeHead(status, { 'access-control-allow-origin': '*', 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
}

function iniciarApi() {
  return new Promise((resolve) => {
    apiServer = createServer((req, res) => {
      if (req.method === 'OPTIONS') {
        res.writeHead(204, { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'GET, POST, PATCH, DELETE, OPTIONS' });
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
      if (url.pathname === '/api/v1/admin/ponto/batidas' && req.method === 'GET') return resposta(res, 200, []);
      if (url.pathname === '/api/v1/admin/ponto/batidas' && req.method === 'POST') { let body = ''; req.on('data', (chunk) => { body += chunk; }); return req.on('end', () => resposta(res, 201, JSON.parse(body))); }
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

async function executarLauncher(operation, sessionId) {
  const args = ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', launcherWin, operation];
  if (sessionId) args.push('-SessionId', sessionId);
  const { stdout } = await execFileAsync(pwsh, args, { timeout: 90_000 });
  const result = JSON.parse(stdout.trim());
  if (operation === 'doctor') {
    assert.match(doctorPath(result.browserExecutable), /\\chrome-win64\\chrome\.exe$/i);
    assert.equal(result.chromeForTesting, true);
    assert.equal(result.personalBrowserAutomation, 'DENIED');
    lifecycle.push('doctor');
  } else {
    assert.equal(result.browserIsolation, 'PASS');
    lifecycle.push(`${operation}:${result.state}`);
  }
  return result;
}

function doctorPath(path) {
  return String(path).replaceAll('/', '\\');
}

async function windowsProbe(script) {
  return execFileAsync(pwsh, ['-NoProfile', '-Command', script], { timeout: 30_000 });
}

async function assertStopped(session) {
  const errors = [];
  const verify = async (check) => { try { await check(); } catch (error) { errors.push(error); } };
  await verify(async () => {
    const pidAlive = await windowsProbe(`if (Get-Process -Id ${session.pid} -ErrorAction SilentlyContinue) { 'ALIVE'; exit 1 }; 'ABSENT'`);
    assert.equal(pidAlive.stdout.trim(), 'ABSENT');
  });
  await verify(async () => {
    const listener = await windowsProbe(`if (Get-NetTCPConnection -LocalPort ${session.cdpPort} -ErrorAction SilentlyContinue | Where-Object { $_.State -eq 'Listen' }) { 'LISTENING'; exit 1 }; 'ABSENT'`);
    assert.equal(listener.stdout.trim(), 'ABSENT');
  });
  await verify(() => assert.rejects(executarLauncher('status', session.sessionId), /session|sessão|not found|não encontrada/i));
  if (errors.length) throw new AggregateError(errors, 'CFT teardown verification failed');
  lifecycle.push('status:ABSENT');
  lifecycle.push('teardown:PASS');
}

async function iniciarChrome() {
  const doctor = await executarLauncher('doctor');
  assert.equal(doctor.chromeForTesting, true);
  assert.equal(doctor.personalBrowserAutomation, 'DENIED');
  assert.match(doctorPath(doctor.browserExecutable), /\\chrome-win64\\chrome\.exe$/i);
  cftSession = await executarLauncher('start');
  assert.equal(cftSession.state, 'RUNNING');
  const status = await executarLauncher('status', cftSession.sessionId);
  assert.equal(status.cdpPort, cftSession.cdpPort);
  await esperar(`http://127.0.0.1:${cftSession.cdpPort}/json/version`);
  const target = await (await fetch(`http://127.0.0.1:${cftSession.cdpPort}/json/new?about:blank`, { method: 'PUT' })).json();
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
        if (mensagem.error) pendente.reject(new Error(mensagem.error.message));
        else pendente.resolve(mensagem.result);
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
      fechar() { if (socket.readyState < WebSocket.CLOSING) socket.close(); },
    }));
    socket.addEventListener('error', reject);
  });
}

async function avaliar(expression) {
  const result = await cdp.comando('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.text);
  return result.result.value;
}

async function elemento(selector, texto) {
  const textFilter = texto === undefined ? 'elements[0]' : `elements.find((item) => item.textContent.includes(${JSON.stringify(texto)}))`;
  return avaliar(`(() => {
    const elements = [...document.querySelectorAll(${JSON.stringify(selector)})];
    const element = ${textFilter};
    if (!element) return null;
    const rect = element.getBoundingClientRect();
    return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2, width: rect.width, height: rect.height };
  })()`);
}

async function clicar(selector, texto) {
  const box = await elemento(selector, texto);
  assert.ok(box && box.width > 0 && box.height > 0, `Elemento não encontrado: ${selector} ${texto ?? ''}`);
  await cdp.comando('Input.dispatchMouseEvent', { type: 'mousePressed', x: box.x, y: box.y, button: 'left', clickCount: 1 });
  await cdp.comando('Input.dispatchMouseEvent', { type: 'mouseReleased', x: box.x, y: box.y, button: 'left', clickCount: 1 });
}

async function tecla(key, code, windowsVirtualKeyCode, modifiers = 0) {
  await cdp.comando('Input.dispatchKeyEvent', { type: 'rawKeyDown', key, code, windowsVirtualKeyCode, nativeVirtualKeyCode: windowsVirtualKeyCode, modifiers });
  await cdp.comando('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode, nativeVirtualKeyCode: windowsVirtualKeyCode, modifiers });
}

async function digitar(texto) {
  for (const char of texto) {
    const keyCode = char.charCodeAt(0);
    const code = /[a-z]/i.test(char) ? `Key${char.toUpperCase()}` : `Digit${char}`;
    await cdp.comando('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: char, code, windowsVirtualKeyCode: keyCode, nativeVirtualKeyCode: keyCode });
    await cdp.comando('Input.dispatchKeyEvent', { type: 'char', text: char, key: char, windowsVirtualKeyCode: keyCode, nativeVirtualKeyCode: keyCode });
    await cdp.comando('Input.dispatchKeyEvent', { type: 'keyUp', key: char, code, windowsVirtualKeyCode: keyCode, nativeVirtualKeyCode: keyCode });
  }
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
  next = spawn(process.execPath, [nextBin, 'dev', '--port', String(webPort)], {
    cwd: appDir,
    env: { ...process.env, NEXT_PUBLIC_API_URL: `http://127.0.0.1:${apiPort}/api` },
    stdio: 'ignore',
  });
  await esperar(`http://127.0.0.1:${webPort}/admin/ponto`);
  await iniciarChrome();
});

after(async () => {
  const errors = [];
  const cleanup = async (action) => { try { await action(); } catch (error) { errors.push(error); } };
  if (cftSession) {
    await cleanup(async () => {
      const stopped = await executarLauncher('stop', cftSession.sessionId);
      assert.equal(stopped.state, 'STOPPED');
    });
    await cleanup(() => assertStopped(cftSession));
  }
  await cleanup(() => cdp?.fechar());
  await cleanup(() => { next?.kill(); });
  await cleanup(() => new Promise((resolve) => apiServer?.close(resolve) ?? resolve()));
  if (errors.length) throw new AggregateError(errors, 'CFT teardown failed');
  assert.deepEqual(lifecycle, ['doctor', 'start:RUNNING', 'status:RUNNING', 'stop:STOPPED', 'status:ABSENT', 'teardown:PASS']);
  console.log(`CFT_LIFECYCLE=${lifecycle.join(',')}; browserIsolation=PASS`);
});

test('consulta espelho RH pela UI renderizada e mostra resultado', async () => {
  apiCalls.length = 0;
  await clicar('#espelho-colaborador');
  await tecla('a', 'KeyA', 65);
  await tecla('Enter', 'Enter', 13);
  await clicar('#espelho-competencia');
  await cdp.comando('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Control', code: 'ControlLeft', windowsVirtualKeyCode: 17, nativeVirtualKeyCode: 17 });
  await tecla('a', 'KeyA', 65, 2);
  await cdp.comando('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Control', code: 'ControlLeft', windowsVirtualKeyCode: 17, nativeVirtualKeyCode: 17 });
  await tecla('Backspace', 'Backspace', 8);
  await digitar('11');
  await tecla('Tab', 'Tab', 9);
  await digitar('2026');
  await tecla('Tab', 'Tab', 9);
  assert.equal(await avaliar("document.querySelector('#espelho-competencia').value"), '2026-11');
  await esperarDom('08:00');
  apiCalls.length = 0;
  await clicar('button', 'Consultar período');
  for (let tentativa = 0; tentativa < 120; tentativa += 1) {
    if (await elemento('button', 'Ver espelho')) break;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  await clicar('button', 'Ver espelho');
  await esperarDom('Espelho individual: realizado 08:00');
  const espelhoCalls = apiCalls.filter((url) => url.includes('/espelho-ponto'));
  assert.ok(espelhoCalls.length >= 2);
  assert.ok(espelhoCalls.every((url) => [
    '/api/v1/admin/espelho-ponto?competencia=2026-11&usuarioId=7',
    '/api/v1/admin/espelho-ponto/resumo?competencia=2026-11',
  ].includes(url)), JSON.stringify(espelhoCalls));
});

test('mostra erro quando a consulta real falha', async () => {
  falharEspelho = true;
  await clicar('button', 'Consultar período');
  await esperarDom('Não foi possível consultar o espelho do período.');
  assert.equal(await avaliar('document.body.innerText.includes("Não foi possível consultar o espelho do período.")'), true);
});
