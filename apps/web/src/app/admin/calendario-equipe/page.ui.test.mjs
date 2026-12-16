import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createServer } from 'node:http';
import { access, constants, cp, mkdtemp, mkdir, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, resolve, join, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { chromium } from 'playwright-core';

const appDir = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const repoDir = resolve(appDir, '../..');
const browserExecutable = process.env.CFT_BROWSER_EXECUTABLE ?? '/home/andrew_devos/.hermes/tools/chromium-1254/chrome-linux64/chrome';
await access(browserExecutable, constants.X_OK);
assert.match(browserExecutable, /chromium-[\d]+\/chrome-linux64\/chrome$/);
const user = { id: 1, nome: 'Admin', email: 'admin@teste.local', role: 'ADMIN', restauranteId: 3 };
const mutations = [], rows = [];
let api, next, browser, page, scratch, origin;
let failPost = false, failDelete = false;
let calendarFixture = null;
const reply = (res, status, body) => { res.writeHead(status, { 'content-type': 'application/json', 'access-control-allow-origin': '*' }); res.end(JSON.stringify(body)); };

before(async () => {
  api = createServer(async (req, res) => {
    if (req.method === 'OPTIONS') { res.writeHead(204, { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'GET, POST, DELETE, OPTIONS' }); return res.end(); }
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname === '/api/v1/auth/profile') return reply(res, 200, user);
    if (url.pathname === '/api/restaurantes') return reply(res, 200, [{ id: 3, nome: 'Origem' }, { id: 4, nome: 'Destino' }]);
    if (url.pathname === '/api/v1/areas') return reply(res, 200, [{ id: 2, nome: 'Cozinha' }]);
    if (url.pathname === '/api/v1/admin/jornada-excecoes') {
      if (req.method === 'GET') return reply(res, 200, rows);
      if (req.method === 'POST') {
        let body = ''; for await (const chunk of req) body += chunk;
        const payload = JSON.parse(body); mutations.push({ method: 'POST', payload });
        if (failPost) return reply(res, 503, { message: 'Falha transitória' });
        let row = rows.find(item => item.chaveIdempotencia === payload.chaveIdempotencia);
        if (!row) { row = { ...payload, id: 41, data: `${payload.data}T00:00:00.000Z`, canceladaEm: null, usuario: { id: 7, nome: 'Ana' } }; rows.push(row); }
        return reply(res, 201, row);
      }
    }
    if (url.pathname === '/api/v1/admin/jornada-excecoes/41' && req.method === 'DELETE') {
      mutations.push({ method: 'DELETE', path: url.pathname });
      if (failDelete) return reply(res, 503, { message: 'Cancelamento indisponível' });
      rows[0].canceladaEm = new Date().toISOString();
      return reply(res, 200, { ...rows[0], restaurada: true });
    }
    if (url.pathname === '/api/v1/admin/espelho-ponto/calendario') {
      if (calendarFixture) return reply(res, 200, calendarFixture);
      const row = rows.find(item => !item.canceladaEm);
      return reply(res, 200, { colaboradores: [{ usuarioId: 7, nome: 'Ana', areas: [{ id: 2, nome: 'Cozinha' }], dias: [{ data: `${url.searchParams.get('competencia')}-15`, minutosPrevistos: row ? 360 : 480, minutosRealizados: 0, pendente: false, excecao: !!row, overnight: false, vigencia: null, fonteJornada: { tipo: row ? 'EXCECAO' : 'MODELO', versao: 1 }, classificacao: null, batidas: [], conflitos: { ativo: false, motivos: [] }, saldoOperacionalMinutos: 0 }] }] });
    }
    return reply(res, 404, { message: 'not found' });
  }).listen(0, '127.0.0.1');
  await once(api, 'listening');
  // Isolate Next compilation and generated files from every active runtime.
  scratch = await mkdtemp(join(tmpdir(), 'calendario-ui-'));
  const isolatedApp = join(scratch, 'apps/web');
  await mkdir(join(scratch, 'apps'), { recursive: true });
  await cp(appDir, isolatedApp, { recursive: true, filter: source => !basename(source).startsWith('.next') && basename(source) !== 'node_modules' });
  await symlink(join(repoDir, 'node_modules'), join(scratch, 'node_modules'));
  await symlink(join(repoDir, 'packages'), join(scratch, 'packages'));
  const portServer = createServer().listen(0, '127.0.0.1'); await once(portServer, 'listening');
  const port = portServer.address().port; await new Promise(resolve => portServer.close(resolve));
  origin = `http://127.0.0.1:${port}`;
  let logs = '';
  next = spawn(process.execPath, [join(repoDir, 'node_modules/next/dist/bin/next'), 'dev', '--hostname', '127.0.0.1', '--port', String(port)], { cwd: isolatedApp, env: { ...process.env, NODE_ENV: 'development', NEXT_DIST_DIR: '.next-test', NEXT_PUBLIC_API_URL: `http://127.0.0.1:${api.address().port}/api` }, stdio: ['ignore', 'pipe', 'pipe'] });
  next.stdout.on('data', chunk => { logs += chunk; }); next.stderr.on('data', chunk => { logs += chunk; });
  let ready = false;
  for (let i = 0; i < 180; i++) { try { if ((await fetch(`${origin}/admin/calendario-equipe`)).ok) { ready = true; break; } } catch {} if (next.exitCode !== null) break; await new Promise(resolve => setTimeout(resolve, 250)); }
  assert.ok(ready, logs);
  browser = await chromium.launch({ executablePath: browserExecutable, headless: true });
  page = await browser.newPage(); page.setDefaultTimeout(10000);
  await page.addInitScript(user => { localStorage.setItem('accessToken', 'teste'); localStorage.setItem('user', JSON.stringify(user)); }, user);
});
after(async () => {
  await browser?.close();
  if (next && next.exitCode === null) { const exited = once(next, 'exit'); next.kill(); await exited; }
  if (api) await new Promise(resolve => api.close(resolve));
  if (scratch) await rm(scratch, { recursive: true, force: true });
});

const jornada = { trabalha: true, entradaPrevista: '09:00', saidaPrevista: '18:00', modalidadeIntervalo: 'HORARIO_PLANEJADO', intervaloInicio: '12:00', intervaloFim: '13:00', intervaloMinimoMinutos: null, intervaloReferenciaMinutos: null, intervaloMaximoMinutos: null };
const dia = (data, jornadaEfetiva) => ({ data, jornadaEfetiva, minutosPrevistos: jornadaEfetiva ? (jornadaEfetiva.trabalha ? 480 : 0) : null, minutosRealizados: 0, batidas: [], conflitos: { ativo: false, motivos: [] } });

test('descrição informa edição de jornadas sem alterar registros de ponto', async () => {
  await page.goto(`${origin}/admin/calendario-equipe`);
  await page.getByRole('heading', { name: 'Calendário da equipe' }).waitFor();
  assert.equal(await page.getByText('Consulta somente leitura.', { exact: false }).count(), 0);
  assert.equal(await page.getByText('Consulte previsto e realizado e altere jornadas por data, sem modificar os registros de ponto.', { exact: true }).count(), 1);
});

test('editor usa jornada efetiva e inclui datas livres e folgas', async () => {
  calendarFixture = { colaboradores: [{ usuarioId: 7, nome: 'Ana', areas: [], dias: [dia('2026-12-15', jornada), dia('2026-12-16', null), dia('2026-12-17', { ...jornada, trabalha: false })] }] };
  await page.goto(`${origin}/admin/calendario-equipe`);
  await page.getByRole('row').filter({ hasText: '2026-12-15' }).getByRole('button', { name: 'Alterar jornada', exact: true }).click();
  assert.equal(await page.getByLabel('Entrada', { exact: true }).inputValue(), '09:00');
  assert.equal(await page.getByLabel('Modalidade do intervalo').inputValue(), 'HORARIO_PLANEJADO');
  assert.equal(await page.getByLabel('Início do intervalo').inputValue(), '12:00');
  await page.getByRole('row').filter({ hasText: '2026-12-16' }).getByRole('button').click();
  assert.equal(await page.getByLabel('Entrada', { exact: true }).inputValue(), '');
  await page.getByRole('row').filter({ hasText: '2026-12-17' }).getByRole('button').click();
  assert.equal(await page.getByLabel('Tipo da alteração').inputValue(), 'FOLGA');
  calendarFixture = null;
});

test('troca de competência descarta editor e chave pendente', async () => {
  calendarFixture = { colaboradores: [{ usuarioId: 7, nome: 'Ana', areas: [], dias: [dia('2026-12-15', jornada)] }] };
  await page.goto(`${origin}/admin/calendario-equipe`);
  await page.getByRole('button', { name: 'Alterar jornada', exact: true }).click();
  await page.getByLabel('Competência', { exact: true }).fill('2027-01');
  await page.getByRole('button', { name: 'Confirmar alteração' }).waitFor({ state: 'hidden' });
  calendarFixture = null;
});

test('intervalo incompatível exige substituição explícita', async () => {
  calendarFixture = { colaboradores: [{ usuarioId: 7, nome: 'Ana', areas: [], dias: [dia('2026-12-15', jornada)] }] };
  await page.goto(`${origin}/admin/calendario-equipe`);
  await page.getByRole('button', { name: 'Alterar jornada', exact: true }).click();
  await page.getByLabel('Entrada', { exact: true }).fill('14:00');
  const count = mutations.length;
  await page.getByRole('button', { name: 'Confirmar alteração' }).click();
  await page.getByRole('alert').filter({ hasText: 'Intervalo fora da jornada' }).waitFor();
  assert.equal(mutations.length, count);
  await page.getByLabel('Modalidade do intervalo').selectOption('SEM_INTERVALO');
  failPost = true;
  await page.getByRole('button', { name: 'Confirmar alteração' }).click();
  await page.getByRole('alert').filter({ hasText: 'Falha transitória' }).waitFor();
  assert.equal(mutations.at(-1).payload.modalidadeIntervalo, 'SEM_INTERVALO');
  assert.equal('intervaloInicio' in mutations.at(-1).payload, false);
  failPost = false; mutations.length = 0; calendarFixture = null;
});

for (const modalidade of ['DURACAO_FLEXIVEL', 'HORARIO_PLANEJADO']) {
  for (const [entrada, saida, excedido] of [['09:00', '18:00', '18:01'], ['22:00', '07:00', '07:01']]) {
    test(`${modalidade} aceita intervalo igual à jornada ${entrada}–${saida}, rejeita excesso`, async () => {
      calendarFixture = { colaboradores: [{ usuarioId: 7, nome: 'Ana', areas: [], dias: [dia('2026-12-15', { ...jornada, entradaPrevista: entrada, saidaPrevista: saida })] }] };
      try {
        await page.goto(`${origin}/admin/calendario-equipe`);
        await page.getByRole('button', { name: 'Alterar jornada', exact: true }).click();
        await page.getByLabel('Modalidade do intervalo').selectOption(modalidade);
        if (modalidade === 'DURACAO_FLEXIVEL') {
          await page.getByLabel('Intervalo mínimo (minutos)', { exact: true }).fill('30');
          await page.getByLabel('Intervalo de referência (minutos)', { exact: true }).fill('60');
          await page.getByLabel('Intervalo máximo (minutos)', { exact: true }).fill('541');
        } else {
          await page.getByLabel('Início do intervalo').fill(entrada);
          await page.getByLabel('Fim do intervalo').fill(excedido);
        }
        const count = mutations.length;
        await page.getByRole('button', { name: 'Confirmar alteração' }).click();
        await page.getByRole('alert').filter({ hasText: 'Intervalo fora da jornada' }).waitFor();
        assert.equal(mutations.length, count);
        if (modalidade === 'DURACAO_FLEXIVEL') await page.getByLabel('Intervalo máximo (minutos)', { exact: true }).fill('540');
        else await page.getByLabel('Fim do intervalo').fill(saida);
        await page.getByRole('button', { name: 'Confirmar alteração' }).click();
        await page.getByRole('button', { name: 'Confirmar alteração' }).waitFor({ state: 'hidden' });
        assert.equal(mutations.length, count + 1);
        assert.equal(mutations.at(-1).payload.modalidadeIntervalo, modalidade);
        if (modalidade === 'DURACAO_FLEXIVEL') assert.equal(mutations.at(-1).payload.intervaloMaximoMinutos, 540);
        else assert.equal(mutations.at(-1).payload.intervaloFim, saida);
      } finally {
        mutations.length = 0; rows.length = 0; calendarFixture = null;
      }
    });
  }
}

test('troca de pessoa restaura intervalo flexível e envia preservação explícita', async () => {
  const flexivel = { ...jornada, entradaPrevista: '22:00', saidaPrevista: '06:00', modalidadeIntervalo: 'DURACAO_FLEXIVEL', intervaloInicio: null, intervaloFim: null, intervaloMinimoMinutos: 20, intervaloReferenciaMinutos: 40, intervaloMaximoMinutos: 60 };
  calendarFixture = { colaboradores: [{ usuarioId: 7, nome: 'Ana', areas: [], dias: [dia('2026-12-15', jornada)] }, { usuarioId: 8, nome: 'Bruno', areas: [], dias: [dia('2026-12-15', flexivel)] }] };
  await page.goto(`${origin}/admin/calendario-equipe`);
  await page.getByRole('row').filter({ hasText: 'Ana' }).getByRole('button').click();
  await page.getByLabel('Entrada', { exact: true }).fill('11:00');
  await page.getByRole('row').filter({ hasText: 'Bruno' }).getByRole('button').click();
  assert.equal(await page.getByLabel('Entrada', { exact: true }).inputValue(), '22:00');
  assert.equal(await page.getByLabel('Intervalo de referência (minutos)', { exact: true }).inputValue(), '40');
  failPost = true;
  await page.getByRole('button', { name: 'Confirmar alteração' }).click();
  await page.getByRole('alert').filter({ hasText: 'Falha transitória' }).waitFor();
  const { chaveIdempotencia, ...payload } = mutations.at(-1).payload;
  assert.deepEqual(payload, { usuarioId: 8, data: '2026-12-15', trabalha: true, entradaPrevista: '22:00', saidaPrevista: '06:00', modalidadeIntervalo: 'DURACAO_FLEXIVEL', intervaloMinimoMinutos: 20, intervaloReferenciaMinutos: 40, intervaloMaximoMinutos: 60 });
  failPost = false; mutations.length = 0; calendarFixture = null;
});

for (const contexto of ['tenant', 'competencia']) for (const falha of [false, true]) test(`salvamento atrasado preserva editor e operação de ${contexto} novo: ${falha ? 'erro' : 'sucesso'}`, async () => {
  user.role = 'SUPER_ADMIN';
  calendarFixture = { colaboradores: [{ usuarioId: 7, nome: 'Ana', areas: [], dias: [dia('2026-12-15', jornada)] }] };
  const pending = [];
  const pattern = '**/api/v1/admin/jornada-excecoes*';
  await page.route(pattern, route => { pending.push(route); });
  const save = async () => {
    const count = pending.length;
    await page.getByRole('button', { name: 'Confirmar alteração' }).click();
    for (let i=0; i<100 && pending.length===count; i++) await page.waitForTimeout(10);
    assert.equal(pending.length, count+1);
  };
  const release = async (route, status, message) => {
    await route.fulfill({status,contentType:'application/json',body:JSON.stringify({message})});
    await page.waitForTimeout(200);
  };
  try {
    await page.goto(`${origin}/admin/calendario-equipe?restauranteId=3`);
    await page.getByRole('button', { name: 'Alterar jornada', exact: true }).click();
    await save();
    if (contexto === 'tenant') await page.getByLabel('Restaurante ativo').selectOption('4');
    else await page.getByLabel('Competência', { exact: true }).fill('2027-01');
    await page.getByRole('button', { name: 'Alterar jornada', exact: true }).click();
    await save();
    const key = pending[1].request().postDataJSON().chaveIdempotencia;
    await release(pending[0], falha ? 503 : 201, 'Salvamento antigo');
    assert.equal(await page.getByRole('button', { name: 'Confirmar alteração' }).count(), 1, 'editor novo permanece aberto');
    assert.equal(await page.getByRole('button', { name: 'Confirmar alteração' }).isDisabled(), true, 'operação nova continua salvando');
    assert.equal(await page.locator('.alert-danger').count(), 0);
    await release(pending[1], 503, 'Falha nova');
    await page.getByRole('alert').filter({hasText:'Falha nova'}).waitFor();
    await save();
    assert.equal(pending[2].request().postDataJSON().chaveIdempotencia, key, 'retry preserva chave nova');
    await release(pending[2], 201, 'ok');
    await page.getByRole('button', { name: 'Confirmar alteração' }).waitFor({state:'hidden'});
  } finally { await page.unroute(pattern); user.role='ADMIN'; calendarFixture=null; }
});

for (const etapa of ['GET', 'DELETE']) for (const contexto of ['tenant', 'competencia', 'area', 'usuario']) for (const falha of [false, true]) test(`cancelamento atrasado ${etapa} ignora ${contexto} antigo ${falha ? 'erro' : 'sucesso'}`, async () => {
  user.role = 'SUPER_ADMIN';
  calendarFixture = { colaboradores: [{ usuarioId: 7, nome: 'Ana', areas: [], dias: [{ ...dia('2026-12-15', jornada), excecao: true }] }] };
  let pending;
  let deletes = 0;
  const pattern = '**/api/v1/admin/jornada-excecoes**';
  await page.route(pattern, route => {
    if (route.request().method() === 'DELETE') { deletes++; if (etapa === 'GET') return route.fulfill({status:200,contentType:'application/json',body:'{}'}); }
    if (etapa === 'DELETE' && route.request().method() === 'GET') return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify([{id:41,usuarioId:7,data:'2026-12-15',canceladaEm:null}])});
    pending = route;
  });
  try {
    await page.goto(`${origin}/admin/calendario-equipe?restauranteId=3`);
    await page.getByRole('button', { name: 'Cancelar exceção' }).click();
    for (let i=0; i<100 && !pending; i++) await new Promise(resolve=>setTimeout(resolve,10));
    assert.ok(pending);
    if (contexto === 'tenant') await page.getByLabel('Restaurante ativo').selectOption('4');
    else if (contexto === 'area') await page.getByLabel('Área', { exact: true }).selectOption('2');
    else if (contexto === 'usuario') await page.getByLabel('Colaborador', { exact: true }).selectOption('7');
    else await page.getByLabel('Competência', { exact: true }).fill('2027-01');
    await page.getByRole('button', { name: 'Alterar jornada', exact: true }).click();
    await pending.fulfill({status:falha ? 503 : 200,contentType:'application/json',body:JSON.stringify(falha ? {message:'Cancelamento antigo'} : etapa === 'GET' ? [{id:41,usuarioId:7,data:'2026-12-15',canceladaEm:null}] : {restaurada:true})});
    await page.waitForTimeout(200);
    assert.equal(deletes, etapa === 'GET' ? 0 : 1, 'GET antigo nunca dispara DELETE');
    assert.equal(await page.locator('.alert-danger').count(), 0, await page.locator('.alert-danger').allTextContents());
    assert.equal(await page.getByRole('button', { name: 'Confirmar alteração' }).count(), 1);
  } finally { await page.unroute(pattern); user.role='ADMIN'; calendarFixture=null; }
});

test('troca de tenant fecha editor anterior', async () => {
  user.role = 'SUPER_ADMIN';
  calendarFixture = { colaboradores: [{ usuarioId: 7, nome: 'Ana', areas: [], dias: [dia('2026-12-15', jornada)] }] };
  await page.goto(`${origin}/admin/calendario-equipe?restauranteId=3`);
  await page.getByRole('button', { name: 'Alterar jornada', exact: true }).click();
  await page.getByLabel('Restaurante ativo').selectOption('4');
  await page.getByRole('button', { name: 'Confirmar alteração' }).waitFor({ state: 'hidden' });
  assert.equal(new URL(page.url()).searchParams.get('restauranteId'), '4');
  user.role = 'ADMIN'; calendarFixture = null;
});

test('áreas ignoram respostas e erros antigos após troca de tenant', async () => {
  user.role = 'SUPER_ADMIN';
  const pending = [];
  const pattern = '**/api/v1/areas*';
  await page.route(pattern, route => { pending.push(route); });
  const selectTenant = async id => {
    const request = page.waitForRequest(req => req.url().includes('/api/v1/areas') && new URL(req.url()).searchParams.get('restauranteId') === id);
    await page.getByLabel('Restaurante ativo').selectOption(id);
    await request;
    for (let i = 0; i < 100 && !pending.some(route => new URL(route.request().url()).searchParams.get('restauranteId') === id); i++) await new Promise(resolve => setTimeout(resolve, 10));
  };
  const release = async (id, status = 200) => {
    const routes = pending.splice(0).filter(route => new URL(route.request().url()).searchParams.get('restauranteId') === id);
    assert.ok(routes.length, `requisição pendente do tenant ${id}`);
    for (const route of routes) {
      const response = page.waitForResponse(res => res.request() === route.request());
      await route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(status === 200 ? [{ id: Number(id), nome: `Área ${id}` }] : { message: 'Falha antiga' }) });
      await (await response).finished();
    }
    await page.evaluate(() => new Promise(resolve => setTimeout(resolve, 100)));
  };
  try {
    await page.goto(`${origin}/admin/calendario-equipe?restauranteId=3`);
    await page.getByLabel('Restaurante ativo').waitFor();
    await selectTenant('4');
    // Keep A pending while B completes, then deliver A last.
    const old = pending.filter(route => new URL(route.request().url()).searchParams.get('restauranteId') === '3');
    for (const route of old) pending.splice(pending.indexOf(route), 1);
    await release('4');
    assert.deepEqual(await page.getByLabel('Área', { exact: true }).locator('option').allTextContents(), ['Todas', 'Área 4']);
    pending.push(...old);
    await release('3');
    assert.deepEqual(await page.getByLabel('Área', { exact: true }).locator('option').allTextContents(), ['Todas', 'Área 4']);
    await selectTenant('3');
    assert.deepEqual(await page.getByLabel('Área', { exact: true }).locator('option').allTextContents(), ['Todas']);
    const staleErrors = pending.splice(0);
    await selectTenant('4');
    await release('4');
    pending.push(...staleErrors);
    await release('3', 503);
    assert.equal(await page.getByRole('alert').filter({ hasText: 'Não foi possível carregar as áreas.' }).count(), 0);
    assert.deepEqual(await page.getByLabel('Área', { exact: true }).locator('option').allTextContents(), ['Todas', 'Área 4']);
  } finally {
    await page.unroute(pattern);
    for (const route of pending) await route.abort();
    user.role = 'ADMIN';
  }
});

test('calendário cria exceção, retenta a mesma chave, persiste ao recarregar e cancela', async () => {
  await page.goto(`${origin}/admin/calendario-equipe`);
  await page.getByRole('button', { name: 'Alterar jornada', exact: true }).click();
  const competencia = await page.getByLabel('Competência', { exact: true }).inputValue();
  await page.getByLabel('Entrada', { exact: true }).fill('10:00');
  await page.getByLabel('Saída', { exact: true }).fill('16:00');
  failPost = true;
  await page.getByRole('button', { name: 'Confirmar alteração' }).click();
  await page.getByRole('alert').filter({ hasText: 'Falha transitória' }).waitFor();
  assert.equal(rows.length, 0);
  assert.equal(mutations.length, 1);
  assert.equal(await page.getByLabel('Entrada', { exact: true }).inputValue(), '10:00');
  const { chaveIdempotencia, ...payload } = mutations[0].payload;
  assert.match(chaveIdempotencia, /^[0-9a-f-]{36}$/i);
  assert.deepEqual(payload, { usuarioId: 7, data: `${competencia}-15`, trabalha: true, entradaPrevista: '10:00', saidaPrevista: '16:00', modalidadeIntervalo: 'SEM_INTERVALO' });
  failPost = false;
  await page.getByRole('button', { name: 'Confirmar alteração' }).click();
  await page.getByRole('cell', { name: 'Exceção', exact: true }).waitFor();
  assert.equal(mutations.length, 2);
  assert.deepEqual(mutations[1].payload, mutations[0].payload);
  assert.equal(rows.length, 1);
  await page.reload();
  await page.getByRole('cell', { name: 'Exceção', exact: true }).waitFor();
  await page.getByRole('cell', { name: '06:00', exact: true }).waitFor();
  assert.equal(mutations.length, 2, 'reload must not POST');
  failDelete = true;
  await page.getByRole('button', { name: 'Cancelar exceção', exact: true }).click();
  await page.getByRole('alert').filter({ hasText: 'Cancelamento indisponível' }).waitFor();
  assert.equal(rows[0].canceladaEm, null);
  await page.getByRole('cell', { name: 'Exceção', exact: true }).waitFor();
  failDelete = false;
  await page.getByRole('button', { name: 'Cancelar exceção', exact: true }).click();
  await page.getByRole('cell', { name: '08:00', exact: true }).waitFor();
  assert.ok(rows[0].canceladaEm);
  assert.deepEqual(mutations.slice(2), [{ method: 'DELETE', path: '/api/v1/admin/jornada-excecoes/41' }, { method: 'DELETE', path: '/api/v1/admin/jornada-excecoes/41' }]);
  await page.reload();
  await page.getByRole('cell', { name: '08:00', exact: true }).waitFor();
  assert.equal(await page.getByRole('cell', { name: 'Exceção', exact: true }).count(), 0);
  assert.equal(await page.getByRole('button', { name: 'Cancelar exceção', exact: true }).count(), 0);
});
