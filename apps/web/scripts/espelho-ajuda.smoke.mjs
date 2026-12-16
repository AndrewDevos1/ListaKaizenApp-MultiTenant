// Web local com API e sessão sintéticas. Defina ESPELHO_PREVIEW_URL e CFT_BROWSER_EXECUTABLE.
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

const base = new URL(process.env.ESPELHO_PREVIEW_URL ?? 'http://127.0.0.1:3034');
assert.ok(base.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(base.hostname));
const user = { id: 1, nome: 'Teste', role: 'COLLABORATOR', restauranteId: 7, modulos: { moduloPonto: true } };
const totais = { minutosPrevistos: 405, minutosRealizados: 4, minutosAbonados: 0, minutosBancoHoras: 0, saldoOperacionalMinutos: -401, diasPendentes: 0 };
const dia = { ...totais, data: '2026-12-15', classificacao: null, lancamentos: [], pendente: false, batidas: [
  { id: 1, tipo: 'ENTRADA', registradoEm: '2026-12-15T21:51:00-03:00' },
  { id: 2, tipo: 'SAIDA', registradoEm: '2026-12-15T21:55:00-03:00' },
] };
const acumulado = {
  inicio: '2026-11-30', fim: '2026-12-15', diasApurados: 2, diasPendentes: 0, diasSemReferencia: 0,
  minutosPositivos: 120, minutosNegativos: -401, minutosAjustes: -30, saldoMinutos: -311,
};
const respostas = {
  '/api/v1/auth/profile': user,
  '/api/v1/auth/navbar-style': { style: 'current' },
  '/api/v1/collaborator/espelho-ponto': { dias: [dia], totais, acumulado },
  '/api/v1/collaborator/banco-horas': {
    lancamentos: [], semanas: [], minutosMes: 0, minutosTotalLancado: -30,
    acumulado: { ...acumulado, minutosNegativos: 0, saldoMinutos: 90, fim: '2026-11-30' },
  },
  '/api/v1/collaborator/ponto/status': { registrosHoje: [], tiposDisponiveis: ['ENTRADA'] },
  '/api/v1/collaborator/ponto/intervalo/lembrete': null,
};
const ajudas = {
  Previsto: /escala/i, Realizado: /intervalos/i, Abonado: /atestado aprovado/i,
  Banco: /administrador/i, Saldo: /positivo.*negativo/i, Status: /fechado.*saída/i,
};
const browser = await chromium.launch({ executablePath: process.env.CFT_BROWSER_EXECUTABLE });
try {
  for (const [width, height, touch, theme] of [[1365, 850, false, 'dark'], [375, 812, true, 'light']]) {
    const page = await browser.newPage({ viewport: { width, height }, hasTouch: touch, isMobile: touch, serviceWorkers: 'block' });
    page.setDefaultTimeout(5000);
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin !== base.origin) return route.abort();
      if (url.pathname.startsWith('/api/')) return route.fulfill({ json: Object.hasOwn(respostas, url.pathname) ? respostas[url.pathname] : [] });
      return route.continue();
    });
    await page.addInitScript(({ user, theme }) => {
      sessionStorage.setItem('user', JSON.stringify(user));
      sessionStorage.setItem('accessToken', 'synthetic');
      localStorage.setItem('theme', theme);
    }, { user, theme });
    await page.goto(new URL('/collaborator/espelho-ponto', base).href, { waitUntil: 'networkidle', timeout: 60000 });
    await page.getByRole('cell', { name: '-06:41' }).waitFor();
    const saldo = page.getByRole('region', { name: 'Saldo acumulado' });
    assert.match(await saldo.innerText(), /-05:11\s+a compensar/);
    assert.match(await saldo.innerText(), /\+02:00[\s\S]+-06:41[\s\S]+-00:30/);
    const tabela = page.getByRole('table');
    const antes = await tabela.locator('tbody').innerText();
    const dica = page.getByRole('tooltip');
    for (const [titulo, trecho] of Object.entries(ajudas)) {
      const botao = tabela.getByRole('button', { name: titulo, exact: true });
      if (touch) await botao.tap();
      else await botao.hover();
      await dica.waitFor();
      assert.match(await dica.innerText(), trecho);
      assert.equal(await botao.getAttribute('aria-describedby'), await dica.getAttribute('id'));
      const rect = await dica.boundingBox();
      assert.ok(rect.x >= 0 && rect.y >= 0 && rect.x + rect.width <= width && rect.y + rect.height <= height);
      if (touch) await page.getByText('Ajustes do banco:').tap();
      else await page.keyboard.press('Escape');
      await dica.waitFor({ state: 'hidden' });
    }
    if (!touch) {
      await tabela.getByRole('button', { name: 'Previsto', exact: true }).hover();
      await dica.waitFor();
      await page.mouse.move(5, 5);
      await dica.waitFor({ state: 'hidden' });
      await page.getByLabel('Ano', { exact: true }).focus();
      await page.keyboard.press('Tab');
      await dica.waitFor();
      assert.match(await dica.innerText(), ajudas.Previsto);
      await page.keyboard.press('Tab');
      await dica.filter({ hasText: ajudas.Realizado }).waitFor();
      await page.keyboard.press('Escape');
      await dica.waitFor({ state: 'hidden' });
    }
    assert.equal(await tabela.locator('tbody').innerText(), antes);
    const vazio = { ...dia, batidas: [], minutosRealizados: 0 };
    respostas['/api/v1/collaborator/espelho-ponto'] = {
      dias: [
        { ...vazio, data: '2026-12-16', saldoOperacionalMinutos: -405 },
        { ...vazio, data: '2026-12-17', classificacao: { tipo: 'FOLGA' }, minutosPrevistos: 0, saldoOperacionalMinutos: 0 },
        { ...dia, data: '2026-12-18', batidas: [{ ...dia.batidas[0], registradoEm: '2026-12-18T21:51:00-03:00' }], pendente: true, saldoOperacionalMinutos: null, minutosRealizados: 0 },
        { ...vazio, data: '2026-12-19', aguardandoJornada: true, saldoOperacionalMinutos: null },
      ],
      acumulado: { ...acumulado, fim: '2026-12-18', diasPendentes: 1, primeiraPendencia: '2026-12-18',
        minutosNegativos: -405, saldoMinutos: -315 },
      totais: { ...totais, minutosRealizados: 0, minutosPrevistos: 810, saldoOperacionalMinutos: null, diasPendentes: 1 },
    };
    await page.reload({ waitUntil: 'networkidle' });
    const linhas = tabela.locator('tbody tr');
    await tabela.getByText('SEM BATIDAS', { exact: true }).waitFor();
    assert.match(await linhas.nth(0).innerText(), /-06:45\s+SEM BATIDAS/);
    assert.match(await linhas.nth(1).innerText(), /00:00\s+FOLGA/);
    assert.match(await linhas.nth(2).innerText(), /Pendente\s+BATIDAS INCOMPLETAS/);
    assert.match(await linhas.nth(3).innerText(), /—\s+PREVISTO/);
    assert.match(await page.getByLabel('Totais do mês').innerText(), /Saldo operacional:\s*Pendente/);
    assert.match(await saldo.innerText(), /parcial[\s\S]+-05:15[\s\S]+18\/12\/2026/);
    respostas['/api/v1/collaborator/espelho-ponto'] = { dias: [dia], totais, acumulado };
    await page.goto(new URL('/collaborator/banco-horas', base).href, { waitUntil: 'networkidle' });
    assert.match(await saldo.innerText(), /\+01:30\s+a favor/);
    const extrato = await page.getByLabel('Totais lançados').innerText();
    assert.match(extrato, /-00:30/);
    const banco = respostas['/api/v1/collaborator/banco-horas'];
    respostas['/api/v1/collaborator/banco-horas'] = { ...banco, acumulado: null };
    await page.reload({ waitUntil: 'networkidle' });
    assert.match(await saldo.innerText(), /data de admissão/);
    assert.equal(await page.getByLabel('Totais lançados').innerText(), extrato);
    respostas['/api/v1/collaborator/banco-horas'] = banco;
    await page.close();
    console.log('Espelho de ponto OK', width, theme);
  }
} finally {
  await browser.close();
}
