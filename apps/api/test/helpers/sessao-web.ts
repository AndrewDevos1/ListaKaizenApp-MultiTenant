import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { PrismaClient, Usuario } from '@prisma/client';
import { chromium, type Page } from 'playwright-core';
import { SENHA } from './e2e-app';

const host = 'http://kaizen.localhost:3034';
const config = '/collaborator/configuracoes';
const input = '[data-estoque-input="true"]';
const launch = { executablePath: process.env.CFT_BROWSER_EXECUTABLE, args: ['--host-resolver-rules=MAP kaizen.localhost 127.0.0.1'] };

async function enter(p: Page, user: Usuario, path: string, mode = 'padrao') {
  p.setDefaultTimeout(15000);
  await p.goto(host + '/login?returnUrl=' + encodeURIComponent(path), { waitUntil: 'networkidle' });
  await p.locator('#email').fill(user.email);
  await p.locator('#senha').fill(SENHA);
  await p.locator('#tipoSessao').selectOption(mode);
  const [response] = await Promise.all([
    p.waitForResponse(r => r.url().endsWith('/api/v1/auth/login')),
    p.getByRole('button', { name: 'Entrar', exact: true }).click(),
  ]);
  expect(response.status()).toBe(201);
  await p.waitForURL(host + path);
  return (await response.json()).sessao.id as string;
}

export async function verificarNavegador(db: PrismaClient, user: Usuario, other: Usuario) {
  const restauranteId = user.restauranteId!;
  const list = await db.lista.create({ data: {
    nome: 'Hortifruti de teste', restauranteId, colaboradores: { create: [{ usuarioId: user.id }, { usuarioId: other.id }] },
  } });
  const item = await db.item.create({ data: { nome: 'Limão teste', unidadeMedida: 'kg', restauranteId } });
  await db.listaItemRef.create({ data: { listaId: list.id, itemId: item.id, quantidadeMinima: 10 } });
  const path = '/collaborator/listas/' + list.id;
  const dir = await mkdtemp(join(tmpdir(), 'sessao-7-'));
  const start = () => chromium.launchPersistentContext(dir, { ...launch, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  let mobile = await start();
  const browser = await chromium.launch(launch);
  try {
    const first = mobile.pages()[0];
    const id = await enter(first, user, config);
    const preference = first.locator('#pessoal');
    await preference.waitFor();
    await preference.selectOption('tempo');
    await first.getByLabel('Unidade · Neste dispositivo').selectOption('1440');
    await first.getByLabel('Duração · Neste dispositivo').fill('30');
    await first.getByRole('button', { name: 'Salvar', exact: true }).click();
    await first.getByText('Preferência salva.').waitFor();
    expect((await db.sessaoAcesso.findUniqueOrThrow({ where: { id } })).minutos).toBe(43200);
    await preference.selectOption('nunca');
    const saved = first.waitForResponse(r => r.url().endsWith('/auth/sessao') && r.request().method() === 'PUT');
    await first.getByRole('button', { name: 'Salvar', exact: true }).click();
    expect((await (await saved).json()).minutos).toBe(0);
    await first.waitForFunction(async () => (await navigator.serviceWorker.getRegistration())?.active?.state === 'activated');
    await mobile.close();
    mobile = await start();
    const p = mobile.pages()[0];
    p.setDefaultTimeout(15000);
    await p.goto(host + path, { waitUntil: 'networkidle' });
    await p.locator(input).waitFor();
    expect(await p.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
    const before = await db.sessaoAcesso.findUniqueOrThrow({ where: { id } });
    const activity = p.waitForResponse(r => r.url().endsWith('/auth/sessao/atividade'));
    await p.locator(input).fill('3,5');
    expect((await activity).status()).toBe(201);
    const after = await db.sessaoAcesso.findUniqueOrThrow({ where: { id } });
    expect(+after.ultimaAtividade).toBeGreaterThan(+before.ultimaAtividade);
    const tab = await mobile.newPage();
    await tab.goto(host + config, { waitUntil: 'networkidle' });
    await tab.locator('#pessoal').waitFor();
    await tab.close();
    await p.bringToFront();
    await p.locator(input).focus();
    const renewal = p.waitForResponse(r => r.url().endsWith('/sessao/renovar'));
    await p.evaluate(() => {
      const data = JSON.parse(localStorage.getItem('sessao')!);
      localStorage.setItem('sessao', JSON.stringify({ ...data, renewAt: 0 }));
      window.dispatchEvent(new Event('online'));
    });
    expect((await renewal).status()).toBe(201);
    expect(await p.locator(input).inputValue()).toBe('3,5');
    expect(await p.locator(input).evaluate(e => e === document.activeElement)).toBe(true);
    await mobile.setOffline(true);
    await p.evaluate(() => window.dispatchEvent(new Event('online')));
    await p.locator(input).fill('4');
    await mobile.setOffline(false);
    expect(p.url()).toBe(host + path);
    console.log('PASS celular, SW, reabertura, abas, digitação, renovação e edição offline');

    const desktop = await browser.newPage();
    await enter(desktop, user, config, 'curta');
    await desktop.getByText(/já está conectada em outro aparelho/).first().waitFor();
    await p.getByText(/Novo acesso em outro aparelho/).first().waitFor();
    await desktop.getByRole('button', { name: 'Sair agora' }).click();
    await desktop.waitForURL(host + '/login');
    await p.evaluate(() => window.dispatchEvent(new Event('online')));
    await p.getByText(/Novo acesso em outro aparelho/).first().waitFor({ state: 'hidden' });
    expect(await p.locator(input).inputValue()).toBe('4');
    const newId = await enter(desktop, user, config, 'curta');
    await desktop.locator('#pessoal').waitFor();
    await db.sessaoAcesso.update({ where: { id: newId }, data: { criadaEm: new Date(Date.now() - 61000) } });
    const navigations: string[] = [];
    p.on('request', r => { if (r.isNavigationRequest()) navigations.push(new URL(r.url()).pathname); });
    await Promise.all([
      p.waitForURL(host + '/login'),
      p.evaluate(() => window.dispatchEvent(new Event('online'))),
    ]);
    await p.locator('#email').waitFor();
    expect(navigations).toEqual(['/login']);
    expect(await p.evaluate(() => localStorage.getItem('accessToken'))).toBeNull();
    await enter(p, user, path);
    await p.locator(input).waitFor();
    expect(await p.locator(input).inputValue()).toBe('4');
    await p.waitForFunction(() => document.activeElement?.getAttribute('data-estoque-input') === 'true');
    await db.listaItemRef.updateMany({ where: { listaId: list.id }, data: { quantidadeAtual: 2 } });
    await p.reload({ waitUntil: 'networkidle' });
    await p.getByText(/O estoque mudou/).waitFor();
    expect(await p.getByRole('button', { name: 'Submeter Lista' }).isDisabled()).toBe(true);
    await p.locator(input).fill('5');
    expect(await p.getByRole('button', { name: 'Submeter Lista' }).isEnabled()).toBe(true);
    await enter(p, other, path);
    await p.locator(input).waitFor();
    expect(await p.locator(input).inputValue()).toBe('2');
    expect(await db.submissao.count({ where: { listaId: list.id } })).toBe(0);
    console.log('PASS avisos nos dois aparelhos, cancelamento, substituição, retorno, foco e isolamento do rascunho');

    await desktop.goto(host + '/login');
    const timed = await enter(desktop, other, config, 'curta');
    await desktop.locator('#pessoal').waitFor();
    await db.sessaoAcesso.update({ where: { id: timed }, data: { ultimaAtividade: new Date(Date.now() - 850000) } });
    await desktop.evaluate(() => window.dispatchEvent(new Event('online')));
    const more = desktop.getByRole('button', { name: 'Continuar conectado' });
    await more.click();
    await more.waitFor({ state: 'hidden' });
    expect(+((await db.sessaoAcesso.findUniqueOrThrow({ where: { id: timed } })).ultimaAtividade)).toBeGreaterThan(Date.now() - 30000);
    console.log('PASS continuar conectado antes da saída');
  } finally {
    await mobile.close();
    await browser.close();
    await rm(dir, { recursive: true, force: true });
  }
}
