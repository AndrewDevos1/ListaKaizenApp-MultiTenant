import { chromium, Page } from 'playwright-core';
import { SENHA } from './e2e-app';

// Web compilada com NEXT_PUBLIC_API_URL=/api e o proxy do Next apontando para bootApp.
const origem = 'http://127.0.0.1:3034';
const banco = '/collaborator/banco-horas';
const painel = (p: Page) => p.locator('#folgas');
const acao = (p: Page, name: string) => painel(p).getByRole('button', { name, exact: true }).click();
const estado = (p: Page, texto: string) => painel(p).getByText(texto, { exact: true }).waitFor();

async function saldos(p: Page, apurado: string, reservado: string, disponivel: string) {
  for (const [nome, valor] of [['Apurado', apurado], ['Reservado', reservado], ['Disponível', disponivel]]) {
    await painel(p).getByText(nome, { exact: true }).locator('..').getByText(valor, { exact: true }).waitFor();
  }
}

async function conferirExtrato(p: Page, pedido: number, estornado: boolean) {
  const linha = (motivo: string) => p.getByRole('row').filter({ has: p.getByText(motivo, { exact: true }) });
  const debito = linha('Folga compensatória #' + pedido);
  await debito.getByText('-06:45', { exact: true }).waitFor();
  await debito.getByText('30/11/2026', { exact: true }).waitFor();
  if (estornado) {
    const credito = linha('Estorno da folga #' + pedido + ' · Conversão para folga comum');
    await credito.getByText('+06:45', { exact: true }).waitFor();
    await credito.getByText('30/11/2026', { exact: true }).waitFor();
  }
  const total = estornado ? '+00:00' : '-06:45';
  expect(await p.locator('[aria-label="Totais lançados"] strong').allTextContents()).toEqual([total, total]);
}

async function conferirEspelho(p: Page, status: string, bancoDia: string) {
  await p.goto(origem + '/collaborator/espelho-ponto');
  const linha = p.getByRole('row').filter({ hasText: '30/11/2026' });
  await linha.getByText(status, { exact: true }).waitFor();
  const celulas = await linha.getByRole('cell').allTextContents();
  expect(celulas[2]).toBe('00:00'); // Carga zerada nas duas modalidades de folga.
  expect(celulas[5]).toBe(bancoDia);
}

export async function conferirFolgaWeb(largura: number, gestor: string, colaborador: string, virarDia: () => Promise<void>) {
  const browser = await chromium.launch({ executablePath: process.env.CFT_BROWSER_EXECUTABLE });
  try {
    async function entrar(email: string, destino: string) {
      const p = await browser.newPage({
        viewport: { width: largura, height: 812 }, timezoneId: 'America/Sao_Paulo', serviceWorkers: 'block',
      });
      p.setDefaultTimeout(12_000);
      await p.clock.setFixedTime(new Date());
      await p.goto(origem + '/login?returnUrl=' + destino, { waitUntil: 'networkidle' });
      await p.locator('#email').fill(email);
      await p.locator('#senha').fill(SENHA);
      const [login] = await Promise.all([
        p.waitForResponse(r => r.url() === origem + '/api/v1/auth/login'),
        p.getByRole('button', { name: 'Entrar', exact: true }).click(),
      ]);
      expect(login.status()).toBe(201);
      await p.waitForURL(origem + destino);
      return p;
    }

    const admin = await entrar(gestor, '/admin/ponto');
    const opcao = admin.locator('#habilitar-folgas');
    expect(await opcao.isChecked()).toBe(false);
    await opcao.click();
    await estado(admin, 'Configuração salva.');
    const pessoa = await entrar(colaborador, banco);
    await saldos(pessoa, '08h00', '00h00', '08h00');
    await pessoa.locator('#data-folga').fill('2026-11-30');
    await acao(pessoa, 'Conferir turno');
    await painel(pessoa).getByText('06h45 de trabalho', { exact: true }).waitFor();
    const [resposta] = await Promise.all([
      pessoa.waitForResponse(r => r.request().method() === 'POST' && new URL(r.url()).pathname === '/api/v1/collaborator/folgas'),
      acao(pessoa, 'Solicitar folga'),
    ]);
    expect(resposta.status()).toBe(201);
    const { id }: { id: number } = await resposta.json();
    expect(id).toBeGreaterThan(0);
    await estado(pessoa, 'Aguardando decisão');
    await saldos(pessoa, '08h00', '00h00', '08h00');

    await acao(admin, 'Atualizar pedidos');
    await acao(admin, 'Analisar');
    await acao(admin, 'Aprovar e reservar 06h45');
    await estado(admin, 'Aprovada · horas reservadas');
    await acao(pessoa, 'Atualizar pedidos');
    await estado(pessoa, 'Aprovada · horas reservadas');
    await saldos(pessoa, '08h00', '06h45', '01h15');

    await virarDia();
    for (const pagina of [admin, pessoa]) await pagina.clock.setFixedTime(new Date());
    await acao(pessoa, 'Atualizar pedidos');
    await saldos(pessoa, '01h15', '00h00', '01h15');
    await conferirExtrato(pessoa, id, false);
    await conferirEspelho(pessoa, 'FOLGA COMPENSATÓRIA', '-06:45');

    await acao(admin, 'Atualizar pedidos');
    await painel(admin).locator('summary').click();
    await acao(admin, 'Estornar');
    await admin.getByLabel('Motivo do estorno').fill('Conversão para folga comum');
    await acao(admin, 'Confirmar estorno');
    await estado(admin, 'Estornada');
    await pessoa.goto(origem + banco);
    await saldos(pessoa, '08h00', '00h00', '08h00');
    await conferirExtrato(pessoa, id, true);
    await conferirEspelho(pessoa, 'FOLGA', '00:00');
    return id;
  } finally {
    await browser.close();
  }
}
