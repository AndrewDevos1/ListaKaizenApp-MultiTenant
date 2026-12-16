import { join } from 'path';
import { chromium } from 'playwright-core';
import { SENHA } from './e2e-app';

export async function conferirDashboardWeb(email: string, lucasId: number) {
  const browser = await chromium.launch({ executablePath: process.env.CFT_BROWSER_EXECUTABLE });
  try {
    const page = await browser.newPage({ serviceWorkers: 'block', timezoneId: 'America/Sao_Paulo' });
    page.setDefaultTimeout(15000);
    await page.clock.setFixedTime(new Date());
    await page.goto('http://127.0.0.1:3034/login?returnUrl=/admin/ponto', { waitUntil: 'networkidle' });
    await page.locator('#email').fill(email);
    await page.locator('#senha').fill(SENHA);
    const [login] = await Promise.all([
      page.waitForResponse(r => r.url().endsWith('/api/v1/auth/login')),
      page.getByRole('button', { name: 'Entrar', exact: true }).click(),
    ]);
    expect(login.status()).toBe(201);
    const painel = page.locator('#visao-geral');
    await painel.locator('#turno-' + lucasId).waitFor();
    await page.evaluate(() => document.fonts.ready.then(() => true));
    const totais = painel.locator('button[aria-pressed]');
    for (const [width, linhas] of [[1440, 1], [768, 2], [390, 3]]) {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 1000 });
      // O menu lateral anima a margem do conteúdo ao trocar entre desktop e tablet.
      await page.evaluate(async () => {
        await new Promise(resolve => requestAnimationFrame(resolve));
        await Promise.allSettled(document.getAnimations().filter(a => a instanceof CSSTransition).map(a => a.finished));
      });
      for (const tema of ['dark', 'light']) {
        await page.evaluate(t => document.documentElement.setAttribute('data-theme', t), tema);
        expect(await totais.locator('strong').allTextContents()).toEqual(['7', '3', '2', '1', '1', '0']);
        expect(await totais.evaluateAll(cards => new Set(cards.map(c => c.getBoundingClientRect().top)).size)).toBe(linhas);
        expect(await painel.evaluate(e => e.scrollWidth <= e.clientWidth &&
          document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
        expect(await painel.locator('aside button strong').allTextContents()).toEqual(['Lucas Lima', 'Ana Luz']);
        await painel.getByText('Volta 20:48').waitFor();
        await painel.getByText('8 min além').waitFor();
        await painel.screenshot({ path: join(process.env.PONTO_EVIDENCIAS!, `painel-${width}-${tema}.png`), animations: 'disabled' });
      }
    }
    await totais.nth(1).click();
    await painel.getByLabel('Buscar nome').fill('Bia');
    expect(await painel.locator('tbody tr').count()).toBe(1);
    await painel.locator('aside button').first().click();
    await painel.locator('#turno-' + lucasId + ':focus').waitFor();
    const [consulta] = await Promise.all([
      page.waitForResponse(r => r.url().includes('/espelho-ponto/dashboard')),
      painel.getByLabel('Atualizar painel').click(),
    ]);
    expect(consulta.status()).toBe(200);
    await painel.getByRole('link', { name: 'Calendário', exact: true }).click();
    await page.waitForURL('**/admin/calendario-equipe');
  } finally {
    await browser.close();
  }
}
