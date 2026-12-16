// Exercita a Web compilada, com respostas locais, sem provedor nem permissão real.
// Subir Next com NEXT_PUBLIC_API_URL=/api e informar INTERVALO_PORT e CFT_BROWSER_EXECUTABLE.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { chromium } from 'playwright-core';

const origin = `http://127.0.0.1:${Number(process.env.INTERVALO_PORT ?? 3034)}`;
const ponto = '/collaborator/ponto';
const inicio = Date.parse('2026-12-16T21:32:53-03:00');
const iso = ms => new Date(ms).toISOString();
let browser;
before(async () => { browser = await chromium.launch({ executablePath: process.env.CFT_BROWSER_EXECUTABLE }); });
after(async () => { await browser?.close(); });

async function abrir(t, { mobile = false, assistido = false } = {}) {
  const context = await browser.newContext({
    viewport: { width: mobile ? 375 : 1365, height: 812 }, isMobile: mobile, hasTouch: mobile,
    reducedMotion: mobile ? 'reduce' : 'no-preference', permissions: [], timezoneId: 'America/Sao_Paulo',
  });
  t.after(() => context.close());
  const page = await context.newPage();
  page.setDefaultTimeout(6500);
  const estado = {
    user: { id: 77, nome: 'Pessoa Sintética', email: 'synthetic@example.invalid', role: 'COLLABORATOR',
      restauranteId: 5, modulos: { moduloPonto: true, moduloFuncionarios: true },
      ...(assistido ? { impersonating: true, impersonationSessionId: 15 } : {}) },
    registro: { id: 17, tipo: 'PAUSA', registradoEm: iso(inicio), dataOperacional: '2026-12-16', versao: 1 },
    agora: inicio, sid: 'sessao-inicial', consultas: 0, falhas: 0, escritas: [], expirada: false,
  };
  const sessao = () => ({ id: estado.sid, minutos: 0, pessoal: null, global: 0, restaurante: null,
    origem: 'global', servidor: estado.agora, ultimaAtividade: estado.agora, aviso: null });
  await page.clock.setFixedTime(inicio);
  await page.addInitScript(dark => {
    localStorage.setItem('theme', dark ? 'dark' : 'light');
    if (!Object.hasOwn(Notification, 'permission') || Notification.permission !== 'granted') {
      Object.defineProperty(Notification, 'permission', { configurable: true, get: () => 'denied' });
    }
  }, mobile);
  await context.route('**/*', async r => {
    const { origin: host, pathname: path } = new URL(r.request().url());
    if (host !== origin) return r.abort();
    if (!path.startsWith('/api/')) return r.continue();
    const ok = (json, status = 200) => r.fulfill({ json, status });
    if (path.endsWith('/auth/login')) return ok({ user: estado.user, accessToken: 'teste', sessao: sessao() }, 201);
    if (estado.expirada) return ok({ message: 'Sessão expirada' }, 401);
    if (path.endsWith('/auth/profile')) return ok({ impersonating: false, ...estado.user });
    if (path.endsWith('/auth/sessao') || path.endsWith('/sessao/atividade')) return ok(sessao());
    if (path.endsWith('/navbar-style')) return ok({ style: 'current' });
    if (path.endsWith('/ponto/status')) {
      estado.consultas++;
      if (estado.falhas > 0) {
        estado.falhas--;
        return ok({ message: 'Indisponibilidade temporária' }, 503);
      }
      return ok({ ultimoRegistro: estado.registro, registrosHoje: [estado.registro], jornadaEncerrada: false,
        tiposDisponiveis: estado.registro.tipo === 'PAUSA' ? ['RETORNO'] : ['SAIDA'] });
    }
    if (path.endsWith('/espelho-ponto')) return ok({ dias: [{ data: '2026-12-16', minutosPrevistos: 405,
      modalidadeIntervalo: 'DURACAO_FLEXIVEL', intervaloMinimoMinutos: 15, intervaloReferenciaMinutos: 30,
      intervaloPrevistoMinutos: 30, intervaloMaximoMinutos: 35, fonteJornada: 'MODELO', overnight: true }] });
    if (path.endsWith('/listas/1')) return ok({ id: 1, nome: 'Horta', itensRef: [
      { id: 2, item: { id: 3, nome: 'Limão', unidadeMedida: 'kg' }, quantidadeAtual: 0, quantidadeMinima: 3 },
    ] });
    if (r.request().method() !== 'GET' && /\/(ponto|push)\//.test(path)) estado.escritas.push(path);
    return ok([]);
  });
  t.after(() => assert.deepEqual(estado.escritas, [], 'nenhuma batida ou envio automático'));
  await page.goto(origin + '/login?returnUrl=' + encodeURIComponent(ponto));
  const entrar = async () => {
    await page.locator('#email').fill(estado.user.email);
    await page.locator('#senha').fill('somente-teste-local');
    await page.getByRole('button', { name: 'Entrar', exact: true }).click();
    await page.waitForURL(origin + ponto);
  };
  if (assistido) {
    await page.evaluate(user => {
      sessionStorage.setItem('user', JSON.stringify(user));
      sessionStorage.setItem('accessToken', 'teste-assistido');
    }, estado.user);
    await page.goto(origin + ponto);
  } else await entrar();
  const ativar = page.getByRole('button', { name: 'Ativar aviso local com app aberto' });
  await ativar.waitFor();
  const agendar = async minutos => {
    await page.locator('#duracao-lembrete').fill(String(minutos));
    await ativar.click();
    await page.getByText('Aviso local ativo', { exact: false }).waitFor();
    const due = inicio + minutos * 60000;
    assert.equal(await page.locator('section[aria-labelledby="intervalo-previsto-titulo"] time').getAttribute('datetime'), iso(due));
    return due;
  };
  const tempo = async instante => { estado.agora = instante; await page.clock.setFixedTime(instante); };
  const banner = page.locator('aside[role="status"]');
  const modal = page.getByRole('dialog', { name: 'Seu intervalo acabou' });
  return { page, estado, ativar, agendar, tempo, banner, modal };
}

test('a permissão recusada não confirma um aviso ainda não ativado', async t => {
  const { page } = await abrir(t);
  await page.getByText(/Notificações bloqueadas/).waitFor();
  assert.ok(await page.getByRole('button', { name: 'Lembrar neste aparelho' }).isDisabled());
  assert.equal(await page.getByText(/Aviso local ativo|Lembrete ativo neste/).count(), 0);
});

for (const minutos of [15, 30]) {
  test(`${minutos} min, recarga, Listas, 61/60/1/0 s, teclado e retorno do foco`, async t => {
    const mobile = minutos === 30;
    const { page, agendar, tempo, banner, modal, estado } = await abrir(t, { mobile });
    const due = await agendar(minutos);
    await page.reload();
    await page.getByText(/Aviso local ativo/).waitFor();
    assert.equal(await page.locator('section[aria-labelledby="intervalo-previsto-titulo"] time').getAttribute('datetime'), iso(due));
    assert.equal(await page.getByRole('button', { name: 'Ativar aviso local com app aberto' }).count(), 0);
    assert.equal(await page.locator('#duracao-lembrete').inputValue(), String(minutos));
    await page.goto(origin + '/collaborator/listas/1');
    const input = page.locator('[data-estoque-input]').first();
    await input.fill('4');
    await tempo(due - 61000);
    await page.waitForTimeout(1150);
    assert.equal(await banner.count(), 0);
    await tempo(due - 60000);
    await banner.getByText(/60s restantes/).waitFor();
    assert.match(await banner.textContent(), /Falta 1 minuto/);
    if (process.env.INTERVALO_EVIDENCIAS === '1') await page.screenshot({
      path: `evidencias-intervalo/${minutos}-min-aviso.png`, animations: 'disabled',
    });
    assert.equal(await page.evaluate(() => document.documentElement.dataset.theme === 'dark'), mobile);
    if (mobile) assert.equal(await banner.evaluate(e => getComputedStyle(e).animationName), 'none');
    assert.ok(await input.evaluate(e => document.activeElement === e));
    await tempo(due - 1000);
    await banner.getByText(/1s restantes/).waitFor();
    assert.equal(await modal.count(), 0);
    const antes = estado.consultas;
    await tempo(due);
    await modal.waitFor();
    assert.ok(estado.consultas > antes, 'revalida a pausa antes do modal');
    assert.equal(await modal.locator('time').getAttribute('datetime'), iso(due));
    assert.equal(await modal.count(), 1);
    if (process.env.INTERVALO_EVIDENCIAS === '1') await page.screenshot({
      path: `evidencias-intervalo/${minutos}-min-fim.png`, animations: 'disabled',
    });
    const contraste = await modal.getByRole('link', { name: 'Ir para Meu Ponto' }).evaluate(link => {
      const luminancia = css => {
        const [r, g, b] = css.match(/\d+/g).slice(0, 3).map(v => {
          const c = Number(v) / 255;
          return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      };
      const style = getComputedStyle(link);
      const a = luminancia(style.color), b = luminancia(style.backgroundColor);
      return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    });
    console.log(minutos, `min, contraste ${contraste.toFixed(2)}`);
    assert.ok(contraste >= 4.5, `Contraste da ação principal: ${contraste.toFixed(2)}`);
    const box = await modal.locator('.modal-content').boundingBox();
    assert.ok(box.x >= 0 && box.x + box.width <= page.viewportSize().width);
    console.log(`${minutos} min — esperado ${iso(due)}, observado ${await modal.locator('time').textContent()} BRT em ${await page.evaluate(() => new Date().toISOString())}`);
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    assert.ok(await modal.getByRole('button', { name: 'Entendi' }).evaluate(e => document.activeElement === e));
    await page.keyboard.press('Enter');
    await modal.waitFor({ state: 'hidden' });
    await page.locator('[data-estoque-input]:focus').waitFor({ timeout: 1500 });
    assert.equal(await input.inputValue(), '4');
    assert.ok(await input.evaluate(e => document.activeElement === e));
    await page.goto(origin + ponto);
    await banner.getByText('Seu intervalo acabou').waitFor();
    await page.waitForTimeout(1100);
    assert.equal(await modal.count(), 0);
    await page.goto(origin + '/collaborator/listas/1');
    await input.waitFor();
    assert.equal(await input.inputValue(), '4', 'rascunho após visitar Meu Ponto e voltar');
    assert.equal(await modal.count(), 0);
    estado.registro.versao++;
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await banner.waitFor({ state: 'hidden' });
  });
}

test('reconexão no vencimento e atualização após retorno registrado externamente', async t => {
  const { page, estado, agendar, tempo, banner, modal } = await abrir(t);
  const due = await agendar(15);
  await page.context().setOffline(true);
  await page.getByText(/Conexão indisponível/).waitFor();
  await tempo(due);
  assert.equal(await modal.count(), 0);
  await page.context().setOffline(false);
  await modal.waitFor();
  await modal.getByRole('link', { name: 'Ir para Meu Ponto' }).click();
  await modal.waitFor({ state: 'hidden' });
  estado.registro = { ...estado.registro, id: 18, tipo: 'RETORNO', registradoEm: iso(due - 1000) };
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await banner.waitFor({ state: 'hidden' });
  assert.equal(await modal.count(), 0);
});

test('troca de conta, restaurante e novo login na conta inicial isolam o aviso local', async t => {
  const { page, estado, ativar, agendar, tempo, banner, modal } = await abrir(t);
  const due = await agendar(30);
  await tempo(due);
  for (const [id, restauranteId] of [[78, 6], [77, 5]]) {
    estado.sid = 'novo-' + id;
    Object.assign(estado.user, { id, restauranteId });
    await page.evaluate(({ user, sid }) => {
      localStorage.setItem('user', JSON.stringify(user));
      localStorage.setItem('sessao', JSON.stringify({ ...JSON.parse(localStorage.getItem('sessao')), id: sid }));
    }, { user: estado.user, sid: estado.sid });
    await page.reload();
    await ativar.waitFor();
    assert.equal(await banner.count() + await modal.count(), 0);
  }
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.waitForURL('**/login');
  assert.equal(await modal.count(), 0);
});

test('sessão assistida expirada antes do último minuto não exibe alerta', async t => {
  const { page, estado, agendar, tempo, modal, banner } = await abrir(t, { assistido: true });
  assert.ok(await page.getByRole('button', { name: 'Enviar teste isolado' }).isDisabled());
  const due = await agendar(30);
  estado.expirada = true;
  await tempo(due - 60000);
  await page.waitForURL('**/login');
  assert.equal(await banner.count() + await modal.count(), 0);
});

test('o retorno em outro dispositivo cancela o aviso ao retomar a aba', async t => {
  const { page, estado, agendar, tempo, banner, modal } = await abrir(t);
  const due = await agendar(30);
  const visibilidade = estado => page.evaluate(visible => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: visible });
    document.dispatchEvent(new Event('visibilitychange'));
  }, estado);
  await visibilidade('hidden');
  await tempo(due);
  await page.waitForTimeout(1200);
  assert.equal(await banner.count() + await modal.count(), 0);
  estado.registro = { ...estado.registro, id: 18, tipo: 'RETORNO', registradoEm: iso(due - 60000) };
  await visibilidade('visible');
  await page.getByText('Trabalhando', { exact: true }).waitFor();
  assert.equal(await banner.count() + await modal.count(), 0);
});

test('erro temporário na validação no vencimento é recuperado sem trocar de aba', async t => {
  const { page, estado, agendar, tempo, modal } = await abrir(t);
  const due = await agendar(15);
  const antes = estado.consultas;
  estado.falhas = 1;
  const falha = page.waitForResponse(r => r.url().includes('/ponto/status') && r.status() === 503);
  await tempo(due);
  await falha;
  assert.equal(await modal.count(), 0);
  await modal.waitFor();
  assert.equal(estado.consultas, antes + 2, 'repetiu apenas a consulta de status');
  assert.equal(await modal.count(), 1);
});

test('ao migrar do aviso local para o agendamento, conserva 15 min após recarga', async t => {
  const { page, agendar, tempo, modal, banner, estado } = await abrir(t);
  const due = await agendar(15);
  // Dispositivo e servidor simulados. Sem assinatura junto a um provedor externo.
  await page.addInitScript(() => {
    Object.defineProperty(Notification, 'permission', { configurable: true, get: () => 'granted' });
    const endpoint = 'https://device.invalid/simulado';
    const sub = { endpoint, toJSON: () => ({ endpoint, keys: { auth: 'fake', p256dh: 'fake' } }) };
    navigator.serviceWorker.getRegistration = async () => ({ active: true, pushManager: { getSubscription: async () => sub } });
  });
  let confirmado = false;
  const pedidos = [];
  await page.route('**/push/subscription-status', r => r.fulfill({ json: { subscribed: true, id: 11 } }));
  await page.route('**/ponto/intervalo/lembrete*', r => {
    if (r.request().method() === 'POST') {
      pedidos.push(r.request().postDataJSON());
      confirmado = true;
    }
    return r.fulfill({ json: confirmado ? { id: 'sintetico', pausaId: 17, subscriptionId: 11, dueAt: iso(due),
      expiresAt: iso(due + 120000), status: 'PENDENTE', serverNow: iso(estado.agora) } : null });
  });
  const dispositivo = page.waitForResponse(r => r.url().includes('push/subscription-status'));
  await page.reload();
  await dispositivo;
  await page.getByText(/Aviso local ativo/).waitFor();
  await page.getByRole('button', { name: 'Lembrar neste aparelho' }).click();
  await page.getByText(/Lembrete confirmado/).waitFor();
  assert.deepEqual(pedidos, [{ pausaId: 17, subscriptionId: 11, duracaoMinutos: 15 }]);
  await tempo(due);
  await banner.getByText(/horário confirmado pelo servidor/).waitFor();
  await modal.waitFor();
  assert.equal(await modal.count(), 1);
});
