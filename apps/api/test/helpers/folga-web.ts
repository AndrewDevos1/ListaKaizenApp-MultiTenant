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
      const login = p.waitForResponse(r => r.url() === origem + '/api/v1/auth/login');
      await p.getByRole('button', { name: 'Entrar', exact: true }).click();
      expect((await login).status()).toBe(201);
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
    await acao(pessoa, 'Solicitar folga');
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
    await pessoa.getByRole('row').filter({ hasText: 'Folga compensatória #' }).getByText('-06:45').waitFor();
    await conferirEspelho(pessoa, 'FOLGA COMPENSATÓRIA', '-06:45');

    await acao(admin, 'Atualizar pedidos');
    await painel(admin).locator('summary').click();
    await acao(admin, 'Estornar');
    await admin.getByLabel('Motivo do estorno').fill('Conversão para folga comum');
    await acao(admin, 'Confirmar estorno');
    await estado(admin, 'Estornada');
    await pessoa.goto(origem + banco);
    await saldos(pessoa, '08h00', '00h00', '08h00');
    await pessoa.getByRole('row').filter({ hasText: 'Estorno da folga #' }).getByText('+06:45').waitFor();
    await conferirEspelho(pessoa, 'FOLGA', '00:00');
  } finally {
    await browser.close();
  }
}
