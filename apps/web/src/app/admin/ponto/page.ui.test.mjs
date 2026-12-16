import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { dirname, resolve, join, basename } from 'node:path';
import { access, constants, cp, mkdtemp, mkdir, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { once } from 'node:events';
import { spawn } from 'node:child_process';
import { chromium } from 'playwright-core';

const webDir = dirname(fileURLToPath(import.meta.url));
const appDir = resolve(webDir, '../../../..');
const repoDir = resolve(appDir, '../..');
const browserExecutable = process.env.CFT_BROWSER_EXECUTABLE
  ?? '/home/andrew_devos/.hermes/tools/chromium-1254/chrome-linux64/chrome';
await access(browserExecutable, constants.X_OK);
assert.match(browserExecutable, /(?:chromium-\d+\/chrome-linux64\/chrome|^\/usr\/bin\/google-chrome)$/);
const nextBin = resolve(repoDir, 'node_modules/next/dist/bin/next');
import { after, before, beforeEach, test } from 'node:test';

const webPort = 31000 + (process.pid % 1000);
const apiCalls = [];
let vinculo = null;
const vinculosSalvos = [];
let falharEspelho = false;
let espelhoSemReferencia = false;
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
const modelosCriados = [];
const mutacoes = [];
const logins = [];
let apiServer;
let next;
let browser;
let page;
let scratch;

function resposta(res, status, body) {
  res.writeHead(status, { 'access-control-allow-origin': '*', 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
}

const rotaDashboard = '/api/v1/admin/espelho-ponto/dashboard';
const agora = Date.parse('2026-12-14T20:45:00-03:00');
const funcionario = {
  usuarioId: 76, nome: 'Bia Alves', data: '2026-12-14', inicio: agora - 3600000, fim: agora + 3600000,
  entrada: agora - 3600000, desde: agora - 3600000, situacao: 'TRABALHANDO', alerta: null,
};
const quadro = { restauranteId: 3, agora, fuso: 'America/Sao_Paulo', pessoas: [funcionario,
  { ...funcionario, usuarioId: 77, nome: 'Lucas Lima', entrada: null, desde: null, situacao: 'ATRASADO', alerta: 'ATRASO' },
] };
let dashboard = res => resposta(res, 200, quadro);

function iniciarApi() {
  return new Promise((resolve) => {
    apiServer = createServer((req, res) => {
      if (req.method === 'OPTIONS') {
        res.writeHead(204, { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS' });
        return res.end();
      }
      const url = new URL(req.url, 'http://localhost');
      apiCalls.push(url.pathname + url.search);
      if (url.pathname === rotaDashboard) return dashboard(res, Number(url.searchParams.get('restauranteId')));
      if (falharEspelho && url.pathname.includes('/espelho-ponto')) return resposta(res, 500, { message: 'offline' });
      if (falharBatidas && url.pathname === '/api/v1/admin/ponto/batidas' && req.method === 'GET') return resposta(res, 500, { message: 'offline' });
      if (url.pathname === '/api/v1/auth/login' && req.method === 'POST') {
        let body = ''; req.on('data', (chunk) => { body += chunk; }); return req.on('end', () => {
          logins.push(JSON.parse(body));
          return resposta(res, 201, { accessToken: 'login-canonical-token', user: { id: 1, nome: 'Admin', email: 'admin@teste.local', role: 'ADMIN', restauranteId: 3 } });
        });
      }
      if (url.pathname === '/api/v1/auth/profile') return resposta(res, 200, { id: 1, nome: 'Admin', email: 'admin@teste.local', role: 'ADMIN', restauranteId: 3 });
      if (url.pathname === '/api/v1/admin/usuarios') {
        const nome = url.searchParams.get('restauranteId') === '4' ? 'Equipe vizinha' : 'Ana';
        return resposta(res, 200, [{ id: 7, nome, role: 'COLLABORATOR' }]);
      }
      if (url.pathname === '/api/v1/admin/modelos-jornada/9/versoes' && req.method === 'POST') { let body = ''; req.on('data', chunk => { body += chunk; }); return req.on('end', () => { const payload = { ...JSON.parse(body), versao: 2 }; modelosCriados.push(payload); return resposta(res, 201, { id: 10, ...payload }); }); }
      if (url.pathname === '/api/v1/admin/modelos-jornada' && req.method === 'GET') return resposta(res, 200, [{ id: 9, nome: 'Noturno', versao: 1, ativo: !modelosCriados.some(m => m.versao === 2), dias: [] }, ...modelosCriados.map((modelo, index) => ({ id: 10 + index, versao: 1, ...modelo }))]);
      if (url.pathname === '/api/v1/admin/modelos-jornada' && req.method === 'POST') { let body = ''; req.on('data', (chunk) => { body += chunk; }); return req.on('end', () => { const payload = JSON.parse(body); modelosCriados.push(payload); return resposta(res, 201, { id: 9 + modelosCriados.length, versao: 1, ...payload }); }); }
      if (url.pathname === '/api/v1/admin/modelos-jornada/atribuicoes' && req.method === 'GET') return resposta(res, 200, atribuicoesModelo.map((atribuicao, index) => ({ id: index + 1, modeloId: atribuicao.modeloId, modeloVersao: atribuicao.modeloId === 9 ? 1 : modelosCriados[atribuicao.modeloId - 10]?.versao ?? 1, vigenciaInicio: atribuicao.vigenciaInicio, vigenciaFim: atribuicao.vigenciaFim ?? null, usuario: { id: 7, nome: 'Ana' }, dias: [] })));
      if (url.pathname === '/api/v1/admin/modelos-jornada/atribuicoes' && req.method === 'POST') { let body = ''; req.on('data', (chunk) => { body += chunk; }); return req.on('end', () => { const payload = JSON.parse(body); atribuicoesModelo.push(payload); if (falharAtribuicao) return resposta(res, 500, { message: 'offline' }); return resposta(res, 201, []); }); }
      if (url.pathname === '/api/v1/admin/jornada-excecoes' && req.method === 'GET') return resposta(res, 200, excecoes);
      if (url.pathname === '/api/v1/admin/jornada-excecoes' && req.method === 'POST') { let body = ''; req.on('data', (chunk) => { body += chunk; }); return req.on('end', () => { const payload = JSON.parse(body); excecaoMutacoes.push(payload); if (falharExcecao) return resposta(res, 500, {}); const row = { id: excecoes.length + 1, ...payload, entradaPrevista: payload.entradaPrevista ?? null, saidaPrevista: payload.saidaPrevista ?? null, canceladaEm: null, usuario: { nome: 'Ana' } }; excecoes.push(row); return resposta(res, 201, row); }); }
      if (url.pathname.startsWith('/api/v1/admin/jornada-excecoes/') && req.method === 'DELETE') { const row = excecoes.find((item) => item.id === Number(url.pathname.split('/').pop())); if (!row) return resposta(res, 404, { message: 'not found' }); row.canceladaEm = new Date().toISOString(); return resposta(res, 200, row); }
      if (url.pathname === '/api/v1/admin/escalas-trabalho' && req.method === 'GET') return resposta(res, 200, escalas);
      if (url.pathname.startsWith('/api/v1/admin/escalas-trabalho/') && req.method === 'DELETE') { const index = escalas.findIndex((item) => item.id === Number(url.pathname.split('/').pop())); if (index < 0) return resposta(res, 404, { message: 'not found' }); const [cancelada] = escalas.splice(index, 1); const anterior = escalas.find((item) => item.usuario.id === cancelada.usuario.id); if (anterior) anterior.vigenciaFim = null; return resposta(res, 200, { restaurada: true }); }
      if (url.pathname === '/api/v1/admin/banco-horas/lancamentos') return resposta(res, 200, []);
      if (url.pathname === '/api/v1/admin/espelho-ponto/vinculo/7' && req.method === 'PUT') {
        let body = '';
        req.on('data', chunk => { body += chunk; });
        return req.on('end', () => {
          const payload = JSON.parse(body);
          vinculosSalvos.push(payload);
          vinculo = { ...payload, versao: payload.versao + 1 };
          resposta(res, 200, vinculo);
        });
      }
      if (url.pathname === '/api/v1/admin/espelho-ponto') return resposta(res, 200, { usuarioId: 7, vinculo, totais: { minutosRealizados: 480, minutosPrevistos: espelhoSemReferencia ? null : 480, saldoOperacionalMinutos: espelhoSemReferencia ? null : 0, diasPendentes: 0 } });
      if (url.pathname === '/api/v1/admin/espelho-ponto/resumo') return resposta(res, 200, { colaboradores: [{ usuarioId: 7, nome: 'Ana', pendente: false, minutosRealizados: 480, minutosPrevistos: espelhoSemReferencia ? null : 480, saldoOperacionalMinutos: espelhoSemReferencia ? null : 0, diasPendentes: 0 }] });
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

async function iniciarChrome() {
  browser = await chromium.launch({ executablePath: browserExecutable, headless: true });
  const context = await browser.newContext();
  page = await context.newPage();
  await page.addInitScript(() => {
    localStorage.setItem('accessToken', 'teste');
    localStorage.setItem('user', JSON.stringify({ id: 1, nome: 'Admin', email: 'admin@teste.local', role: 'ADMIN', restauranteId: 3 }));
  });
  await page.goto(`http://127.0.0.1:${webPort}/admin/ponto`);
  await esperarDom('Ponto e banco de horas');
}

async function avaliar(expression) {
  return page.evaluate(expression);
}

function localizar(selector, texto) {
  const locator = page.locator(selector);
  return texto === undefined ? locator.first() : locator.filter({ hasText: texto }).first();
}

async function elemento(selector, texto) {
  return localizar(selector, texto).boundingBox();
}

async function clicar(selector, texto) {
  await localizar(selector, texto).click();
}

async function focar(selector) {
  await page.locator(selector).focus();
}

async function clicarReal(selector) {
  await page.locator(selector).click();
}

async function esperarValor(selector, valor) {
  await page.locator(selector).waitFor({ state: 'visible' });
  assert.equal(await page.locator(selector).inputValue(), valor);
}

async function selecionarOpcao(selector, valor) {
  await page.locator(selector).selectOption(valor);
  await esperarValor(selector, valor);
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
}

async function esperarHabilitado(selector, texto, tentativas = 100) {
  for (let tentativa = 0; tentativa < tentativas; tentativa += 1) {
    const habilitado = await avaliar(`(() => [...document.querySelectorAll(${JSON.stringify(selector)})].find((item) => item.textContent.includes(${JSON.stringify(texto)}))?.disabled === false)()`);
    if (habilitado) return;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(`Elemento não habilitado: ${selector} ${texto}`);
}

async function tecla(key) {
  await page.keyboard.press(key === ' ' ? 'Space' : key);
}

async function digitar(texto) {
  await page.keyboard.type(texto);
}

async function preencher(selector, valor) {
  await page.locator(selector).fill(valor);
  await page.locator(selector).press('Tab');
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
  scratch = await mkdtemp(join(tmpdir(), 'admin-ponto-ui-'));
  const isolatedApp = join(scratch, 'apps/web');
  await mkdir(join(scratch, 'apps'), { recursive: true });
  await cp(appDir, isolatedApp, { recursive: true, filter: source => !basename(source).startsWith('.next') && basename(source) !== 'node_modules' });
  await symlink(join(repoDir, 'node_modules'), join(scratch, 'node_modules'));
  await symlink(join(repoDir, 'packages'), join(scratch, 'packages'));
  next = spawn(process.execPath, [nextBin, 'dev', '--port', String(webPort)], {
    cwd: isolatedApp,
    env: { ...process.env, NODE_ENV: 'development', NEXT_PUBLIC_API_URL: `http://127.0.0.1:${apiPort}/api` },
    stdio: 'ignore',
  });
  await esperar(`http://127.0.0.1:${webPort}/admin/ponto`);
  await iniciarChrome();
});

after(async () => {
  await browser?.close();
  if (next && next.exitCode === null) { const exited = once(next, 'exit'); next.kill(); await exited; }
  await new Promise((resolve) => apiServer?.close(resolve) ?? resolve());
  if (scratch) await rm(scratch, { recursive: true, force: true });
});

beforeEach(async () => {
  dashboard = res => resposta(res, 200, quadro);
  vinculo = null; vinculosSalvos.length = 0;
  falharEspelho = false; espelhoSemReferencia = false; falharBatidas = false; batidas = []; mutacoes.length = 0; logins.length = 0; conflitarPatch = false; falharAtribuicao = false; falharExcecao = false; excecoes.length = 0; excecaoMutacoes.length = 0; escalas = []; atribuicoesModelo.length = 0; modelosCriados.length = 0;
  await page.goto(`http://127.0.0.1:${webPort}/admin/ponto`);
  await page.waitForLoadState('networkidle');
  await esperarDom('Ponto e banco de horas');
  for (let i = 0; i < 100 && (await avaliar("document.querySelector('#espelho-colaborador')?.options.length") ?? 0) < 2; i++) await new Promise((r) => setTimeout(r, 50));
  assert.equal(await avaliar("document.querySelector('#espelho-colaborador')?.options.length"), 2);
});

test('navega pelas áreas e mantém escala legada fora do fluxo primário', async () => {
  assert.deepEqual(await page.locator('nav[aria-label="Áreas do ponto"] a').allTextContents(), ['Dashboard', 'Jornadas e atribuições', 'Calendário', 'Espelho', 'Banco de horas', 'Folgas']);
  assert.equal(await page.getByText('Nova escala de trabalho').count(), 0);
  await clicar('a', 'Jornadas e atribuições');
  await esperarDom('Criar jornada');
  assert.equal(await page.getByText('Histórico de escalas legadas').count(), 1);
});

test('cria versão sem reescrever histórico e agenda substituição explícita', async () => {
  const anterior = { modeloId: 9, vigenciaInicio: '2026-01-01', vigenciaFim: '2026-12-31' };
  atribuicoesModelo.push({ ...anterior });
  await selecionarOpcao('[aria-label="Versionar modelo"]', '9');
  await preencher('[aria-label="Nome do modelo"]', 'Noturno revisado');
  await clicar('button', 'Criar nova versão');
  await esperarDom('Nova versão criada; atribuições anteriores preservadas.');
  assert.equal(modelosCriados[0].versao, 2);
  assert.equal(modelosCriados[0].nome, 'Noturno revisado');
  await clicarReal('#modelo-user-7');
  assert.equal(await page.locator('#substituir-vigente').count(), 0);
  await clicar('button', 'Atribuir aos selecionados');
  await esperarDom('Modelo atribuído ao lote selecionado.');
  assert.equal(atribuicoesModelo[1].substituirVigente, true);
  assert.equal(atribuicoesModelo[1].modeloId, 10);
  assert.deepEqual(atribuicoesModelo[0], anterior);
  await page.reload();
  await esperarDom('Noturno revisado v2');
  await esperarDom('Noturno revisado');
  assert.match(await page.locator('#jornadas').innerText(), /Noturno\s+v1/);
  assert.deepEqual(atribuicoesModelo[0], anterior);
  assert.equal(await page.locator('[aria-label="Modelo de jornada"] option[value="9"]').count(), 0);
});

test('cria jornada, atribui e recarrega dados persistidos pela API', async () => {
  await clicar('a', 'Jornadas e atribuições');
  await preencher('[aria-label="Nome do modelo"]', 'Jornada teste');
  await clicar('button', 'Criar jornada');
  for (let i = 0; i < 50 && modelosCriados.length < 1; i++) await new Promise((r) => setTimeout(r, 50));
  await selecionarOpcao('select[aria-label="Modelo de jornada"]', '10');
  await clicarReal('#modelo-user-7');
  await clicar('button', 'Atribuir aos selecionados');
  for (let i = 0; i < 50 && atribuicoesModelo.length < 1; i++) await new Promise((r) => setTimeout(r, 50));
  await page.reload();
  await clicar('a', 'Jornadas e atribuições');
  await esperarDom('Jornada teste v1');
  await esperarDom('Ana');
  assert.match(await page.locator('#jornadas').innerText(), /Jornada teste\s+v1/);
});

test('cria modelos com payload exato por modalidade e valida faixa flexível', async () => {
  const modo = '#modelo-modalidade-intervalo';
  await selecionarOpcao(modo, 'SEM_INTERVALO');
  assert.equal(await page.locator('#modelo-intervalo-inicio').count(), 0);
  assert.equal(await page.locator('#modelo-intervalo-minimo').count(), 0);
  await clicar('button', 'Criar jornada');
  for (let i = 0; i < 50 && modelosCriados.length < 1; i++) await new Promise((r) => setTimeout(r, 50));
  assert.deepEqual(modelosCriados[0].dias.find(d => d.diaSemana === 1), { diaSemana: 1, trabalha: true, entradaPrevista: '18:00', saidaPrevista: '02:00', modalidadeIntervalo: 'SEM_INTERVALO' });

  await selecionarOpcao(modo, 'HORARIO_PLANEJADO');
  assert.equal(await page.locator('#modelo-intervalo-inicio').count(), 1);
  assert.equal(await page.locator('#modelo-intervalo-minimo').count(), 0);
  await preencher('#modelo-intervalo-inicio', '22:00'); await preencher('#modelo-intervalo-fim', '22:30');
  await clicar('button', 'Criar jornada');
  for (let i = 0; i < 50 && modelosCriados.length < 2; i++) await new Promise((r) => setTimeout(r, 50));
  assert.deepEqual(modelosCriados[1].dias.find(d => d.diaSemana === 1), { diaSemana: 1, trabalha: true, entradaPrevista: '18:00', saidaPrevista: '02:00', modalidadeIntervalo: 'HORARIO_PLANEJADO', intervaloInicio: '22:00', intervaloFim: '22:30' });

  await selecionarOpcao(modo, 'DURACAO_FLEXIVEL');
  assert.equal(await page.locator('#modelo-intervalo-inicio').count(), 0);
  assert.equal(await page.locator('#modelo-intervalo-minimo').count(), 1);
  await preencher('#modelo-intervalo-minimo', '60'); await preencher('#modelo-intervalo-referencia', '45'); await preencher('#modelo-intervalo-maximo', '30');
  await clicar('button', 'Criar jornada'); await esperarDom('Informe durações com mínimo ≤ referência ≤ máximo.');
  assert.equal(modelosCriados.length, 2);
  await preencher('#modelo-intervalo-minimo', '30'); await preencher('#modelo-intervalo-referencia', '45'); await preencher('#modelo-intervalo-maximo', '60');
  await clicar('button', 'Criar jornada');
  for (let i = 0; i < 50 && modelosCriados.length < 3; i++) await new Promise((r) => setTimeout(r, 50));
  assert.deepEqual(modelosCriados[2].dias.find(d => d.diaSemana === 1), { diaSemana: 1, trabalha: true, entradaPrevista: '18:00', saidaPrevista: '02:00', modalidadeIntervalo: 'DURACAO_FLEXIVEL', intervaloMinimoMinutos: 30, intervaloReferenciaMinutos: 45, intervaloMaximoMinutos: 60 });
});

test('imediata substitui vigente hoje sem checkbox e preserva registros', async () => {
  const partes = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
  const parte = (tipo) => partes.find((item) => item.type === tipo).value;
  const hoje = `${parte('year')}-${parte('month')}-${parte('day')}`;
  atribuicoesModelo.push({ modeloId: 9, vigenciaInicio: '2020-01-01', vigenciaFim: null });
  await page.reload(); await esperarDom('Noturno');
  assert.equal(await page.locator('#atribuicao-imediata').isChecked(), true);
  assert.equal(await page.locator('#atribuicao-inicio').count(), 0);
  assert.equal(await page.locator('#substituir-vigente').count(), 0);
  assert.match(await page.locator('#jornadas').innerText(), /batidas.*histórico/is);
  await clicarReal('#modelo-user-7');
  await selecionarOpcao('select[aria-label="Modelo de jornada"]', '9');
  await clicar('button', 'Atribuir aos selecionados');
  for (let i = 0; i < 50 && atribuicoesModelo.length < 2; i++) await new Promise((r) => setTimeout(r, 50));
  assert.equal(atribuicoesModelo[1].vigenciaInicio, hoje);
  assert.equal(atribuicoesModelo[1].substituirVigente, true);
});

test('programada inicia amanhã, rejeita hoje e alternar modos limpa confirmação e fim', async () => {
  const partes = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
  const parte = (tipo) => partes.find((item) => item.type === tipo).value;
  const hoje = `${parte('year')}-${parte('month')}-${parte('day')}`;
  const amanha = new Date(Date.UTC(Number(parte('year')), Number(parte('month')) - 1, Number(parte('day')) + 1)).toISOString().slice(0, 10);
  await clicarReal('#modelo-user-7');
  await selecionarOpcao('select[aria-label="Modelo de jornada"]', '9');
  await clicarReal('#atribuicao-programada');
  assert.equal(await page.locator('#atribuicao-inicio').inputValue(), amanha);
  assert.equal(await page.locator('#atribuicao-inicio').getAttribute('min'), amanha);
  await preencher('#atribuicao-inicio', hoje);
  await page.locator('#atribuicao-inicio').evaluate((input) => { input.form.noValidate = true; input.form.requestSubmit(); });
  await esperarDom('A data da atribuição programada deve ser posterior a hoje.');
  assert.equal(atribuicoesModelo.length, 0);
  await preencher('#atribuicao-inicio', '2027-06-10');
  await page.locator('#jornadas input[type="date"]').nth(1).fill('2027-12-31');
  await clicarReal('#substituir-vigente');
  await clicarReal('#atribuicao-imediata');
  await clicarReal('#atribuicao-programada');
  assert.equal(await page.locator('#substituir-vigente').isChecked(), false);
  assert.equal(await page.locator('#jornadas input[type="date"]').nth(1).inputValue(), '');
});

test('apresenta atribuições por nome, versão, jornada e situação', async () => {
  atribuicoesModelo.push(
    { modeloId: 9, vigenciaInicio: '2020-01-01', vigenciaFim: '2020-01-02' },
    { modeloId: 9, vigenciaInicio: '2099-01-01', vigenciaFim: null },
  );
  await page.reload();
  await esperarDom('Noturno');
  const jornadas = await page.locator('#jornadas').innerText();
  assert.match(jornadas, /Ana.*Noturno.*v1.*Encerrada/s);
  assert.match(jornadas, /Ana.*Noturno.*v1.*Programada/s);
  assert.match(jornadas, /Horários/);
  assert.match(jornadas, /Intervalo/);
  assert.doesNotMatch(jornadas, /Modelo #9/);
  assert.match(await page.locator('label[for="modelo-user-7"]').innerText(), /Ana.*Programada/);
});

test('CFT UI-only identifica username e o submete à API canônica simulada', async () => {
  await page.goto(`http://127.0.0.1:${webPort}/login`);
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
  await selecionarOpcao('#espelho-colaborador', '7');
  await preencher('#espelho-competencia', '2026-11');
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
  const espelhoCalls = apiCalls.filter(url => url.includes('/espelho-ponto') && !url.startsWith(rotaDashboard));
  assert.ok(espelhoCalls.length >= 2);
  assert.ok(espelhoCalls.every((url) => [
    '/api/v1/admin/espelho-ponto?competencia=2026-11&usuarioId=7',
    '/api/v1/admin/espelho-ponto/resumo?competencia=2026-11',
  ].includes(url)), JSON.stringify(espelhoCalls));
});

test('espelho sem referência preserva realizado e não inventa previsto ou saldo', async () => {
  espelhoSemReferencia = true;
  await page.goto(`http://127.0.0.1:${webPort}/admin/ponto`);
  await esperarDom('Ponto e banco de horas');
  await selecionarOpcao('#espelho-colaborador', '7');
  await esperarDom('Espelho individual: realizado 08:00');
  const texto = await avaliar('document.body.innerText');
  assert.match(texto, /realizado 08:00, previsto Sem referência, saldo Não apurável/);
  const linha = await avaliar(`(() => [...document.querySelectorAll('tbody tr')].find((item) => item.textContent.includes('Ana'))?.textContent)()`);
  assert.match(linha, /Ana\s*08:00\s*Sem referência\s*Não apurável/);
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

test('jornada mantém data e nome isolados do banco', async () => {
  await preencher('[aria-label="Nome do modelo"]', 'Jornada isolada');
  const datas = page.locator('#jornadas input[type="date"]');
  await datas.first().fill('2027-06-10');
  await preencher('#ajuste-data', '2027-06-11');
  assert.equal(await page.locator('[aria-label="Nome do modelo"]').inputValue(), 'Jornada isolada');
  assert.equal(await datas.first().inputValue(), '2027-06-10');
  assert.equal(await page.locator('#ajuste-data').inputValue(), '2027-06-11');
});

test('cancelamento de escala futura restaura a escala anterior na UI', async () => {
  escalas = [
    { id: 1, nome: 'Anterior', usuario: { id: 7, nome: 'Ana' }, vigenciaInicio: '2027-06-01', vigenciaFim: '2027-06-09' },
    { id: 2, nome: 'Futura', usuario: { id: 7, nome: 'Ana' }, vigenciaInicio: '2027-06-10', vigenciaFim: null },
  ];
  await page.goto(`http://127.0.0.1:${webPort}/admin/ponto`);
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

test('recalcula jornada e nova versão localmente e retira o total incompleto', async () => {
  const previa = page.locator('#previa-jornada');
  const antes = apiCalls.length;
  await preencher('#modelo-entrada', '17:45');
  await preencher('#modelo-saida', '01:00');
  assert.match(await previa.innerText(), /36h15 por semana[\s\S]+5 dias × 7h15 por dia · Saída no dia seguinte/);
  await clicarReal('#modelo-dia-5');
  assert.match(await previa.innerText(), /29h00/);
  await clicarReal('#modelo-dia-5');
  await clicarReal('#modelo-dia-6');
  assert.match(await previa.innerText(), /43h30/);
  await clicarReal('#modelo-dia-6');
  await selecionarOpcao('[aria-label="Versionar modelo"]', '9');
  await selecionarOpcao('#modelo-modalidade-intervalo', 'HORARIO_PLANEJADO');
  await preencher('#modelo-intervalo-inicio', '23:45');
  assert.doesNotMatch(await previa.innerText(), /36h15/);
  await preencher('#modelo-intervalo-fim', '00:15');
  assert.match(await previa.innerText(), /33h45 por semana[\s\S]+Turno bruto de 7h15/);
  await selecionarOpcao('#modelo-modalidade-intervalo', 'DURACAO_FLEXIVEL');
  for (const [campo, valor] of [['minimo', '15'], ['referencia', '30'], ['maximo', '45']]) {
    await preencher('#modelo-intervalo-' + campo, valor);
  }
  assert.match(await previa.innerText(), /Estimativa semanal de 33h45/);
  await preencher('#modelo-intervalo-referencia', '');
  assert.doesNotMatch(await previa.innerText(), /33h45/);
  await preencher('#modelo-intervalo-referencia', '30');
  assert.match(await previa.innerText(), /33h45/);
  await selecionarOpcao('#modelo-modalidade-intervalo', 'SEM_INTERVALO');
  for (const dia of [1, 2, 3, 4, 5]) await clicarReal('#modelo-dia-' + dia);
  assert.equal(await previa.innerText(), 'Selecione pelo menos um dia');
  await clicarReal('#modelo-dia-0');
  assert.match(await previa.innerText(), /7h15 por semana/);
  assert.deepEqual(apiCalls.slice(antes), []);
  assert.equal(modelosCriados.length, 0);
});

test('edita as datas do colaborador selecionado, valida a ordem e recarrega o vínculo', async () => {
  await selecionarOpcao('#espelho-colaborador', '7');
  await preencher('#vinculo-admissao', '2026-12-16');
  await preencher('#vinculo-encerramento', '2026-12-15');
  const botao = page.getByRole('button', { name: 'Salvar vínculo' });
  assert.equal(await botao.isDisabled(), true);
  await preencher('#vinculo-encerramento', '');
  await botao.click();
  await esperarDom('Vínculo salvo.');
  await page.waitForFunction(() => document.querySelector('#vinculo-admissao')?.value === '2026-12-16');
  assert.deepEqual(vinculosSalvos, [{ admissao: '2026-12-16', encerramento: null, versao: 0 }]);
  await preencher('#vinculo-encerramento', '2026-12-18');
  await Promise.all([page.waitForResponse(r => r.url().includes('/espelho-ponto/resumo?')), botao.click()]);
  assert.deepEqual(vinculosSalvos[1], { admissao: '2026-12-16', encerramento: '2026-12-18', versao: 1 });
  await selecionarOpcao('#espelho-colaborador', '');
  assert.equal(await page.locator('#vinculo-admissao').count(), 0);
});

for (const width of [1365, 375]) {
  test(`folga compensatória no banco e na gestão em ${width}px com API simulada`, async () => {
    const colaborador = { id: 7, nome: 'Ana', role: 'COLLABORATOR', restauranteId: 3, modulos: { moduloPonto: true } };
    const turno = { data: '2026-11-30', entrada: '17:45', saida: '01:00', intervaloMinutos: 30, cargaMinutos: 405 };
    const assinatura = 'a'.repeat(64);
    const origem = `http://127.0.0.1:${webPort}`;
    const tamanho = { width, height: 850 };
    const contexto = await browser.newContext({ viewport: tamanho });
    await contexto.addInitScript(u => {
      localStorage.setItem('accessToken', 'teste-colaborador');
      localStorage.setItem('user', JSON.stringify(u));
    }, colaborador);
    const banco = await contexto.newPage();
    let habilitada = false, situacao = null;
    const mutacoes = [];
    const apiFolgas = async route => {
      const req = route.request();
      const { pathname, searchParams } = new URL(req.url());
      const path = pathname.split('/folgas')[1];
      const json = (body, status = 200) => route.fulfill({ status, json: body, headers: { 'access-control-allow-origin': '*' } });
      if (req.method() === 'OPTIONS') return route.continue();
      if (req.method() !== 'GET') mutacoes.push([path, req.postDataJSON()]);
      if (path === '/configuracao') habilitada = req.postDataJSON().habilitada;
      if (req.method() === 'POST') situacao = 'PENDENTE';
      if (path === '/8/aprovar') situacao = 'APROVADA';
      if (path === '/8/estornar') situacao = 'CANCELADA';
      const reservado = situacao === 'APROVADA' ? 405 : 0;
      const apurado = situacao === 'EFETIVADA' ? 75 : 480;
      const saldo = { apurado, reservado, disponivel: apurado - reservado };
      if (path.endsWith('/previa')) {
        if (path === '/previa' && searchParams.get('data') !== turno.data) return json({ message: 'Confira a data' }, 409);
        return json({ ...turno, assinatura, saldo, depois: 75 });
      }
      const pedidos = situacao ? [{ ...turno, usuario: colaborador, id: 8, situacao, estornoId: situacao === 'CANCELADA' ? 10 : null }] : [];
      return json({ hoje: '2026-11-29', habilitada, pedidos, saldo: pathname.includes('collaborator') ? saldo : undefined });
    };
    const rotas = '**/api/v1/*/folgas**';
    const botao = (p, name) => p.locator('#folgas').getByRole('button', { name, exact: true });
    const conferirLargura = async p => {
      assert.ok(await p.locator('#folgas').evaluate(el => el.scrollWidth <= el.clientWidth + 1 && el.getBoundingClientRect().right <= innerWidth + 1));
    };
    const anterior = page.viewportSize();
    try {
      await page.setViewportSize(tamanho);
      await page.route(rotas, apiFolgas);
      await banco.route(rotas, apiFolgas);
      await banco.route('**/api/v1/auth/profile**', r => r.request().method() === 'OPTIONS' ? r.continue() : r.fulfill({ json: colaborador }));
      await banco.route('**/api/v1/collaborator/banco-horas**', r => r.request().method() === 'OPTIONS' ? r.continue() : r.fulfill({
        json: {
          lancamentos: situacao === 'CANCELADA' ? [
            { id: 9, dataReferencia: turno.data, tipo: 'FOLGA_COMPENSATORIA', minutosDelta: -405, motivo: 'Uso de horas' },
            { id: 10, dataReferencia: turno.data, tipo: 'FOLGA_COMPENSATORIA', minutosDelta: 405, motivo: 'Crédito do estorno' },
          ] : [],
          minutosTotalLancado: 0, minutosMes: 0, semanas: [],
        },
      }));
      await page.reload();
      await page.locator('#habilitar-folgas').click();
      await page.locator('#habilitar-folgas:checked').waitFor();
      await page.getByText('Configuração salva.').waitFor();
      await banco.goto(origem + '/collaborator/banco-horas');
      await banco.locator('#data-folga').fill(turno.data);
      await botao(banco, 'Conferir turno').click();
      await banco.getByText(/após aprovação/).waitFor();
      assert.match(await banco.locator('#folgas').innerText(), /17:45.*01:00.*30 min.*06h45[\s\S]*08h00.*01h15/);
      await conferirLargura(banco);
      await botao(banco, 'Solicitar folga').click();
      await botao(banco, 'Retirar pedido').waitFor();
      await botao(page, 'Atualizar pedidos').click();
      await botao(page, 'Analisar').click();
      await page.getByText(/Após a reserva/).waitFor();
      await conferirLargura(page);
      await botao(page, 'Aprovar e reservar 06h45').click();
      await botao(page, 'Cancelar folga').waitFor();
      await botao(banco, 'Atualizar pedidos').click();
      await banco.getByText('Aprovada · horas reservadas').waitFor();
      assert.match(await banco.locator('#folgas').innerText(), /08h00[\s\S]*06h45[\s\S]*01h15/);
      situacao = 'EFETIVADA';
      await botao(page, 'Atualizar pedidos').click();
      await page.locator('#folgas summary').click();
      await botao(page, 'Estornar').click();
      assert.equal(await botao(page, 'Confirmar estorno').isDisabled(), true);
      await page.getByLabel('Motivo do estorno').fill('Troca por folga comum');
      await botao(page, 'Confirmar estorno').click();
      await page.getByText('Estornada', { exact: true }).waitFor();
      await botao(banco, 'Atualizar pedidos').click();
      await banco.getByText('Crédito do estorno', { exact: true }).waitFor();
      await banco.locator('#folgas summary').waitFor();
      assert.match(await banco.locator('#folgas').innerText(), /08h00[\s\S]*00h00[\s\S]*08h00/);
      assert.equal(await banco.locator('tbody tr').count(), 2);
      assert.deepEqual(mutacoes, [
        ['/configuracao', { habilitada: true }], ['', { data: turno.data, assinatura }],
        ['/8/aprovar', {}], ['/8/estornar', { motivo: 'Troca por folga comum' }],
      ]);
    } finally {
      await contexto.close();
      await page.unroute(rotas, apiFolgas);
      await page.setViewportSize(anterior);
    }
  });
}

test('dashboard combina filtro e busca, localiza o alerta por teclado e preserva navegação', async () => {
  const painel = page.locator('#visao-geral');
  const trabalhando = painel.getByRole('button', { name: /Trabalhando/ });
  await trabalhando.click();
  assert.equal(await trabalhando.getAttribute('aria-pressed'), 'true');
  await painel.getByLabel('Buscar nome').fill('lúcas');
  await painel.getByText('Nenhuma pessoa corresponde aos filtros.').waitFor();
  assert.equal(await painel.locator('button[aria-pressed] strong').first().textContent(), '2');
  await painel.locator('aside button').press('Enter');
  await painel.locator('#turno-77:focus').waitFor();
  assert.equal(await trabalhando.getAttribute('aria-pressed'), 'false');
  assert.equal(await painel.getByLabel('Buscar nome').inputValue(), '');
  assert.deepEqual(await painel.locator('nav a').evaluateAll(links => links.map(a => a.getAttribute('href'))),
    ['#visao-geral', '#jornadas', '/admin/calendario-equipe', '#espelho', '#banco', '#folgas']);
  for (const hash of ['espelho', 'banco', 'jornadas', 'visao-geral']) {
    await painel.locator(`a[href="#${hash}"]`).click();
    await painel.locator(`a[href="#${hash}"][aria-current]`).waitFor();
    assert.equal(new URL(page.url()).hash, '#' + hash);
  }
});

test('a sincronização de 15 s conserva foco, filtro, busca e formulário em edição', async () => {
  const painel = page.locator('#visao-geral');
  await painel.getByRole('button', { name: /Trabalhando/ }).click();
  await painel.getByLabel('Buscar nome').fill('bia');
  const campo = page.getByLabel('Nome do modelo', { exact: true });
  await campo.fill('Turno em edição');
  dashboard = res => resposta(res, 200, { ...quadro, pessoas: [{ ...funcionario, nome: 'Bia Silva' }] });
  await painel.getByText('Bia Silva').waitFor({ timeout: 20000 });
  assert.equal(await campo.inputValue(), 'Turno em edição');
  assert.ok(await campo.evaluate(e => document.activeElement === e));
  assert.equal(await painel.getByLabel('Buscar nome').inputValue(), 'bia');
  assert.equal(await painel.locator('button[aria-pressed=true] strong').textContent(), '1');
});

test('falha, conexão e resposta antiga não substituem os dados já sincronizados', async () => {
  const painel = page.locator('#visao-geral');
  const atualizar = painel.getByLabel('Atualizar painel');
  let liberar;
  let chamadas = 0;
  const recebido = new Promise(resolve => {
    dashboard = res => { chamadas++; liberar = () => resposta(res, 200, quadro); resolve(); };
  });
  await atualizar.click();
  await painel.locator('[aria-label="Atualizar painel"][aria-disabled="true"]').waitFor();
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await recebido;
  assert.equal(chamadas, 1);
  await page.evaluate(() => window.dispatchEvent(new Event('offline')));
  await painel.getByText(/Dados desatualizados/).waitFor();
  await painel.locator('#turno-77').waitFor();
  dashboard = res => resposta(res, 200, { ...quadro, pessoas: [] });
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await painel.getByText('Nenhuma escala ou batida para o turno.').waitFor();
  liberar();
  await page.waitForLoadState('networkidle');
  assert.equal(await painel.locator('#turno-77').count(), 0);
  dashboard = res => resposta(res, 403, {});
  await atualizar.click();
  await painel.getByText(/Acesso ao painel indisponível/).waitFor();
  assert.equal(await painel.locator('button[aria-pressed]').count(), 0);
  dashboard = res => resposta(res, 503, {});
  await page.reload();
  await painel.getByText(/Não foi possível atualizar o painel/).waitFor();
  dashboard = res => resposta(res, 200, quadro);
  await atualizar.click();
  await painel.locator('#turno-77').waitFor();
});

test('a troca de restaurante limpa o painel e rejeita resposta de outro restaurante', async () => {
  const p = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true });
  const user = { id: 2, nome: 'Operador', email: 'op@teste.local', role: 'SUPER_ADMIN', restauranteId: null };
  try {
    p.setDefaultTimeout(8000);
    await p.addInitScript(u => {
      localStorage.setItem('accessToken', 'teste');
      localStorage.setItem('user', JSON.stringify(u));
    }, user);
    await p.route('**/v1/auth/profile*', r => r.fulfill({ json: user, headers: { 'access-control-allow-origin': '*' } }));
    await p.goto(`http://127.0.0.1:${webPort}/admin/ponto?restauranteId=3`);
    const painel = p.locator('#visao-geral');
    await painel.locator('#turno-77').waitFor();
    await p.locator('#espelho-colaborador option').filter({ hasText: 'Ana' }).waitFor({ state: 'attached' });
    await p.getByLabel('Nome do modelo', { exact: true }).fill('Outra equipe');
    await p.evaluate(() => history.pushState({}, '', '?restauranteId=4'));
    await painel.getByText(/Não foi possível confirmar o restaurante/).waitFor();
    assert.equal(await painel.getByText(/Lucas Lima/).count(), 0);
    await p.locator('#espelho-colaborador option').filter({ hasText: 'Equipe vizinha' }).waitFor({ state: 'attached' });
    assert.equal(await p.locator('#espelho-colaborador option').filter({ hasText: 'Ana' }).count(), 0);
    assert.equal(await p.getByLabel('Nome do modelo', { exact: true }).inputValue(), 'Jornada noturna');
    const nome = 'Colaborador' + 'Santos'.repeat(20);
    dashboard = (res, restauranteId) => resposta(res, 200, { ...quadro, restauranteId, pessoas: [{ ...funcionario, nome }] });
    await painel.getByLabel('Atualizar painel').tap();
    await painel.getByText(nome).waitFor();
    assert.ok(await painel.evaluate(e => e.scrollWidth <= e.clientWidth));
    await painel.locator('summary').first().tap();
    assert.equal(await painel.locator('details').first().getAttribute('open'), null);
  } finally { await p.close(); }
});

test('mostra o dia de origem e identifica quem está em pausa sem escala fora dos totais', async () => {
  dashboard = res => resposta(res, 200, {
    ...quadro, agora: Date.parse('2026-12-15T00:15:00-03:00'), pessoas: [
      { ...funcionario, fim: Date.parse('2026-12-15T01:00:00-03:00') },
      { ...funcionario, usuarioId: 90, nome: 'João', situacao: 'INTERVALO', alerta: 'SEM_ESCALA',
        inicio: null, fim: null, pausa: { inicio: agora, retorno: null, limite: null } },
    ],
  });
  const painel = page.locator('#visao-geral');
  await painel.getByLabel('Atualizar painel').click();
  await painel.locator('#turno-76').getByText('Dia 14/12').waitFor();
  assert.deepEqual(await painel.locator('button[aria-pressed] strong').allTextContents(), ['1', '1', '0', '0', '0', '0']);
  await painel.locator('aside').getByText('Sem escala · fora dos totais').waitFor();
  assert.equal(await painel.locator('progress').count(), 0);
});
