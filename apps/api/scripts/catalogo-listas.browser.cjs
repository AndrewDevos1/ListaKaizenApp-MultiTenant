// Fluxo de ponta a ponta exclusivo do laboratório PostgreSQL descartável do catálogo.
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const bcrypt = require('bcrypt');
const { PrismaClient } = require('@prisma/client');
const { chromium } = require('playwright-core');

const origem = 'http://127.0.0.1:3034';
const url = new URL(process.env.TEST_DATABASE_URL);
assert.ok(process.env.DATABASE_URL === url.href && url.protocol === 'postgresql:' &&
  url.hostname === '127.0.0.1' && url.pathname === '/kaizen_catalogo_test' &&
  !url.search && !url.hash && url.username === 'kaizen_test', 'Banco sintético do catálogo obrigatório');
const db = new PrismaClient();
const botao = (el, name) => el.getByRole('button', { name, exact: true });

async function validar(browser, largura) {
  const email = randomUUID() + '@example.test';
  const senha = randomUUID();
  const { id: restauranteId } = await db.restaurante.create({ data: {
    nome: 'Catálogo teste ' + largura, moduloFuncionarios: false, moduloCatalogoFornecedor: true,
  } });
  await db.usuario.create({ data: {
    restauranteId, nome: 'Admin de teste', role: 'ADMIN', aprovado: true, email, senha: await bcrypt.hash(senha, 10),
  } });
  const page = await browser.newPage({ viewport: { width: largura, height: 812 }, serviceWorkers: 'block' });
  await page.goto(origem + '/login?returnUrl=/admin/listas', { waitUntil: 'networkidle' });
  await page.locator('#email').fill(email);
  await page.locator('#senha').fill(senha);
  const login = page.waitForResponse(r => r.url().endsWith('/api/v1/auth/login'));
  await botao(page, 'Entrar').click();
  const { accessToken } = await (await login).json();
  assert.ok(accessToken);
  await page.waitForURL(origem + '/admin/listas');
  for (const [nome, preco] of [['Feira A', '5,90'], ['Feira B', '7,50']]) {
    const { id } = await db.fornecedor.create({ data: { restauranteId, nome, nomeNormalizado: nome.toLowerCase() } });
    const importar = async (etapa, data) => {
      const res = await page.request.post(origem + '/api/v1/admin/fornecedores/' + id + '/itens/importacao/' + etapa,
        { data, headers: { Authorization: 'Bearer ' + accessToken } });
      assert.equal(res.status(), 200, etapa);
      return res.json();
    };
    const { token } = await importar('preview', { formato: 'csv', conteudo: 'codigo;nome;unidade;preco\nL1;LIMAO TAITI;kg;' + preco + '\n' });
    await importar('confirmar', { token });
  }
  const modal = page.getByRole('dialog');
  const escolher = async (termo, nome, qtd) => {
    await modal.getByPlaceholder('Ex.: limão').fill(termo);
    await modal.getByText('2 produto(s) encontrado(s)').waitFor();
    await modal.getByLabel('Origem / fornecedor').selectOption({ label: nome });
    await modal.getByText('1 produto(s) encontrado(s)').waitFor();
    await modal.getByRole('checkbox', { name: new RegExp(nome) }).check();
    await modal.getByLabel('Qtd. mínima').fill(qtd);
  };
  await botao(page, 'Nova Lista').click();
  await modal.getByPlaceholder('Ex: Lista Semanal').fill('Hortifruti');
  await botao(modal, 'Selecionar itens').click();
  await escolher('limão', 'Feira B', '2,5');
  await botao(modal, 'Criar lista (1 item)').click();
  await modal.waitFor({ state: 'hidden' });
  const { id: listaId } = await db.lista.findFirstOrThrow({ where: { restauranteId, nome: 'Hortifruti' } });
  await page.goto(origem + '/admin/listas/' + listaId + '/lista-mae');
  await botao(page, 'Buscar no Catálogo').click();
  await escolher('limao', 'Feira A', '1');
  await botao(modal, 'Adicionar (1)').click();
  await modal.waitFor({ state: 'hidden' });
  const refs = await db.listaItemRef.findMany({ where: { listaId }, include: { item: { include: { fornecedor: true } } } });
  assert.deepEqual(refs.map(r => [r.item.fornecedor.nome, r.quantidadeMinima, Number(r.item.precoAtual)]).sort(),
    [['Feira A', 1, 5.9], ['Feira B', 2.5, 7.5]]);
  await page.close();
  console.log('OK', largura, 'login, importação, nova lista, Lista Mãe, fornecedores, quantidades e preços no PostgreSQL');
}

async function main() {
  const browser = await chromium.launch({ executablePath: process.env.CFT_BROWSER_EXECUTABLE });
  try { for (const largura of [1365, 375]) await validar(browser, largura); }
  finally { await browser.close(); }
}
main().catch(err => { console.error(err.message); process.exitCode = 1; }).finally(() => db.$disconnect());
