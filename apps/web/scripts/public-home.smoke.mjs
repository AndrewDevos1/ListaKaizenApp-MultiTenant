// Run against the local web build only; no API, database or email is needed.
// HOME_PREVIEW_URL=http://127.0.0.1:3030 PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH=/path/to/chromium node apps/web/scripts/public-home.smoke.mjs
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const base = new URL(process.env.HOME_PREVIEW_URL ?? 'http://127.0.0.1:3030');
assert.ok(['localhost', '127.0.0.1'].includes(base.hostname) && base.protocol === 'http:', 'Use only the local web preview.');
const captureDirectory = new URL('../../../docs/previews/', import.meta.url);
await mkdir(captureDirectory, { recursive: true });
const browser = await chromium.launch({
  executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined,
  headless: true,
});
const results = [];
const errors = [];
const apiCalls = [];

async function localContext(options = {}) {
  const context = await browser.newContext(options);
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin !== base.origin) return route.abort('blockedbyclient');
    if (url.pathname.startsWith('/api/')) apiCalls.push(url.pathname);
    return route.continue();
  });
  context.on('page', page => page.on('pageerror', error => errors.push(error.message)));
  return context;
}

async function assertFits(page) {
  const dimensions = await page.evaluate(() => ({
    width: document.documentElement.clientWidth,
    scroll: document.documentElement.scrollWidth,
  }));
  assert.ok(dimensions.scroll <= dimensions.width + 1, `Horizontal overflow: ${JSON.stringify(dimensions)}`);
}

try {
  const context = await localContext({ viewport: { width: 1440, height: 1000 } });
  const page = await context.newPage();
  const response = await page.goto(base.href, { waitUntil: 'networkidle' });
  assert.equal(response.status(), 200);
  assert.equal(new URL(page.url()).pathname, '/');
  assert.equal((await page.locator('h1').innerText()).replace(/\s+/g, ' ').trim(), 'Mais organização. Mais tempo para seu restaurante.');
  assert.equal(await page.title(), 'Gestão Kaizen | Organização para restaurantes');
  assert.ok(await page.getByRole('link', { name: 'Criar meu restaurante', exact: true }).count() >= 2);
  await assertFits(page);
  await page.screenshot({ path: fileURLToPath(new URL('public-home-desktop.png', captureDirectory)), fullPage: true });
  results.push('desktop: public home, title, calls to action, no overflow');

  await page.keyboard.press('Tab');
  assert.equal(await page.evaluate(() => document.activeElement?.textContent), 'Pular para o conteúdo');
  await page.keyboard.press('Enter');
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'conteudo');
  results.push('keyboard: skip link reaches main content');

  await page.getByRole('link', { name: 'Criar meu restaurante', exact: true }).first().click();
  await page.waitForURL('**/register');
  assert.equal(await page.getByRole('heading', { name: 'Gestão Kaizen', exact: true }).count(), 1);
  await page.getByRole('link', { name: 'Voltar ao início', exact: true }).click();
  await page.waitForURL(url => url.pathname === '/');
  await page.getByRole('link', { name: 'Entrar', exact: true }).first().click();
  await page.waitForURL('**/login');
  assert.equal(await page.getByRole('heading', { name: 'Gestão Kaizen', exact: true }).count(), 1);
  await page.getByRole('link', { name: 'Voltar ao início', exact: true }).click();
  await page.waitForURL(url => url.pathname === '/');
  results.push('navigation: register and login, with return to home');

  await page.locator('header a[href="#recursos"]').click();
  await page.waitForURL('**/#recursos');
  await page.waitForFunction(() => Math.abs(document.getElementById('recursos').getBoundingClientRect().top) < 150);
  await page.locator('header a[href="#como-funciona"]').click();
  await page.waitForURL('**/#como-funciona');
  results.push('anchors: resources and how to start');

  await page.goto(base.href, { waitUntil: 'networkidle' });
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
  const colors = await page.evaluate(() => {
    const cta = [...document.querySelectorAll('a')].find(a => a.textContent.startsWith('Criar meu restaurante'));
    const navigation = document.querySelector('header nav a');
    return { cta: getComputedStyle(cta).color, nav: getComputedStyle(navigation).color, theme: document.documentElement.dataset.theme };
  });
  assert.deepEqual(colors, { cta: 'rgb(255, 255, 255)', nav: 'rgb(18, 38, 56)', theme: 'dark' });
  await assertFits(page);
  results.push('inherited dark theme: home links retain contrast; preference preserved');
  await context.close();

  for (const width of [390, 320]) {
    const mobile = await localContext({ viewport: { width, height: 844 }, isMobile: true, hasTouch: true });
    const phone = await mobile.newPage();
    await phone.goto(base.href, { waitUntil: 'networkidle' });
    await assertFits(phone);
    for (const label of ['Criar meu restaurante', 'Entrar']) {
      const bounds = await phone.getByRole('link', { name: label, exact: true }).first().boundingBox();
      assert.ok(bounds && bounds.x >= 0 && bounds.x + bounds.width <= width + 1, `${label} must fit the mobile viewport`);
    }
    if (width === 390) await phone.screenshot({ path: fileURLToPath(new URL('public-home-mobile.png', captureDirectory)), fullPage: true });
    results.push(`mobile ${width}px: visible calls to action, no overflow`);
    await mobile.close();
  }

  const withoutJS = await localContext({ javaScriptEnabled: false, viewport: { width: 390, height: 844 } });
  const staticPage = await withoutJS.newPage();
  await staticPage.goto(base.href);
  assert.ok((await staticPage.locator('h1').textContent()).includes('Mais organização.'));
  assert.equal(await staticPage.getByRole('link', { name: 'Criar meu restaurante', exact: true }).first().getAttribute('href'), '/register');
  await assertFits(staticPage);
  results.push('no JavaScript: public content and navigation are rendered');
  await withoutJS.close();

  const reduced = await localContext({ reducedMotion: 'reduce' });
  const reducedPage = await reduced.newPage();
  await reducedPage.goto(base.href);
  const duration = await reducedPage.getByRole('link', { name: 'Criar meu restaurante', exact: true }).first().evaluate(a => getComputedStyle(a).transitionDuration);
  assert.equal(duration, '0s');
  assert.equal(await reducedPage.evaluate(() => getComputedStyle(document.documentElement).scrollBehavior), 'auto');
  results.push('reduced motion: CTA transitions and anchor animation disabled');
  await reduced.close();

  assert.deepEqual(apiCalls, [], 'Public browsing must not need an API request.');
  assert.deepEqual(errors, [], 'No uncaught browser exceptions.');
  console.log(JSON.stringify({ passed: results.length, results, apiCalls: 0, browserErrors: 0 }, null, 2));
} finally {
  await browser.close();
}
