// Run against a local Web build. API responses and the account are synthetic.
// LISTAS_PREVIEW_URL=http://127.0.0.1:3034 CFT_BROWSER_EXECUTABLE=/path/to/chrome node apps/web/scripts/listas-acoes.smoke.mjs
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

const base = new URL(process.env.LISTAS_PREVIEW_URL ?? 'http://127.0.0.1:3034');
assert.ok(base.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(base.hostname));
const user = { id: 1, role: 'ADMIN', nome: 'Ana', restauranteId: 3 };
const area = { id: 1, nome: 'Cozinha' };
const lists = Array.from({ length: 6 }, (_, i) => ({
  id: i + 1, nome: i ? 'Lista ' + (i + 1) : 'Hortifruti', area, itensRef: [],
  _count: { itensRef: 0, colaboradores: 0, sublistas: 0 },
}));
const responses = {
  '/api/v1/auth/profile': user,
  '/api/v1/auth/navbar-style': { style: 'current' },
  '/api/v1/listas': lists,
  '/api/v1/areas': [area],
  '/api/v1/admin/grupos-listas': [{ id: 1, nome: 'Compras', listas: [], _count: { listas: 0 } }],
};

const browser = await chromium.launch({
  executablePath: process.env.CFT_BROWSER_EXECUTABLE || process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
});
try {
  for (const [width, height] of [[1410, 900], [1280, 690], [375, 812], [320, 568]]) {
    const page = await browser.newPage({ viewport: { width, height }, serviceWorkers: 'block' });
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.pathname.startsWith('/api/')) return route.fulfill({ json: responses[url.pathname] ?? [] });
      return url.origin === base.origin ? route.continue() : route.abort();
    });
    await page.addInitScript(account => {
      sessionStorage.setItem('accessToken', 'synthetic');
      sessionStorage.setItem('user', JSON.stringify(account));
    }, user);
    await page.goto(new URL('/admin/listas', base).href, { waitUntil: 'networkidle' });
    await page.getByRole('heading', { name: 'Hortifruti' }).waitFor();
    await page.getByRole('button', { name: 'Ações', exact: true }).first().click();
    const menu = page.locator('.dropdown-menu.show');
    await menu.waitFor();

    // Locator.click() alone can silently scroll an overflow:hidden ancestor.
    // Scroll only the menu, then hit-test each row where a person would click.
    const items = menu.locator('.dropdown-item');
    assert.equal(await items.count(), 8);
    for (const item of await items.all()) {
      const reachable = await item.evaluate(el => {
        const list = el.parentElement;
        list.scrollTop = el.offsetTop - list.clientHeight / 2;
        const rect = el.getBoundingClientRect();
        return el.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2));
      });
      assert.ok(reachable, `${width}×${height} — ${await item.innerText()} inacessível`);
    }
    await menu.getByText('Editar', { exact: true }).click();
    await page.getByRole('dialog').getByText('Editar Lista', { exact: true }).waitFor();
    await page.close();
    console.log(`PASS ${width}×${height} — 8 opções acessíveis e edição aberta`);
  }
} finally {
  await browser.close();
}
