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
import { after, before, beforeEach, test } from 'node:test';

const webPort = 31000 + (process.pid % 1000);
const apiCalls = [];
let falharEspelho = false;
let falharBatidas = false;
let proximaBatida = 10;
let batidas = [];
let conflitarPatch = false;
let falharAtribuicao = false;
let falharExcecao = false;
const excecoes = [];
const excecaoMutacoes = [];
let escalas = [];
const atribuicoesModelo = [];
const mutacoes = [];
const logins = [];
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
      if (falharBatidas && url.pathname === '/api/v1/admin/ponto/batidas' && req.method === 'GET') return resposta(res, 500, { message: 'offline' });
      if (url.pathname === '/api/v1/auth/login' && req.method === 'POST') {
        let body = ''; req.on('data', (chunk) => { body += chunk; }); return req.on('end', () => {
          logins.push(JSON.parse(body));
          return resposta(res, 201, { accessToken: 'login-canonical-token', user: { id: 1, nome: 'Admin', email: 'admin@teste.local', role: 'ADMIN', restauranteId: 3 } });
        });
      }
      if (url.pathname === '/api/v1/auth/profile') return resposta(res, 200, { id: 1, nome: 'Admin', email: 'admin@teste.local', role: 'ADMIN', restauranteId: 3 });
      if (url.pathname === '/api/v1/admin/usuarios') return resposta(res, 200, [{ id: 7, nome: 'Ana', role: 'COLLABORATOR' }]);
      if (url.pathname === '/api/v1/admin/modelos-jornada' && req.method === 'GET') return resposta(res, 200, [{ id: 9, nome: 'Noturno', versao: 1, dias: [] }]);
      if (url.pathname === '/api/v1/admin/modelos-jornada/atribuicoes' && req.method === 'GET') return resposta(res, 200, []);
      if (url.pathname === '/api/v1/admin/modelos-jornada/atribuicoes' && req.method === 'POST') { let body = ''; req.on('data', (chunk) => { body += chunk; }); return req.on('end', () => { const payload = JSON.parse(body); atribuicoesModelo.push(payload); if (falharAtribuicao) return resposta(res, 500, { message: 'offline' }); return resposta(res, 201, []); }); }
      if (url.pathname === '/api/v1/admin/jornada-excecoes' && req.method === 'GET') return resposta(res, 200, excecoes);
      if (url.pathname === '/api/v1/admin/jornada-excecoes' && req.method === 'POST') { let body = ''; req.on('data', (chunk) => { body += chunk; }); return req.on('end', () => { const payload = JSON.parse(body); excecaoMutacoes.push(payload); if (falharExcecao) return resposta(res, 500, { message: 'offline' }); const row = { id: excecoes.length + 1, ...payload, entradaPrevista: payload.entradaPrevista ?? null, saidaPrevista: payload.saidaPrevista ?? null, canceladaEm: null, usuario: { nome: 'Ana' } }; excecoes.push(row); return resposta(res, 201, row); }); }
      if (url.pathname.startsWith('/api/v1/admin/jornada-excecoes/') && req.method === 'DELETE') { const row = excecoes.find((item) => item.id === Number(url.pathname.split('/').pop())); if (!row) return resposta(res, 404, { message: 'not found' }); row.canceladaEm = new Date().toISOString(); return resposta(res, 200, row); }
      if (url.pathname === '/api/v1/admin/escalas-trabalho' && req.method === 'GET') return resposta(res, 200, escalas);
      if (url.pathname.startsWith('/api/v1/admin/escalas-trabalho/') && req.method === 'DELETE') { const index = escalas.findIndex((item) => item.id === Number(url.pathname.split('/').pop())); if (index < 0) return resposta(res, 404, { message: 'not found' }); const [cancelada] = escalas.splice(index, 1); const anterior = escalas.find((item) => item.usuario.id === cancelada.usuario.id); if (anterior) anterior.vigenciaFim = null; return resposta(res, 200, { restaurada: true }); }
      if (url.pathname === '/api/v1/admin/banco-horas/lancamentos') return resposta(res, 200, []);
      if (url.pathname === '/api/v1/admin/espelho-ponto') return resposta(res, 200, { totais: { minutosRealizados: 480, minutosPrevistos: 480, saldoOperacionalMinutos: 0, diasPendentes: 0 } });
      if (url.pathname === '/api/v1/admin/espelho-ponto/resumo') return resposta(res, 200, { colaboradores: [{ usuarioId: 7, nome: 'Ana', pendente: false, minutosRealizados: 480, minutosPrevistos: 480, saldoOperacionalMinutos: 0, diasPendentes: 0 }] });
      if (url.pathname === '/api/v1/admin/ponto/batidas' && req.method === 'GET') return resposta(res, 200, batidas.filter((b) => b.usuarioId === Number(url.searchParams.get('usuarioId'))));
      if (url.pathname.startsWith('/api/v1/admin/ponto/batidas') && ['POST', 'PATCH', 'DELETE'].includes(req.method)) { let body = ''; req.on('data', (chunk) => { body += chunk; }); return req.on('end', () => { const payload = body ? JSON.parse(body) : {}; mutacoes.push({ method: req.method, path: url.pathname, payload }); if (req.method === 'POST') { const row = { id: proximaBatida++, versao: 1, ...payload }; batidas.push(row); return resposta(res, 201, row); } const id = Number(url.pathname.split('/').pop()), index = batidas.findIndex((b) => b.id === id); if (conflitarPatch && req.method === 'PATCH') { conflitarPatch = false; return resposta(res, 409, { message: 'conflito' }); } if (index < 0) return resposta(res, 404, { message: 'not found' }); if (req.method === 'PATCH') { batidas[index] = { ...batidas[index], ...payload, versao: batidas[index].versao + 1 }; return resposta(res, 200, batidas[index]); } batidas.splice(index, 1); return resposta(res, 200, { id }); }); }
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
  await cdp.comando('Input.dispatchMouseEvent', { type: 'mouseMoved', x: box.x, y: box.y, button: 'none' });
  await cdp.comando('Input.dispatchMouseEvent', { type: 'mousePressed', x: box.x, y: box.y, button: 'left', clickCount: 1 });
  await cdp.comando('Input.dispatchMouseEvent', { type: 'mouseReleased', x: box.x, y: box.y, button: 'left', clickCount: 1 });
}

async function no(selector) {
  await cdp.comando('DOM.enable');
  const { root } = await cdp.comando('DOM.getDocument');
  const node = await cdp.comando('DOM.querySelector', { nodeId: root.nodeId, selector });
  assert.ok(node.nodeId, `Elemento não encontrado: ${selector}`);
  return node.nodeId;
}

async function focar(selector) {
  await cdp.comando('DOM.focus', { nodeId: await no(selector) });
}

async function clicarReal(selector) {
  const nodeId = await no(selector);
  await cdp.comando('DOM.scrollIntoViewIfNeeded', { nodeId });
  const { model } = await cdp.comando('DOM.getBoxModel', { nodeId });
  const [x1, y1, x2, y2, x3, y3, x4, y4] = model.content;
  const x = (x1 + x2 + x3 + x4) / 4, y = (y1 + y2 + y3 + y4) / 4;
  await cdp.comando('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none', buttons: 0 });
  await cdp.comando('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', buttons: 1, clickCount: 1 });
  await cdp.comando('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', buttons: 0, clickCount: 1 });
}

async function esperarValor(selector, valor, tentativas = 100) {
  for (let tentativa = 0; tentativa < tentativas; tentativa += 1) {
    if (await avaliar(`document.querySelector(${JSON.stringify(selector)})?.value`) === valor) return;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(`Valor não selecionado: ${selector}=${valor}`);
}

async function selecionarOpcao(selector, valor) {
  await focar(selector);
  await tecla('ArrowDown', 'ArrowDown', 40);
  await esperarValor(selector, valor);
}

async function esperarHabilitado(selector, texto, tentativas = 100) {
  for (let tentativa = 0; tentativa < tentativas; tentativa += 1) {
    const habilitado = await avaliar(`(() => [...document.querySelectorAll(${JSON.stringify(selector)})].find((item) => item.textContent.includes(${JSON.stringify(texto)}))?.disabled === false)()`);
    if (habilitado) return;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(`Elemento não habilitado: ${selector} ${texto}`);
}

async function tecla(key, code, windowsVirtualKeyCode, modifiers = 0) {
  await cdp.comando('Input.dispatchKeyEvent', { type: 'keyDown', key, code, windowsVirtualKeyCode, nativeVirtualKeyCode: windowsVirtualKeyCode, modifiers });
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

async function preencher(selector, valor) {
  await clicar(selector); await cdp.comando('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Control', code: 'ControlLeft', windowsVirtualKeyCode: 17, nativeVirtualKeyCode: 17 }); await tecla('a', 'KeyA', 65, 2); await cdp.comando('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Control', code: 'ControlLeft', windowsVirtualKeyCode: 17, nativeVirtualKeyCode: 17 }); await tecla('Backspace', 'Backspace', 8); await digitar(valor); await tecla('Tab', 'Tab', 9);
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

beforeEach(async () => {
  falharEspelho = false; falharBatidas = false; batidas = []; mutacoes.length = 0; logins.length = 0; conflitarPatch = false; falharAtribuicao = false; falharExcecao = false; excecoes.length = 0; excecaoMutacoes.length = 0; escalas = []; atribuicoesModelo.length = 0;
  await cdp.comando('Page.navigate', { url: `http://127.0.0.1:${webPort}/admin/ponto` });
  await esperarDom('Ponto e banco de horas');
  for (let i = 0; i < 100 && await avaliar("document.querySelector('#excecao-colaborador')?.options.length") < 2; i++) await new Promise((r) => setTimeout(r, 50));
  assert.equal(await avaliar("document.querySelector('#excecao-colaborador')?.options.length"), 2);
});

test('agenda e atribuição iniciam amanhã em São Paulo', async () => {
  const partes = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
  const parte = (tipo) => partes.find((item) => item.type === tipo).value;
  const amanha = new Date(Date.UTC(Number(parte('year')), Number(parte('month')) - 1, Number(parte('day')) + 1)).toISOString().slice(0, 10);
  assert.deepEqual(await avaliar(`({ escala: document.querySelector('#escala-vigencia').value, atribuicao: [...document.querySelectorAll('input[type="date"]')].find((input) => input.closest('form')?.textContent.includes('Atribuir aos selecionados'))?.value })`), { escala: amanha, atribuicao: amanha });
});

test('CFT UI-only identifica username e o submete à API canônica simulada', async () => {
  await cdp.comando('Page.navigate', { url: `http://127.0.0.1:${webPort}/login` });
  await esperarDom('E-mail ou username');
  await new Promise((resolve) => setTimeout(resolve, 1500));
  assert.deepEqual(await avaliar(`(() => {
    const input = document.querySelector('#email');
    return { label: document.querySelector('label[for="email"]')?.textContent.trim(), type: input?.type, placeholder: input?.placeholder };
  })()`), { label: 'E-mail ou username', type: 'text', placeholder: 'seu@email.com ou username' });
  await preencher('#email', 'Ana_01');
  await preencher('#senha', 'Senha84');
  assert.deepEqual(await avaliar(`({ email: document.querySelector('#email').value, senha: document.querySelector('#senha').value })`), { email: 'Ana_01', senha: 'Senha84' });
  await clicar('button', 'Entrar');
  for (let tentativa = 0; tentativa < 50 && !logins.length; tentativa += 1) await new Promise((resolve) => setTimeout(resolve, 50));
  assert.deepEqual(logins, [{ email: 'Ana_01', senha: 'Senha84' }]);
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

test('CFT UI-only insere, corrige, recebe 409 e remove batida com mouse e teclado reais', async () => {
  batidas = []; mutacoes.length = 0;
  await selecionarOpcao('#espelho-colaborador', '7');
  assert.equal(await avaliar("document.querySelector('#espelho-colaborador').value"), '7');
  for (let i = 0; i < 120 && !await elemento('button', 'Inserir batida'); i++) await new Promise((r) => setTimeout(r, 100));
  await preencher('#correcao-motivo', 'Inserção auditável'); await clicar('button', 'Inserir batida');
  for (let i = 0; i < 50 && !mutacoes.length; i++) await new Promise((r) => setTimeout(r, 50));
  assert.ok(mutacoes.length, await avaliar('document.body.innerText'));
  assert.equal(mutacoes[0].method, 'POST'); assert.match(mutacoes[0].payload.registradoEm, /T08:00:00-03:00$/);
  await preencher('#correcao-motivo', 'Correção auditável'); await clicar('button', 'Corrigir');
  for (let i = 0; i < 50 && mutacoes.length < 2; i++) await new Promise((r) => setTimeout(r, 50));
  assert.equal(mutacoes[1].method, 'PATCH'); assert.match(mutacoes[1].payload.registradoEm, /T08:00:00-03:00$/);
  conflitarPatch = true; await clicar('button', 'Corrigir'); await esperarDom('Batida alterada por outra pessoa; consulte novamente.');
  await preencher('#correcao-motivo', 'Remoção auditável'); await clicar('button', 'Remover');
  for (let i = 0; i < 50 && mutacoes.length < 4; i++) await new Promise((r) => setTimeout(r, 50));
  assert.equal(mutacoes.at(-1).method, 'DELETE'); assert.equal(batidas.length, 0);
});

test('registra trabalho, reutiliza chave após falha, lista e cancela exceção', async () => {
  await selecionarOpcao('#excecao-colaborador', '7');
  falharExcecao = true; await clicar('#excecao-registrar');
  for (let i = 0; i < 50 && excecaoMutacoes.length < 1; i++) await new Promise((r) => setTimeout(r, 50));
  await esperarDom('Exceção recusada.');
  falharExcecao = false; await clicar('#excecao-registrar');
  for (let i = 0; i < 50 && excecaoMutacoes.length < 2; i++) await new Promise((r) => setTimeout(r, 50));
  assert.equal(excecaoMutacoes[0].chaveIdempotencia, excecaoMutacoes[1].chaveIdempotencia);
  await esperarDom('Trabalho 18:00–02:00');
  await clicar('button', 'Cancelar'); await esperarDom('Cancelada');
});

test('exceção mantém payload e estado da nova escala isolados', async () => {
  await avaliar(`(() => { const set = (selector, value) => { const input = document.querySelector(selector); Object.getOwnPropertyDescriptor(input instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype, 'value').set.call(input, value); input.dispatchEvent(new Event('input', { bubbles: true })); input.dispatchEvent(new Event('change', { bubbles: true })); }; set('#escala-colaborador', '7'); set('#escala-vigencia', '2027-06-10'); set('#escala-entrada', '08:00'); set('#escala-saida', '17:00'); set('#excecao-colaborador', '7'); set('#excecao-data', '2027-06-11'); set('#excecao-entrada', '10:00'); set('#excecao-saida', '16:00'); })()`);
  await new Promise((r) => setTimeout(r, 100));
  await clicarReal('#excecao-registrar');
  for (let i = 0; i < 50 && !excecaoMutacoes.length; i++) await new Promise((r) => setTimeout(r, 50));
  assert.deepEqual(excecaoMutacoes[0] && { usuarioId: excecaoMutacoes[0].usuarioId, data: excecaoMutacoes[0].data, entradaPrevista: excecaoMutacoes[0].entradaPrevista, saidaPrevista: excecaoMutacoes[0].saidaPrevista }, { usuarioId: 7, data: '2027-06-11', entradaPrevista: '10:00', saidaPrevista: '16:00' });
  assert.deepEqual(await avaliar(`({ usuario: document.querySelector('#escala-colaborador').value, data: document.querySelector('#escala-vigencia').value, entrada: document.querySelector('#escala-entrada').value, saida: document.querySelector('#escala-saida').value })`), { usuario: '7', data: '2027-06-10', entrada: '08:00', saida: '17:00' });
});

test('cancelamento de escala futura restaura a escala anterior na UI', async () => {
  escalas = [
    { id: 1, nome: 'Anterior', usuario: { id: 7, nome: 'Ana' }, vigenciaInicio: '2027-06-01', vigenciaFim: '2027-06-09' },
    { id: 2, nome: 'Futura', usuario: { id: 7, nome: 'Ana' }, vigenciaInicio: '2027-06-10', vigenciaFim: null },
  ];
  await cdp.comando('Page.navigate', { url: `http://127.0.0.1:${webPort}/admin/ponto` });
  await esperarDom('Futura');
  await avaliar(`(() => [...document.querySelectorAll('tbody tr')].find((row) => row.textContent.includes('Futura'))?.querySelector('button')?.click())()`);
  for (let i = 0; i < 100 && escalas.some((escala) => escala.id === 2); i++) await new Promise((r) => setTimeout(r, 50));
  await esperarDom('Escala futura cancelada; a escala anterior voltará a valer.');
  assert.deepEqual(escalas, [{ id: 1, nome: 'Anterior', usuario: { id: 7, nome: 'Ana' }, vigenciaInicio: '2027-06-01', vigenciaFim: null }]);
  assert.match(await avaliar(`(() => [...document.querySelectorAll('tbody tr')].find((row) => row.textContent.includes('Anterior'))?.textContent)()`), /Aberta/);
});

test('mostra erro quando a consulta real falha', async () => {
  falharEspelho = true;
  await clicar('button', 'Consultar período');
  await esperarDom('Não foi possível consultar o espelho do período.');
  assert.equal(await avaliar('document.body.innerText.includes("Não foi possível consultar o espelho do período.")'), true);
});

test('falha ao buscar batidas preserva o espelho anterior e mostra erro', async () => {
  await selecionarOpcao('#espelho-colaborador', '7');
  await esperarDom('Espelho individual: realizado 08:00');
  falharBatidas = true;
  await clicar('button', 'Consultar período');
  await esperarDom('Não foi possível consultar as batidas do período.');
  assert.equal(await avaliar('document.body.innerText.includes("Espelho individual: realizado 08:00")'), true);
});


test('atribuição pela UI reutiliza chave após erro e limpa após sucesso', async () => {
  const seletor = 'select[aria-label="Modelo de jornada"]';
  for (let i = 0; i < 100 && await avaliar(`document.querySelector(${JSON.stringify(seletor)})?.options.length`) < 2; i++) await new Promise((r) => setTimeout(r, 50));
  await selecionarOpcao(seletor, '9');
  assert.equal(await avaliar(`document.querySelector(${JSON.stringify(seletor)}).value`), '9');
  await focar('#modelo-user-7');
  await tecla(' ', 'Space', 32);
  for (let i = 0; i < 50 && !await avaliar('document.querySelector(\'#modelo-user-7\').checked'); i++) await new Promise((r) => setTimeout(r, 50));
  assert.equal(await avaliar('document.querySelector(\'#modelo-user-7\').checked'), true);
  await esperarHabilitado('button', 'Atribuir aos selecionados');
  const enviar = 'button.mt-2[type="submit"]';
  await focar(enviar);
  falharAtribuicao = true; await tecla(' ', 'Space', 32);
  for (let i = 0; i < 100 && atribuicoesModelo.length < 1; i++) await new Promise((r) => setTimeout(r, 50));
  assert.equal(atribuicoesModelo.length, 1);
  await esperarHabilitado('button', 'Atribuir aos selecionados');
  await focar(enviar);
  falharAtribuicao = false; await tecla(' ', 'Space', 32);
  for (let i = 0; i < 100 && atribuicoesModelo.length < 2; i++) await new Promise((r) => setTimeout(r, 50));
  assert.equal(atribuicoesModelo.length, 2);
  for (let i = 0; i < 100 && apiCalls.filter((url) => url === '/api/v1/admin/modelos-jornada/atribuicoes').length < 2; i++) await new Promise((r) => setTimeout(r, 50));
  assert.ok(apiCalls.filter((url) => url === '/api/v1/admin/modelos-jornada/atribuicoes').length >= 2);
  assert.equal(atribuicoesModelo[0].chaveIdempotencia, atribuicoesModelo[1].chaveIdempotencia);
  assert.match(atribuicoesModelo[0].chaveIdempotencia, /^[0-9a-f-]{36}$/i);
  await esperarHabilitado('button', 'Atribuir aos selecionados');
  await focar(enviar);
  await tecla(' ', 'Space', 32);
  for (let i = 0; i < 100 && atribuicoesModelo.length < 3; i++) await new Promise((r) => setTimeout(r, 50));
  assert.equal(atribuicoesModelo.length, 3);
  assert.notEqual(atribuicoesModelo[2].chaveIdempotencia, atribuicoesModelo[1].chaveIdempotencia);
});
