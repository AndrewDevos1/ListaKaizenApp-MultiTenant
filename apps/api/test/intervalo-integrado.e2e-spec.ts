import type { INestApplication } from '@nestjs/common';
import { PrismaClient, UserRole } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { IntervaloLembreteService } from '../src/modules/ponto/intervalo-lembrete.service';
import { PushService } from '../src/modules/push/push.service';
import { api, bearer, bootApp, describeDb, login, mkTenant, mkUser, mover, relogio, SENHA } from './helpers/e2e-app';

// O relógio de negócio fica à frente do banco descartável. O pg-boss persiste o
// job, mas o teste aciona o processador na hora controlada, sem esperar 30 min.
const pausa = '2030-06-10T21:32:53-03:00';
const instante = (minutos: number) => new Date(Date.parse(pausa) + minutos * 60_000).toISOString();
const url = '/collaborator/ponto/intervalo/lembrete';
const web = process.env.INTERVALO_WEB === '1';
const suite = process.env.INTERVALO_LEMBRETE_ENABLED === 'true' ? describeDb : describe.skip;

suite('Intervalo com PostgreSQL, pg-boss e envio simulado', () => {
  let app: INestApplication;
  let db: PrismaClient;
  let processador: IntervaloLembreteService;
  let envio: jest.SpiedFunction<PushService['sendToUser']>;
  let restauranteId: number;
  let gestor: string;
  let modeloId: number;
  let outroDispositivo: number;
  const post = (t: string, path: string, body: object) => api(app).post('/api/v1' + path).set(bearer(t)).send(body);
  const buscar = (t: string, subscriptionId: number) => api(app).get('/api/v1' + url).set(bearer(t)).query({ subscriptionId });
  const dispositivo = (usuarioId: number) => db.pushSubscription.create({ data: {
    usuarioId, endpoint: 'https://device.invalid/' + randomUUID(), auth: 'teste', p256dh: 'teste',
  } });

  beforeAll(async () => {
    ({ app, prisma: db } = await bootApp(web ? 3011 : 0));
    processador = app.get(IntervaloLembreteService);
    envio = jest.spyOn(app.get(PushService), 'sendToUser').mockImplementation(async (_, __, options) => ({
      status: 'processed', results: (options?.subscriptionIds ?? []).map(subscriptionId => ({ subscriptionId, status: 'accepted' })),
    }));
    relogio('2030-06-09T12:00:00Z');
    restauranteId = (await mkTenant(db, 'Intervalo A')).id;
    const b = await mkTenant(db, 'Intervalo B');
    const outro = await mkUser(db, 'Colaborador B', UserRole.COLLABORATOR, b.id);
    outroDispositivo = (await dispositivo(outro.id)).id;
    gestor = await login(app, (await mkUser(db, 'Gestor intervalo', UserRole.ADMIN, restauranteId)).email);
    const dias = [0, 1, 2, 3, 4, 5, 6].map(diaSemana => diaSemana === 0 ? { diaSemana, trabalha: false } : {
      diaSemana, trabalha: true, entradaPrevista: '17:45', saidaPrevista: '01:00',
      modalidadeIntervalo: 'DURACAO_FLEXIVEL', intervaloMinimoMinutos: 15,
      intervaloReferenciaMinutos: 30, intervaloMaximoMinutos: 35,
    });
    modeloId = (await post(gestor, '/admin/modelos-jornada', { nome: 'Noite 213', dias }).expect(201)).body.id;
  });
  afterAll(async () => {
    jest.useRealTimers();
    await app?.close();
    await db?.$disconnect();
    jest.restoreAllMocks();
  });

  async function preparar(nome: string) {
    mover('2030-06-09T12:00:00Z');
    envio.mockClear();
    const u = await mkUser(db, nome, UserRole.COLLABORATOR, restauranteId);
    await post(gestor, '/admin/modelos-jornada/atribuicoes', {
      modeloId, usuarioIds: [u.id], vigenciaInicio: '2030-06-10', chaveIdempotencia: randomUUID(),
    }).expect(201);
    mover('2030-06-10T17:45:00-03:00');
    const token = await login(app, u.email);
    await post(token, '/collaborator/ponto/registrar', { tipo: 'ENTRADA' }).expect(201);
    mover(pausa);
    const registro = await post(token, '/collaborator/ponto/registrar', { tipo: 'PAUSA' }).expect(201);
    const subscriptionId = (await dispositivo(u.id)).id;
    return { u, token, dados: { pausaId: registro.body.registro.id as number, subscriptionId } };
  }

  it.each([15, 30])('confirma %i minutos desde a pausa e processa só uma vez', async minutos => {
    const { u, token, dados } = await preparar('Direto ' + minutos);
    await post(token, url, { ...dados, subscriptionId: outroDispositivo }).expect(404);
    const agendar = () => post(token, url, { ...dados, duracaoMinutos: minutos }).expect(201);
    const [{ body }, repetido] = await Promise.all([agendar(), agendar()]);
    expect(body).toMatchObject({ ...dados, dueAt: instante(minutos), status: 'PENDENTE' });
    expect(repetido.body.id).toBe(body.id);
    expect((await buscar(token, dados.subscriptionId).expect(200)).body).toMatchObject({ id: body.id, dueAt: body.dueAt });
    expect((await buscar(token, outroDispositivo).expect(200)).text).toBe('');
    const sql = await db.$queryRaw<{ start_after: Date }[]>`
      SELECT start_after FROM kaizen_intervalo.job WHERE id = ${body.id}::uuid AND name = 'intervalo-lembrete'
    `;
    expect(sql).toEqual([{ start_after: new Date(instante(minutos)) }]);
    expect(envio).not.toHaveBeenCalled();
    mover(instante(minutos));
    await processador.processar(body.id);
    await processador.processar(body.id);
    expect(envio).toHaveBeenCalledTimes(1);
    expect(envio).toHaveBeenCalledWith(u.id, expect.objectContaining({ url: '/collaborator/ponto' }),
      expect.objectContaining({ restauranteId, subscriptionIds: [dados.subscriptionId] }));
    const gravado = await db.lembreteIntervalo.findUniqueOrThrow({ where: { id: body.id } });
    expect(gravado).toMatchObject({ status: 'ACEITO_PROVEDOR', aceitoEm: new Date(instante(minutos)) });
    expect(await db.registroPonto.count({ where: { usuarioId: u.id } })).toBe(2);
    console.log('Fila PostgreSQL', minutos, 'min, previsto', instante(minutos), 'processador controlado', gravado.aceitoEm?.toISOString(), 'envio simulado');
  });

  it('retorno antecipado cancela o agendamento e impede a emissão', async () => {
    const { u, token, dados } = await preparar('Volta cedo');
    const { body } = await post(token, url, dados).expect(201);
    mover(instante(10));
    await post(token, '/collaborator/ponto/registrar', { tipo: 'RETORNO' }).expect(201);
    mover(instante(30));
    await processador.processar(body.id);
    expect(envio).not.toHaveBeenCalled();
    expect((await db.lembreteIntervalo.findUniqueOrThrow({ where: { id: body.id } })).status).toBe('CANCELADO');
    expect(await db.registroPonto.count({ where: { usuarioId: u.id } })).toBe(3);
  });

  it('suporte usa somente o dispositivo consentido do operador e expira antes do aviso', async () => {
    const { u, dados } = await preparar('Assistido');
    const op = await mkUser(db, 'Operador', UserRole.SUPER_ADMIN, null);
    const subscriptionId = (await dispositivo(op.id)).id;
    const jwt = await login(app, op.email);
    const resposta = await post(jwt, '/auth/impersonation/start', { targetUserId: u.id, restauranteId }).expect(201);
    const token: string = resposta.body.accessToken;
    await buscar(token, dados.subscriptionId).expect(403);
    await post(token, url, dados).expect(403);
    const teste = (id: number, consent: boolean) => post(token, '/push/operator-test', { subscriptionId: id, consent });
    await teste(subscriptionId, false).expect(400);
    await teste(dados.subscriptionId, true).expect(404);
    expect(envio).not.toHaveBeenCalled();
    expect((await teste(subscriptionId, true).expect(201)).body).toMatchObject({ providerAccepted: true, delivered: false, test: true });
    expect(envio).toHaveBeenCalledWith(op.id, expect.anything(), expect.objectContaining({ subscriptionIds: [subscriptionId] }));
    mover(instante(16));
    await teste(subscriptionId, true).expect(401);
    expect(envio).toHaveBeenCalledTimes(1);
    expect(await db.lembreteIntervalo.count({ where: { usuarioId: u.id } })).toBe(0);
    expect(await db.registroPonto.count({ where: { usuarioId: u.id } })).toBe(2);
  });

  (web ? it : it.skip)('login no Chrome móvel emulado, service worker e alerta local de 30 min', async () => {
    const { u, token } = await preparar('Navegador');
    await post(token, '/auth/logout', {}).expect(204);
    const { chromium } = await import('playwright-core');
    const browser = await chromium.launch({ executablePath: process.env.CFT_BROWSER_EXECUTABLE,
      args: ['--host-resolver-rules=MAP kaizen.localhost 127.0.0.1'] });
    try {
      const p = await browser.newPage({ isMobile: true, hasTouch: true, viewport: { width: 375, height: 812 }, permissions: [] });
      p.setDefaultTimeout(12000);
      const host = 'http://kaizen.localhost:3034';
      await p.clock.setFixedTime(Date.parse(pausa));
      await p.goto(host + '/login?returnUrl=/collaborator/ponto', { waitUntil: 'networkidle' });
      await p.locator('#email').fill(u.email);
      await p.locator('#senha').fill(SENHA);
      await p.getByRole('button', { name: 'Entrar', exact: true }).click();
      await p.waitForURL(host + '/collaborator/ponto');
      await p.getByRole('button', { name: 'Ativar aviso local com app aberto' }).click();
      await p.reload();
      await p.getByText(/Aviso local ativo/).waitFor();
      expect(await p.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
      mover(instante(29));
      await p.clock.setFixedTime(Date.now());
      await p.getByText(/Falta 1 minuto para voltar/).waitFor();
      mover(instante(30));
      await p.clock.setFixedTime(Date.now());
      const modal = p.getByRole('dialog', { name: 'Seu intervalo acabou' });
      await modal.waitFor();
      expect(await modal.locator('time').getAttribute('datetime')).toBe(instante(30));
      await modal.getByRole('button', { name: 'Entendi' }).click();
      await modal.waitFor({ state: 'hidden' });
      expect(await db.registroPonto.count({ where: { usuarioId: u.id } })).toBe(2);
      expect(envio).not.toHaveBeenCalled();
    } finally { await browser.close(); }
  });
});
