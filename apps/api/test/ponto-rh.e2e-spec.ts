import { INestApplication } from '@nestjs/common';
import { PrismaClient, UserRole } from '@prisma/client';
import { createHash } from 'crypto';
import { api, bearer, bootApp, dbDisponivel, describeDb, login, mkTenant, mkUser, mover, relogio, reporter } from './helpers/e2e-app';

// E2E de PONTO / RH: API NestJS real + JWT real + PostgreSQL descartável.
// Relógio controlado só para Date (nunca altera o horário do SO). BRT = UTC-3.
const navegador = process.env.PONTO_WEB_E2E === '1';
if (navegador && !dbDisponivel) throw new Error('O teste Web de Ponto exige PostgreSQL local descartável.');
const rep = reporter('ponto-rh', 'Relatório E2E — Ponto e RH');
const dia = (iso: string) => iso.slice(0, 10);

describeDb('E2E Ponto/RH (API + PostgreSQL descartável)', () => {
  let app: INestApplication;
  let prisma: PrismaClient;
  let A: { id: number }, B: { id: number }, C: { id: number };
  let adminA: string, adminB: string, superT: string;
  let adminAId: number, superId: number;
  const post = (t: string, p: string, b: object = {}) => api(app).post(`/api/v1${p}`).set(bearer(t)).send(b);
  const put = (t: string, p: string, b: object = {}) => api(app).put(`/api/v1${p}`).set(bearer(t)).send(b);
  const patch = (t: string, p: string, b: object = {}) => api(app).patch(`/api/v1${p}`).set(bearer(t)).send(b);
  const del = (t: string, p: string, b: object = {}) => api(app).delete(`/api/v1${p}`).set(bearer(t)).send(b);
  const get = (t: string, p: string) => api(app).get(`/api/v1${p}`).set(bearer(t));
  const putSuper = (t: string, id: number, b: object) => api(app).put(`/api/restaurantes/${id}/modulos`).set(bearer(t)).send(b);

  const escalaSemana = (inicio: string, entrada = '08:00', saida = '17:00', folgas = [0, 6]) => ({
    nome: 'Escala E2E',
    vigenciaInicio: inicio,
    dias: [0, 1, 2, 3, 4, 5, 6].map((diaSemana) =>
      folgas.includes(diaSemana)
        ? { diaSemana, trabalha: false }
        : { diaSemana, trabalha: true, entradaPrevista: entrada, saidaPrevista: saida, toleranciaMinutos: 0 },
    ),
  });
  const colaborador = async (nome: string, restauranteId: number) => {
    const u = await mkUser(prisma, nome, UserRole.COLLABORATOR, restauranteId);
    return { u, token: await login(app, u.email) };
  };
  const batida = (t: string, iso: string, body: object = {}) => {
    mover(iso);
    return post(t, '/collaborator/ponto/registrar', body);
  };
  const dbBatidas = (usuarioId: number) =>
    prisma.registroPonto.findMany({ where: { usuarioId }, orderBy: [{ registradoEm: 'asc' }, { id: 'asc' }] });

  beforeAll(async () => {
    ({ app, prisma } = await bootApp(navegador ? 3011 : 0));
    relogio('2026-10-01T12:00:00Z');
    A = await mkTenant(prisma, 'E2E Ponto A');
    B = await mkTenant(prisma, 'E2E Ponto B');
    C = await mkTenant(prisma, 'E2E Ponto C sem modulo', { moduloPonto: false });
    const aa = await mkUser(prisma, 'Admin Ponto A', UserRole.ADMIN, A.id);
    const ab = await mkUser(prisma, 'Admin Ponto B', UserRole.ADMIN, B.id);
    const su = await mkUser(prisma, 'Super Ponto', UserRole.SUPER_ADMIN, null);
    adminAId = aa.id;
    superId = su.id;
    adminA = await login(app, aa.email);
    adminB = await login(app, ab.email);
    superT = await login(app, su.email);
  });
  beforeEach(() => mover('2026-09-30T12:00:00Z'));
  afterAll(async () => {
    jest.useRealTimers();
    rep.flush();
    await app?.close();
    await prisma?.$disconnect();
  });

  it('J1 jornada diurna completa: ENTRADA, PAUSA, RETORNO, SAIDA + sequência inválida + espelho + banco de horas', async () => {
    const { u, token } = await colaborador('Colab Diurno', A.id);
    await put(adminA, '/admin/espelho-ponto/vinculo/' + u.id, { admissao: '2026-11-03', encerramento: null, versao: 0 }).expect(200);
    await rep.step('J1 diurna', 'ADMIN cria escala seg-sex 08-17, sáb/dom folga', async () => {
      const r = await post(adminA, '/admin/escalas-trabalho', { usuarioId: u.id, ...escalaSemana('2026-11-01') });
      expect(r.status).toBe(201);
      const dbE = await prisma.escalaTrabalho.findUnique({ where: { id: r.body.id }, include: { dias: true } });
      expect(dbE?.restauranteId).toBe(A.id);
      expect(dbE?.usuarioId).toBe(u.id);
      expect(dbE?.dias.filter((d) => d.trabalha)).toHaveLength(5);
      expect(await prisma.appLog.count({ where: { acao: 'CRIAR_ESCALA_TRABALHO', entidadeId: r.body.id, restauranteId: A.id } })).toBe(1);
      return { http: r.status, efeito: 'escala + 7 dias persistidos; AppLog CRIAR_ESCALA_TRABALHO' };
    });
    await rep.step('J1 diurna', 'nova escala futura encerra a anterior sem sobreposição', async () => {
      const r = await post(adminA, '/admin/escalas-trabalho', { usuarioId: u.id, ...escalaSemana('2026-11-15') });
      expect(r.status).toBe(201);
      const escalas = await prisma.escalaTrabalho.findMany({ where: { usuarioId: u.id, restauranteId: A.id }, orderBy: { vigenciaInicio: 'asc' } });
      expect(escalas).toHaveLength(2);
      expect(escalas[0]).toMatchObject({ vigenciaInicio: new Date('2026-11-01T00:00:00Z'), vigenciaFim: new Date('2026-11-14T00:00:00Z') });
      expect(escalas[1]).toMatchObject({ id: r.body.id, vigenciaInicio: new Date('2026-11-15T00:00:00Z'), vigenciaFim: null });
      return { http: r.status, efeito: '2 escalas sem sobreposição; primeira termina 14/11' };
    });

    mover('2026-11-03T10:55:00Z');
    await rep.step('J1 diurna', 'status inicial só permite ENTRADA', async () => {
      const r = await get(token, '/collaborator/ponto/status');
      expect(r.status).toBe(200);
      expect(r.body.tiposDisponiveis).toEqual(['ENTRADA']);
      expect(r.body.registrosHoje).toEqual([]);
      return { http: r.status, efeito: 'tiposDisponiveis=[ENTRADA]' };
    });
    await rep.step('J1 diurna', 'sem token => 401; ENTRADA 08:00 BRT => 201', async () => {
      mover('2026-11-03T11:00:00Z');
      const sem = await api(app).post('/api/v1/collaborator/ponto/registrar').send({});
      expect(sem.status).toBe(401);
      expect(await dbBatidas(u.id)).toHaveLength(0);
      const r = await post(token, '/collaborator/ponto/registrar', { tipo: 'ENTRADA' });
      expect(r.status).toBe(201);
      expect(r.body.tiposDisponiveis).toEqual(['PAUSA', 'SAIDA']);
      const rows = await dbBatidas(u.id);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ tipo: 'ENTRADA', restauranteId: A.id, usuarioId: u.id });
      expect(rows[0].registradoEm.toISOString()).toBe('2026-11-03T11:00:00.000Z');
      expect(dia(rows[0].dataOperacional.toISOString())).toBe('2026-11-03');
      return { http: r.status, efeito: 'registro ENTRADA 11:00Z, dataOperacional 2026-11-03' };
    });
    await rep.step('J1 diurna', 'ENTRADA duplicada => 400, sem novo registro', async () => {
      const r = await batida(token, '2026-11-03T11:05:00Z', { tipo: 'ENTRADA' });
      expect(r.status).toBe(400);
      expect(await dbBatidas(u.id)).toHaveLength(1);
      return { http: r.status, efeito: 'banco mantém 1 registro' };
    });
    await rep.step('J1 diurna', 'RETORNO sem PAUSA => 400 (sequência inválida)', async () => {
      const r = await batida(token, '2026-11-03T11:06:00Z', { tipo: 'RETORNO' });
      expect(r.status).toBe(400);
      expect(await dbBatidas(u.id)).toHaveLength(1);
      return { http: r.status, efeito: 'banco mantém 1 registro' };
    });
    await rep.step('J1 diurna', 'PAUSA <60s após ENTRADA => 429, sem registro', async () => {
      const r = await batida(token, '2026-11-03T11:00:30Z', { tipo: 'PAUSA' });
      expect(r.status).toBe(429);
      expect(await dbBatidas(u.id)).toHaveLength(1);
      return { http: r.status, efeito: 'antirrajada: banco mantém 1 registro' };
    });
    await rep.step('J1 diurna', 'PAUSA 12:00 BRT (início do intervalo) => 201', async () => {
      const r = await batida(token, '2026-11-03T15:00:00Z', { tipo: 'PAUSA' });
      expect(r.status).toBe(201);
      expect(r.body.tiposDisponiveis).toEqual(['RETORNO']);
      return { http: r.status, efeito: 'próximo permitido: RETORNO' };
    });
    await rep.step('J1 diurna', 'SAIDA durante intervalo => 400; PAUSA repetida => 400', async () => {
      const a = await batida(token, '2026-11-03T15:10:00Z', { tipo: 'SAIDA' });
      const b = await batida(token, '2026-11-03T15:20:00Z', { tipo: 'PAUSA' });
      expect([a.status, b.status]).toEqual([400, 400]);
      expect(await dbBatidas(u.id)).toHaveLength(2);
      return { http: `${a.status}/${b.status}`, efeito: 'banco mantém 2 registros' };
    });
    await rep.step('J1 diurna', 'RETORNO 13:00 BRT sem informar tipo (inferido) => 201', async () => {
      const r = await batida(token, '2026-11-03T16:00:00Z', {});
      expect(r.status).toBe(201);
      expect(r.body.registro.tipo).toBe('RETORNO');
      expect(r.body.tiposDisponiveis).toEqual(['SAIDA']);
      return { http: r.status, efeito: 'tipo inferido RETORNO' };
    });
    await rep.step('J1 diurna', 'SAIDA 18:05 BRT => 201, jornada encerrada', async () => {
      const r = await batida(token, '2026-11-03T21:05:00Z', { tipo: 'SAIDA' });
      expect(r.status).toBe(201);
      expect(r.body.jornadaEncerrada).toBe(true);
      const rows = await dbBatidas(u.id);
      expect(rows.map((x) => x.tipo)).toEqual(['ENTRADA', 'PAUSA', 'RETORNO', 'SAIDA']);
      expect(rows.every((x) => dia(x.dataOperacional.toISOString()) === '2026-11-03' && x.restauranteId === A.id && x.usuarioId === u.id)).toBe(true);
      expect(rows.map((x) => x.registradoEm.toISOString())).toEqual([
        '2026-11-03T11:00:00.000Z', '2026-11-03T15:00:00.000Z', '2026-11-03T16:00:00.000Z', '2026-11-03T21:05:00.000Z',
      ]);
      return { http: r.status, efeito: '4 registros ordenados no PostgreSQL, mesma dataOperacional' };
    });
    await rep.step('J1 diurna', 'nova ENTRADA no mesmo dia após SAIDA => 400 (limite diário)', async () => {
      const r = await batida(token, '2026-11-03T22:00:00Z', { tipo: 'ENTRADA' });
      expect(r.status).toBe(400);
      expect(await dbBatidas(u.id)).toHaveLength(4);
      const st = await get(token, '/collaborator/ponto/status');
      expect(st.body.jornadaEncerrada).toBe(true);
      expect(st.body.tiposDisponiveis).toEqual([]);
      return { http: r.status, efeito: 'banco mantém 4; status jornadaEncerrada=true' };
    });
    await rep.step('J1 diurna', 'histórico filtra por data e rejeita datas inválidas', async () => {
      const ok = await get(token, '/collaborator/ponto/historico?dataInicio=2026-11-03&dataFim=2026-11-03');
      expect(ok.status).toBe(200);
      expect(ok.body.map((x: any) => x.tipo)).toEqual(['SAIDA', 'RETORNO', 'PAUSA', 'ENTRADA']);
      const vazio = await get(token, '/collaborator/ponto/historico?dataInicio=2026-11-04&dataFim=2026-11-30');
      expect(vazio.body).toEqual([]);
      const ruim = await get(token, '/collaborator/ponto/historico?dataInicio=03-11-2026');
      const inv = await get(token, '/collaborator/ponto/historico?dataInicio=2026-11-10&dataFim=2026-11-01');
      expect([ruim.status, inv.status]).toEqual([400, 400]);
      return { http: '200/200/400/400', efeito: '4 itens no dia, 0 fora do período' };
    });
    await rep.step('J1 diurna', 'espelho: 545 min realizados (intervalo descontado), 540 previstos, saldo +5', async () => {
      mover('2026-11-03T22:00:00Z');
      const r = await get(token, '/collaborator/espelho-ponto?competencia=2026-11');
      expect(r.status).toBe(200);
      const d = r.body.dias.find((x: any) => x.data === '2026-11-03');
      expect(d).toMatchObject({ minutosRealizados: 545, minutosPrevistos: 540, minutosAbonados: 0, pendente: false, saldoOperacionalMinutos: 5 });
      expect(d.batidas).toHaveLength(4);
      expect(r.body.dias.find((x: any) => x.data === '2026-11-07')).toMatchObject({ minutosPrevistos: 0 }); // sábado = folga na escala
      expect(r.body.totais).toMatchObject({ minutosRealizados: 545, minutosPrevistos: 540, saldoOperacionalMinutos: 5, diasPendentes: 0 });
      const ruim = await get(token, '/collaborator/espelho-ponto?competencia=2026-13');
      expect(ruim.status).toBe(400);
      return { http: `${r.status}/${ruim.status}`, efeito: 'cálculo confere com batidas do banco; sábado/domingo previsto 0' };
    });

    await rep.step('J1 diurna', 'banco de horas: ADMIN lança +120 e -30; COLLAB vê saldo; AppLog gravado', async () => {
      const l1 = await post(adminA, '/admin/banco-horas/lancamentos', { usuarioId: u.id, tipo: 'AJUSTE_MANUAL', minutosDelta: 120, dataReferencia: '2026-11-03', motivo: 'Horas extras aprovadas' });
      const l2 = await post(adminA, '/admin/banco-horas/lancamentos', { usuarioId: u.id, tipo: 'PAGAMENTO_HORAS', minutosDelta: -30, dataReferencia: '2026-11-03', motivo: 'Pagamento parcial' });
      const l3 = await post(adminA, '/admin/banco-horas/lancamentos', { usuarioId: u.id, tipo: 'AJUSTE_MANUAL', minutosDelta: 30, dataReferencia: '2026-12-02', motivo: 'Competência seguinte' });
      expect([l1.status, l2.status, l3.status]).toEqual([201, 201, 201]);
      const zero = await post(adminA, '/admin/banco-horas/lancamentos', { usuarioId: u.id, tipo: 'AJUSTE_MANUAL', minutosDelta: 0, dataReferencia: '2026-11-03', motivo: 'zero' });
      expect(zero.status).toBe(400);
      const rows = await prisma.lancamentoBancoHoras.findMany({ where: { usuarioId: u.id }, orderBy: { id: 'asc' } });
      expect(rows.map((x) => x.minutosDelta)).toEqual([120, -30, 30]);
      expect(rows.every((x) => x.restauranteId === A.id)).toBe(true);
      expect(await prisma.appLog.count({ where: { acao: 'LANCAMENTO_BANCO_HORAS_CRIADO', restauranteId: A.id, entidadeId: { in: rows.map((x) => x.id) } } })).toBe(3);
      const nov = await get(token, '/collaborator/banco-horas?competencia=2026-11');
      expect(nov.status).toBe(200);
      expect(nov.body).toMatchObject({ minutosMes: 90, minutosTotalLancado: 120 });
      const dez = await get(token, '/collaborator/banco-horas?competencia=2026-12');
      expect(dez.body).toMatchObject({ minutosMes: 30, minutosTotalLancado: 120 });
      return { http: '201x3/400/200', efeito: 'soma DB = 120; mês nov=90, dez=30; 3 AppLogs' };
    });
    await rep.step('J1 diurna', 'espelho incorpora banco: dia 03/11 saldo = 5 + 90 = 95', async () => {
      const r = await get(token, '/collaborator/espelho-ponto?competencia=2026-11');
      const d = r.body.dias.find((x: any) => x.data === '2026-11-03');
      expect(d).toMatchObject({ minutosBancoHoras: 90, saldoOperacionalMinutos: 95 });
      expect(d.lancamentos).toHaveLength(2);
      expect(r.body.totais).toMatchObject({ minutosBancoHoras: 90, saldoOperacionalMinutos: 95 });
      return { http: r.status, efeito: 'lançamentos aparecem no espelho e compõem o saldo' };
    });
  });

  it('J2 jornada noturna 18h->02h com virada de dia e de mês (31/10 -> 01/11)', async () => {
    const { u, token } = await colaborador('Colab Noturno', A.id);
    await rep.step('J2 noturna', 'escala 18:00-02:00 todos os dias', async () => {
      const r = await post(adminA, '/admin/escalas-trabalho', { usuarioId: u.id, ...escalaSemana('2026-10-01', '18:00', '02:00', []) });
      expect(r.status).toBe(201);
      return { http: r.status, efeito: 'escala noturna persistida' };
    });
    await rep.step('J2 noturna', 'ENTRADA 31/10 18:00 BRT', async () => {
      const r = await batida(token, '2026-10-31T21:00:00Z', { tipo: 'ENTRADA' });
      expect(r.status).toBe(201);
      const [row] = await dbBatidas(u.id);
      expect(dia(row.dataOperacional.toISOString())).toBe('2026-10-31');
      return { http: r.status, efeito: 'dataOperacional 2026-10-31' };
    });
    await rep.step('J2 noturna', 'PAUSA 22:00 BRT já em 01/11 UTC mantém a jornada de 31/10', async () => {
      const r = await batida(token, '2026-11-01T01:00:00Z', { tipo: 'PAUSA' });
      expect(r.status).toBe(201);
      const rows = await dbBatidas(u.id);
      expect(rows.map((x) => dia(x.dataOperacional.toISOString()))).toEqual(['2026-10-31', '2026-10-31']);
      return { http: r.status, efeito: 'dataOperacional continua 2026-10-31' };
    });
    await rep.step('J2 noturna', 'após meia-noite BRT: status mostra jornada aberta; nova ENTRADA => 400', async () => {
      mover('2026-11-01T03:10:00Z'); // 00:10 BRT de 01/11
      const st = await get(token, '/collaborator/ponto/status');
      expect(st.body.tiposDisponiveis).toEqual(['RETORNO']);
      expect(st.body.registrosHoje).toHaveLength(2);
      const dup = await batida(token, '2026-11-01T03:20:00Z', { tipo: 'ENTRADA' });
      expect(dup.status).toBe(400);
      expect(await dbBatidas(u.id)).toHaveLength(2);
      return { http: `${st.status}/${dup.status}`, efeito: 'jornada não é duplicada na virada do dia' };
    });
    await rep.step('J2 noturna', 'RETORNO 22:30 BRT e SAIDA 02:00 BRT de 01/11', async () => {
      const a = await batida(token, '2026-11-01T01:30:00Z', { tipo: 'RETORNO' });
      const b = await batida(token, '2026-11-01T05:00:00Z', { tipo: 'SAIDA' });
      expect([a.status, b.status]).toEqual([201, 201]);
      const rows = await dbBatidas(u.id);
      expect(rows.map((x) => x.tipo)).toEqual(['ENTRADA', 'PAUSA', 'RETORNO', 'SAIDA']);
      expect(rows.every((x) => dia(x.dataOperacional.toISOString()) === '2026-10-31')).toBe(true);
      return { http: '201/201', efeito: '4 registros, todos com dataOperacional 2026-10-31' };
    });
    await rep.step('J2 noturna', 'espelho 2026-10: 450 min (4h + 3h30), previsto 480, saldo -30', async () => {
      mover('2026-11-01T05:30:00Z');
      const out = await get(token, '/collaborator/espelho-ponto?competencia=2026-10');
      const d = out.body.dias.find((x: any) => x.data === '2026-10-31');
      expect(d).toMatchObject({ minutosRealizados: 450, minutosPrevistos: 480, pendente: false, saldoOperacionalMinutos: -30 });
      const nov = await get(token, '/collaborator/espelho-ponto?competencia=2026-11');
      expect(nov.body.dias.find((x: any) => x.data === '2026-11-01')).toMatchObject({ minutosRealizados: 0 });
      expect(out.body.totais.minutosRealizados + nov.body.totais.minutosRealizados).toBe(450); // sem contar em dois meses
      return { http: `${out.status}/${nov.status}`, efeito: 'horas só no mês da dataOperacional (outubro)' };
    });
    await rep.step('J2 noturna', 'nova jornada 01/11 18:00 BRT abre dataOperacional de novembro', async () => {
      const a = await batida(token, '2026-11-01T21:00:00Z', { tipo: 'ENTRADA' });
      const b = await batida(token, '2026-11-02T05:00:00Z', { tipo: 'SAIDA' });
      expect([a.status, b.status]).toEqual([201, 201]);
      const rows = await dbBatidas(u.id);
      expect(rows.slice(4).map((x) => dia(x.dataOperacional.toISOString()))).toEqual(['2026-11-01', '2026-11-01']);
      mover('2026-11-02T06:00:00Z');
      const nov = await get(token, '/collaborator/espelho-ponto?competencia=2026-11');
      expect(nov.body.dias.find((x: any) => x.data === '2026-11-01')).toMatchObject({ minutosRealizados: 480, minutosPrevistos: 480, saldoOperacionalMinutos: 0 });
      return { http: '201/201/200', efeito: '01/11 = 480 min, saldo 0' };
    });
  });

  it('J3 folgas, faltas e atestados no espelho (abono parcial, integral, rejeitado, pendente, cancelado)', async () => {
    const { u } = await colaborador('Colab Atestado', A.id);
    const esc = await post(adminA, '/admin/escalas-trabalho', { usuarioId: u.id, ...escalaSemana('2026-11-01') });
    expect(esc.status).toBe(201);
    const token = await login(app, u.email);
    const atestado = (body: object) => post(adminA, '/admin/atestados', { usuarioId: u.id, ...body });
    let parcial: number, integral: number, rejeitado: number, pendente: number, cancelado: number;

    await rep.step('J3 atestados', 'cria atestados PENDENTES; duplicado => 409', async () => {
      const mk = async (b: object) => { const r = await atestado(b); expect(r.status).toBe(201); expect(r.body.situacao).toBe('PENDENTE'); return r.body.id as number; };
      parcial = await mk({ inicio: '2026-11-05', fim: '2026-11-05', horaInicio: '08:00', horaFim: '12:00', motivo: 'Consulta' });
      integral = await mk({ inicio: '2026-11-09', fim: '2026-11-10', motivo: 'Atestado integral' });
      rejeitado = await mk({ inicio: '2026-11-11', fim: '2026-11-11', motivo: 'Será rejeitado' });
      pendente = await mk({ inicio: '2026-11-12', fim: '2026-11-12', motivo: 'Continua pendente' });
      cancelado = await mk({ inicio: '2026-11-13', fim: '2026-11-13', motivo: 'Será cancelado' });
      const dup = await atestado({ inicio: '2026-11-05', fim: '2026-11-05', horaInicio: '08:00', horaFim: '12:00', motivo: 'Consulta' });
      expect(dup.status).toBe(409);
      expect(await prisma.atestado.count({ where: { usuarioId: u.id } })).toBe(5);
      return { http: '201x5/409', efeito: '5 atestados PENDENTE no banco; duplicata barrada' };
    });
    await rep.step('J3 atestados', 'atestado PENDENTE ainda não abona o espelho', async () => {
      mover('2026-11-16T15:00:00Z');
      const r = await get(token, '/collaborator/espelho-ponto?competencia=2026-11');
      expect(r.body.dias.find((x: any) => x.data === '2026-11-05')).toMatchObject({ minutosAbonados: 0, saldoOperacionalMinutos: -540 });
      return { http: r.status, efeito: 'abono 0 enquanto PENDENTE' };
    });
    await rep.step('J3 atestados', 'ADMIN aprova parcial e integral, rejeita um; segunda decisão => 400', async () => {
      const a = await put(adminA, `/admin/atestados/${parcial}/decidir`, { situacao: 'APROVADO' });
      const b = await put(adminA, `/admin/atestados/${integral}/decidir`, { situacao: 'APROVADO' });
      const c = await put(adminA, `/admin/atestados/${rejeitado}/decidir`, { situacao: 'REJEITADO', observacao: 'Sem documento' });
      const d = await put(adminA, `/admin/atestados/${parcial}/decidir`, { situacao: 'REJEITADO' });
      expect([a.status, b.status, c.status, d.status]).toEqual([200, 200, 200, 400]);
      const rows = await prisma.atestado.findMany({ where: { usuarioId: u.id }, orderBy: { id: 'asc' } });
      expect(rows.map((x) => x.situacao)).toEqual(['APROVADO', 'APROVADO', 'REJEITADO', 'PENDENTE', 'PENDENTE']);
      expect(rows[0].decididoPorId).toBe(adminAId);
      expect(rows[2].decididoPorId).toBe(adminAId);
      expect(rows[3].decididoPorId).toBeNull();
      expect(await prisma.appLog.count({ where: { restauranteId: A.id, entidade: 'Atestado', acao: { in: ['ATESTADO_APROVADO', 'ATESTADO_REJEITADO'] }, entidadeId: { in: rows.map((x) => x.id) } } })).toBe(3);
      return { http: '200/200/200/400', efeito: 'situação persistida + 3 AppLogs; decisão única' };
    });
    await rep.step('J3 atestados', 'ADMIN aprova e depois cancela atestado: abono só enquanto aprovado', async () => {
      await put(adminA, `/admin/atestados/${cancelado}/decidir`, { situacao: 'APROVADO' }).expect(200);
      const antes = await get(token, '/collaborator/espelho-ponto?competencia=2026-11');
      expect(antes.body.dias.find((x: any) => x.data === '2026-11-13')).toMatchObject({ minutosAbonados: 540, saldoOperacionalMinutos: 0 });
      const c = await put(adminA, `/admin/atestados/${cancelado}/cancelar`);
      expect(c.status).toBe(200);
      expect((await prisma.atestado.findUnique({ where: { id: cancelado } }))?.situacao).toBe('CANCELADO');
      const depois = await get(token, '/collaborator/espelho-ponto?competencia=2026-11');
      expect(depois.body.dias.find((x: any) => x.data === '2026-11-13')).toMatchObject({ minutosAbonados: 0, saldoOperacionalMinutos: -540 });
      return { http: '200', efeito: 'abono 540 -> 0 após cancelamento' };
    });
    await rep.step('J3 atestados', 'ADMIN classifica FOLGA (04/11) e FALTA (06/11); FALTA notifica o colaborador uma vez', async () => {
      const f = await post(adminA, '/admin/ausencias/classificar', { usuarioId: u.id, data: '2026-11-04', tipo: 'FOLGA', motivo: 'Folga autorizada' });
      const t = await post(adminA, '/admin/ausencias/classificar', { usuarioId: u.id, data: '2026-11-06', tipo: 'FALTA' });
      const t2 = await post(adminA, '/admin/ausencias/classificar', { usuarioId: u.id, data: '2026-11-06', tipo: 'FALTA', motivo: 'reclassificação idêntica' });
      expect([f.status, t.status, t2.status]).toEqual([201, 201, 201]);
      expect(await prisma.classificacaoAusencia.count({ where: { usuarioId: u.id } })).toBe(2);
      expect(await prisma.notificacao.count({ where: { usuarioId: u.id, tipo: 'CLASSIFICACAO_FALTA' } })).toBe(1);
      return { http: '201x3', efeito: '2 classificações (upsert), 1 notificação de falta' };
    });
    await rep.step('J3 atestados', 'espelho: cada dia reflete folga/falta/abono; totais conferem', async () => {
      const r = await get(token, '/collaborator/espelho-ponto?competencia=2026-11');
      const d = (data: string) => r.body.dias.find((x: any) => x.data === data);
      expect(d('2026-11-04')).toMatchObject({ classificacao: expect.objectContaining({ tipo: 'FOLGA' }), minutosPrevistos: 0, saldoOperacionalMinutos: 0 });
      expect(d('2026-11-05')).toMatchObject({ minutosAbonados: 240, saldoOperacionalMinutos: -300 });
      expect(d('2026-11-06')).toMatchObject({ classificacao: expect.objectContaining({ tipo: 'FALTA' }), saldoOperacionalMinutos: -540 });
      expect(d('2026-11-08')).toMatchObject({ minutosPrevistos: 0 }); // domingo: folga da escala
      expect(d('2026-11-09')).toMatchObject({ minutosAbonados: 540, saldoOperacionalMinutos: 0 });
      expect(d('2026-11-10')).toMatchObject({ minutosAbonados: 540, saldoOperacionalMinutos: 0 });
      expect(d('2026-11-11')).toMatchObject({ minutosAbonados: 0, saldoOperacionalMinutos: -540 }); // rejeitado
      expect(d('2026-11-12')).toMatchObject({ minutosAbonados: 0, saldoOperacionalMinutos: -540 }); // pendente
      expect(r.body.totais).toMatchObject({ minutosAbonados: 1320, minutosPrevistos: 4860, saldoOperacionalMinutos: -3540, diasPendentes: 0 });
      return { http: r.status, efeito: '9 jornadas de 540 minutos, 1320 abonados, saldo -3540' };
    });
  });

  it('J4 concorrência: batidas e atestados simultâneos não duplicam', async () => {
    const { u, token } = await colaborador('Colab Concorrente', A.id);
    const { u: u2, token: token2 } = await colaborador('Colab Concorrente 2', A.id);
    mover('2026-11-02T11:00:00Z');
    await rep.step('J4 concorrência', '8 ENTRADAs simultâneas do mesmo colaborador => 1x201 e 7x400', async () => {
      const rs = await Promise.all(Array.from({ length: 8 }, () => post(token, '/collaborator/ponto/registrar', { tipo: 'ENTRADA' })));
      const codes = rs.map((r) => r.status).sort();
      expect(codes.filter((c) => c === 201)).toHaveLength(1);
      expect(codes.filter((c) => c === 400)).toHaveLength(7);
      expect(await dbBatidas(u.id)).toHaveLength(1);
      return { http: '1x201 + 7x400', efeito: 'lock advisory: exatamente 1 registro no banco' };
    });
    await rep.step('J4 concorrência', 'dois colaboradores batendo ao mesmo tempo não se bloqueiam', async () => {
      const [a, b] = await Promise.all([post(token2, '/collaborator/ponto/registrar', { tipo: 'ENTRADA' }), get(token2, '/collaborator/ponto/status')]);
      expect(a.status).toBe(201);
      expect(b.status).toBe(200);
      expect(await dbBatidas(u2.id)).toHaveLength(1);
      return { http: '201/200', efeito: '1 registro para o 2º colaborador' };
    });
    await rep.step('J4 concorrência', '6 criações idênticas de atestado => 1x201 e 5x409', async () => {
      const body = { usuarioId: u.id, inicio: '2026-11-20', fim: '2026-11-20', motivo: 'Corrida de criação' };
      const rs = await Promise.all(Array.from({ length: 6 }, () => post(adminA, '/admin/atestados', body)));
      const codes = rs.map((r) => r.status);
      expect(codes.filter((c) => c === 201)).toHaveLength(1);
      expect(codes.filter((c) => c === 409)).toHaveLength(5);
      expect(await prisma.atestado.count({ where: { usuarioId: u.id } })).toBe(1);
      return { http: '1x201 + 5x409', efeito: 'unique da solicitação evita duplicidade' };
    });
  });

  it('J5 isolamento multi-tenant e RBAC do ponto', async () => {
    const a = await colaborador('Colab Iso A', A.id);
    const b = await colaborador('Colab Iso B', B.id);
    await post(adminB, '/admin/escalas-trabalho', { usuarioId: b.u.id, ...escalaSemana('2026-11-01') }).expect(201);
    mover('2026-11-03T11:00:00Z');
    await rep.step('J5 isolamento', 'cada colaborador registra no próprio restaurante', async () => {
      const ra = await post(a.token, '/collaborator/ponto/registrar', { tipo: 'ENTRADA' });
      const rb = await post(b.token, '/collaborator/ponto/registrar', { tipo: 'ENTRADA' });
      expect([ra.status, rb.status]).toEqual([201, 201]);
      expect((await dbBatidas(a.u.id))[0].restauranteId).toBe(A.id);
      expect((await dbBatidas(b.u.id))[0].restauranteId).toBe(B.id);
      const ha = await get(a.token, '/collaborator/ponto/historico');
      expect(ha.body.map((x: any) => x.usuarioId)).toEqual([a.u.id]);
      return { http: '201/201', efeito: 'registros com restauranteId distintos; histórico só do próprio' };
    });
    await rep.step('J5 isolamento', 'ADMIN A não cria escala/atestado/banco/ausência para usuário do restaurante B => 404', async () => {
      const e = await post(adminA, '/admin/escalas-trabalho', { usuarioId: b.u.id, ...escalaSemana('2026-12-01') });
      const t = await post(adminA, '/admin/atestados', { usuarioId: b.u.id, inicio: '2026-11-03', fim: '2026-11-03', motivo: 'cross-tenant' });
      const l = await post(adminA, '/admin/banco-horas/lancamentos', { usuarioId: b.u.id, tipo: 'AJUSTE_MANUAL', minutosDelta: 60, dataReferencia: '2026-11-03', motivo: 'cross-tenant' });
      const x = await post(adminA, '/admin/ausencias/classificar', { usuarioId: b.u.id, data: '2026-11-03', tipo: 'FALTA' });
      expect([e.status, t.status, l.status, x.status]).toEqual([404, 404, 404, 404]);
      expect(await prisma.escalaTrabalho.count({ where: { usuarioId: b.u.id, restauranteId: A.id } })).toBe(0);
      expect(await prisma.atestado.count({ where: { usuarioId: b.u.id } })).toBe(0);
      expect(await prisma.lancamentoBancoHoras.count({ where: { usuarioId: b.u.id } })).toBe(0);
      expect(await prisma.classificacaoAusencia.count({ where: { usuarioId: b.u.id } })).toBe(0);
      return { http: '404x4', efeito: 'nenhuma linha criada em nome do restaurante A' };
    });
    await rep.step('J5 isolamento', 'ADMIN A não lista dados de B nem escolhendo restauranteId na query', async () => {
      const l = await get(adminA, `/admin/banco-horas/lancamentos?usuarioId=${b.u.id}`);
      const e = await get(adminA, `/admin/escalas-trabalho?restauranteId=${B.id}`);
      expect(l.status).toBe(200);
      expect(l.body).toEqual([]);
      expect(e.status).toBe(200);
      expect(e.body.every((x: any) => x.restauranteId === A.id)).toBe(true);
      expect(e.body.some((x: any) => x.usuarioId === b.u.id)).toBe(false);
      return { http: '200/200', efeito: 'listas filtradas pelo restaurante do token' };
    });
    await rep.step('J5 isolamento', 'espelho do colaborador A não contém batidas de B', async () => {
      const r = await get(a.token, '/collaborator/espelho-ponto?competencia=2026-11');
      const total = r.body.dias.reduce((n: number, d: any) => n + d.batidas.length, 0);
      expect(total).toBe(1);
      expect(r.body.dias.flatMap((d: any) => d.batidas).every((x: any) => x.usuarioId === a.u.id && x.restauranteId === A.id)).toBe(true);
      return { http: r.status, efeito: '1 batida, só do próprio usuário' };
    });
    await rep.step('J5 rbac', 'COLLABORATOR em rotas administrativas => 403 e nada persistido', async () => {
      const antes = await prisma.lancamentoBancoHoras.count({ where: { restauranteId: A.id } });
      const rs = await Promise.all([
        post(a.token, '/admin/banco-horas/lancamentos', { usuarioId: a.u.id, tipo: 'AJUSTE_MANUAL', minutosDelta: 600, dataReferencia: '2026-11-03', motivo: 'auto-concessão' }),
        post(a.token, '/admin/escalas-trabalho', { usuarioId: a.u.id, ...escalaSemana('2026-11-01') }),
        post(a.token, '/admin/atestados', { usuarioId: a.u.id, inicio: '2026-11-03', fim: '2026-11-03', motivo: 'x' }),
        put(a.token, '/admin/atestados/1/decidir', { situacao: 'APROVADO' }),
        get(a.token, '/admin/ausencias'),
        get(a.token, '/admin/logs'),
      ]);
      expect(rs.map((r) => r.status)).toEqual([403, 403, 403, 403, 403, 403]);
      expect(await prisma.lancamentoBancoHoras.count({ where: { restauranteId: A.id } })).toBe(antes);
      return { http: '403x6', efeito: 'contagem de lançamentos inalterada' };
    });
    await rep.step('J5 rbac', 'SUPER_ADMIN não usa rotas de colaborador; ADMIN não lê logs globais', async () => {
      const s = await get(superT, `/collaborator/ponto/status?restauranteId=${A.id}`);
      const l = await get(adminA, '/admin/logs');
      expect([s.status, l.status]).toEqual([403, 403]);
      return { http: '403/403', efeito: 'papéis respeitados' };
    });
  });

  it('J7 banco colaborador retorna semana completa entre competências e nega acesso cruzado', async () => {
    const a = await colaborador('Colab Semana HTTP A', A.id);
    const b = await colaborador('Colab Semana HTTP B', B.id);
    expect((await post(adminA, '/admin/escalas-trabalho', { usuarioId: a.u.id, ...escalaSemana('2026-10-01', '08:00', '16:00', [0, 2, 3, 4, 5, 6]) })).status).toBe(201);
    await prisma.registroPonto.createMany({ data: [
      { usuarioId: a.u.id, restauranteId: A.id, tipo: 'ENTRADA', registradoEm: new Date('2026-10-26T11:00:00Z'), dataOperacional: new Date('2026-10-26T00:00:00Z') },
      { usuarioId: a.u.id, restauranteId: A.id, tipo: 'SAIDA', registradoEm: new Date('2026-10-26T19:00:00Z'), dataOperacional: new Date('2026-10-26T00:00:00Z') },
    ] });
    expect((await post(adminA, '/admin/banco-horas/lancamentos', { usuarioId: a.u.id, tipo: 'AJUSTE_MANUAL', minutosDelta: 30, dataReferencia: '2026-10-26', motivo: 'Ajuste semanal' })).status).toBe(201);
    mover('2026-11-10T12:00:00Z');
    const proprio = await get(a.token, '/collaborator/banco-horas?competencia=2026-11');
    expect(proprio.status).toBe(200);
    expect(proprio.body.semanas).toContainEqual(expect.objectContaining({ inicio: '2026-10-26', fim: '2026-11-01', minutosPrevistos: 480, minutosRealizados: 480, minutosBancoHoras: 30, pendente: false, saldoOperacionalMinutos: 30 }));
    expect(proprio.body.semanas).toContainEqual(expect.objectContaining({ inicio: '2026-11-09', fim: '2026-11-15', pendente: true, saldoOperacionalMinutos: null }));
    const cruzado = await get(b.token, '/collaborator/banco-horas?competencia=2026-11');
    expect(cruzado.status).toBe(200);
    expect(cruzado.body.semanas.find((semana: any) => semana.inicio === '2026-10-26')).toMatchObject({ minutosRealizados: 0, minutosBancoHoras: 0 });
  });

  it('J8 RH audita inserir, corrigir e remover', async () => {
    const t = await mkTenant(prisma, 'E2E Correcoes'); const admin = await mkUser(prisma, 'Admin Correcoes', UserRole.ADMIN, t.id); const adminT = await login(app, admin.email); const colab = await colaborador('Colab Correcoes', t.id);
    const corpo = { usuarioId: colab.u.id, tipo: 'ENTRADA', registradoEm: '2026-11-04T08:00:00-03:00', motivo: 'Batida esquecida' };
    expect((await post(superT, '/admin/ponto/batidas', corpo)).status).toBe(403);
    const criado = await post(superT, `/admin/ponto/batidas?restauranteId=${t.id}`, corpo); expect(criado.status).toBe(201); const id = criado.body.id;
    expect((await get(superT, `/admin/ponto/batidas?usuarioId=${colab.u.id}&data=2026-11-04`)).status).toBe(403);
    expect((await get(superT, `/admin/ponto/batidas?restauranteId=${t.id}&usuarioId=${colab.u.id}&data=2026-11-04`)).status).toBe(200);
    const patchBody = { versao: 1, motivo: 'Virada conferida', registradoEm: '2026-11-04T09:00:00-03:00' };
    expect((await patch(superT, `/admin/ponto/batidas/${id}`, patchBody)).status).toBe(403);
    const corrida = await Promise.all([patch(superT, `/admin/ponto/batidas/${id}?restauranteId=${t.id}`, patchBody), patch(superT, `/admin/ponto/batidas/${id}?restauranteId=${t.id}`, patchBody)]);
    expect(corrida.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(await prisma.correcaoPonto.count({ where: { registroPontoId: id, acao: 'CORRIGIR' } })).toBe(1);
    expect((await prisma.registroPonto.findUnique({ where: { id } }))?.versao).toBe(2);
    expect((await del(superT, `/admin/ponto/batidas/${id}?restauranteId=${t.id}`, { versao: 2, motivo: 'Duplicada' })).status).toBe(200);
    const outro = await post(adminT, '/admin/ponto/batidas', corpo); expect(outro.status).toBe(201); const outroId = outro.body.id;
    const listaExterna = await get(adminB, `/admin/ponto/batidas?restauranteId=${t.id}&usuarioId=${colab.u.id}&data=2026-11-04`); expect(listaExterna.status).toBe(200); expect(listaExterna.body).toEqual([]);
    expect((await patch(adminB, `/admin/ponto/batidas/${outroId}?restauranteId=${t.id}`, patchBody)).status).toBe(404);
    expect((await del(adminB, `/admin/ponto/batidas/${outroId}?restauranteId=${t.id}`, { versao: 1, motivo: 'x' })).status).toBe(404);
    expect((await post(adminB, '/admin/ponto/batidas', corpo)).status).toBe(404);
  });

  it('J7 RH consulta espelho individual e resumo do time sem mutar dados', async () => {
    const rh = await mkTenant(prisma, 'E2E RH Espelho');
    const admin = await mkUser(prisma, 'Admin RH Espelho', UserRole.ADMIN, rh.id);
    const adminRh = await login(app, admin.email);
    const primeiro = await colaborador('RH Espelho Primeiro', rh.id);
    const segundo = await colaborador('RH Espelho Segundo', rh.id);
    const externo = await colaborador('RH Espelho Externo', B.id);
    await post(adminRh, '/admin/escalas-trabalho', { usuarioId: primeiro.u.id, ...escalaSemana('2026-10-01', '18:00', '02:00', []) }).expect(201);
    await post(adminRh, '/admin/escalas-trabalho', { usuarioId: segundo.u.id, ...escalaSemana('2026-10-01') }).expect(201);
    // Cada batida avança o relógio do teste. A consulta deve ocorrer após a saída de 01/11.
    await batida(segundo.token, '2026-10-30T11:00:00Z', { tipo: 'ENTRADA' }).expect(201);
    await batida(primeiro.token, '2026-10-31T21:00:00Z', { tipo: 'ENTRADA' }).expect(201);
    await batida(primeiro.token, '2026-11-01T05:00:00Z', { tipo: 'SAIDA' }).expect(201);
    const antes = await prisma.registroPonto.count({ where: { restauranteId: rh.id } });

    const individual = await get(adminRh, `/admin/espelho-ponto?competencia=2026-10&usuarioId=${primeiro.u.id}`);
    expect(individual.status).toBe(200);
    expect(individual.body.dias.find((x: any) => x.data === '2026-10-31')).toMatchObject({ minutosRealizados: 480, pendente: false });
    expect(individual.body.totais).toMatchObject({ minutosPrevistos: 31 * 480, minutosRealizados: 480, saldoOperacionalMinutos: -30 * 480 });
    expect((await get(superT, `/admin/espelho-ponto?restauranteId=${rh.id}&competencia=2026-10&usuarioId=${primeiro.u.id}`)).status).toBe(200);
    expect((await get(primeiro.token, `/admin/espelho-ponto?competencia=2026-10&usuarioId=${primeiro.u.id}`)).status).toBe(403);
    expect((await get(adminRh, `/admin/espelho-ponto?competencia=2026-10&usuarioId=${externo.u.id}`)).status).toBe(404);

    const resumo = await get(adminRh, '/admin/espelho-ponto/resumo?competencia=2026-10');
    expect(resumo.status).toBe(200);
    expect(resumo.body).toMatchObject({ competencia: '2026-10', totalColaboradores: 2, totalPendentes: 1 });
    expect(resumo.body.colaboradores).toEqual(expect.arrayContaining([
      expect.objectContaining({ usuarioId: primeiro.u.id, nome: primeiro.u.nome, pendente: false, ...individual.body.totais }),
      expect.objectContaining({ usuarioId: segundo.u.id, nome: segundo.u.nome, pendente: true, diasPendentes: 1, saldoOperacionalMinutos: null }),
    ]));
    expect(resumo.body.colaboradores.some((x: any) => x.usuarioId === externo.u.id)).toBe(false);
    expect(await prisma.registroPonto.count({ where: { restauranteId: rh.id } })).toBe(antes);
  });

  it('J9 modelos: lote HTTP preserva tenant, idempotência, concorrência e snapshot', async () => {
    const t = await mkTenant(prisma, 'E2E Modelos');
    const admin = await mkUser(prisma, 'Admin Modelos', UserRole.ADMIN, t.id);
    const adminT = await login(app, admin.email);
    const u1 = await colaborador('Modelo Um', t.id);
    const u2 = await colaborador('Modelo Dois', t.id);
    const externo = await colaborador('Modelo Externo', B.id);
    const dias = [{ diaSemana: 1, trabalha: true, entradaPrevista: '08:00', saidaPrevista: '17:00', intervaloInicio: '12:00', intervaloFim: '13:00' }];
    const modelo = await post(adminT, '/admin/modelos-jornada', { nome: 'Modelo HTTP', dias });
    expect(modelo.status).toBe(201);
    const corpo = { modeloId: modelo.body.id, usuarioIds: [u1.u.id, u2.u.id], vigenciaInicio: '2026-11-01', chaveIdempotencia: 'j9-idempotente' };
    expect((await post(adminB, '/admin/modelos-jornada/atribuicoes', corpo)).status).toBe(404);
    expect(await prisma.atribuicaoJornada.count({ where: { restauranteId: B.id } })).toBe(0);
    expect((await post(superT, '/admin/modelos-jornada/atribuicoes', corpo)).status).toBe(403);
    expect((await post(superT, `/admin/modelos-jornada/atribuicoes?restauranteId=${t.id}`, corpo)).status).toBe(201);
    const replay = await post(superT, `/admin/modelos-jornada/atribuicoes?restauranteId=${t.id}`, corpo);
    expect(replay.status).toBe(201);
    expect(replay.body).toHaveLength(2);
    expect((await post(superT, `/admin/modelos-jornada/atribuicoes?restauranteId=${t.id}`, { ...corpo, vigenciaInicio: '2026-11-02' })).status).toBe(409);
    expect(await prisma.atribuicaoJornada.count({ where: { restauranteId: t.id } })).toBe(2);
    expect((await post(adminT, '/admin/modelos-jornada/atribuicoes', { ...corpo, chaveIdempotencia: 'j9-invalido', usuarioIds: [u1.u.id, externo.u.id], vigenciaInicio: '2026-12-01' })).status).toBe(400);
    expect(await prisma.atribuicaoJornada.count({ where: { restauranteId: t.id } })).toBe(2);
    const futuro = await post(adminT, `/admin/modelos-jornada/${modelo.body.id}/versoes`, { nome: 'Modelo HTTP', dias: [{ ...dias[0], entradaPrevista: '09:00' }] });
    expect(futuro.status).toBe(201);
    const snapshot = await prisma.atribuicaoJornada.findFirst({ where: { restauranteId: t.id, usuarioId: u1.u.id }, include: { dias: true } });
    expect(snapshot).toMatchObject({ modeloVersao: 1 });
    expect(snapshot?.dias[0]).toMatchObject({ entradaPrevista: '08:00' });
    const concorrente = await colaborador('Modelo Concorrente', t.id);
    const concorrenteCorpo = { modeloId: futuro.body.id, usuarioIds: [concorrente.u.id], vigenciaInicio: '2026-12-01', chaveIdempotencia: 'j9-concorrente' };
    const corrida = await Promise.all([post(adminT, '/admin/modelos-jornada/atribuicoes', concorrenteCorpo), post(adminT, '/admin/modelos-jornada/atribuicoes', concorrenteCorpo)]);
    expect(corrida.map((r) => r.status)).toEqual([201, 201]);
    expect(await prisma.atribuicaoJornada.count({ where: { restauranteId: t.id, usuarioId: concorrente.u.id } })).toBe(1);
    expect((await post(adminT, '/admin/modelos-jornada/atribuicoes', { ...concorrenteCorpo, chaveIdempotencia: 'j9-overlap' })).status).toBe(409);
    const semanal = await colaborador('Modelo Troca Semanal', t.id);
    const diasUteis = [1, 2, 3, 4, 5].map((diaSemana) => ({ diaSemana, trabalha: true, entradaPrevista: '08:00', saidaPrevista: '16:00' }));
    const primeiroModelo = await post(adminT, '/admin/modelos-jornada', { nome: 'Modelo 8h semanal', dias: diasUteis });
    const segundoModelo = await post(adminT, '/admin/modelos-jornada', { nome: 'Modelo 9h semanal', dias: diasUteis.map((dia) => ({ ...dia, saidaPrevista: '17:00' })) });
    expect([primeiroModelo.status, segundoModelo.status]).toEqual([201, 201]);
    expect((await post(adminT, '/admin/modelos-jornada/atribuicoes', { modeloId: primeiroModelo.body.id, usuarioIds: [semanal.u.id], vigenciaInicio: '2026-11-01', vigenciaFim: '2026-11-11', chaveIdempotencia: 'j9-semana-8h' })).status).toBe(201);
    expect((await post(adminT, '/admin/modelos-jornada/atribuicoes', { modeloId: segundoModelo.body.id, usuarioIds: [semanal.u.id], vigenciaInicio: '2026-11-12', chaveIdempotencia: 'j9-semana-9h' })).status).toBe(201);
    mover('2026-11-16T12:00:00Z');
    const espelhoSemanal = await get(adminT, `/admin/espelho-ponto?competencia=2026-11&usuarioId=${semanal.u.id}`);
    expect(espelhoSemanal.status).toBe(200);
    expect(espelhoSemanal.body.semanas).toContainEqual(expect.objectContaining({ inicio: '2026-11-09', fim: '2026-11-15', minutosPrevistos: 2_520, saldoOperacionalMinutos: -2_520 }));
    await putSuper(superT, t.id, { moduloPonto: false }).expect(200);
    expect((await post(adminT, '/admin/modelos-jornada', { nome: 'Negado', dias })).status).toBe(403);
  });

  it('J10 exceções: fixture PostgreSQL cobre hash, conflito, cancelamento, isolamento e SUPER_ADMIN', async () => {
    const t = await mkTenant(prisma, 'E2E Excecoes');
    const admin = await mkUser(prisma, 'Admin Excecoes', UserRole.ADMIN, t.id);
    const adminT = await login(app, admin.email);
    const colab = await colaborador('Colab Excecoes', t.id);
    const externo = await colaborador('Colab Excecoes Externo', B.id);
    const corpo = { usuarioId: colab.u.id, data: '2026-11-20', trabalha: true, entradaPrevista: '09:00', saidaPrevista: '18:00', chaveIdempotencia: 'j10-excecao' };
    expect((await post(superT, '/admin/jornada-excecoes', corpo)).status).toBe(403);
    expect((await post(superT, `/admin/jornada-excecoes?restauranteId=${t.id}`, corpo)).status).toBe(201);
    const esperada = createHash('sha256').update(JSON.stringify({ data: corpo.data, trabalha: corpo.trabalha, entradaPrevista: corpo.entradaPrevista, saidaPrevista: corpo.saidaPrevista, modalidadeIntervalo: 'SEM_INTERVALO', intervaloInicio: null, intervaloFim: null, intervaloMinimoMinutos: null, intervaloReferenciaMinutos: null, intervaloMaximoMinutos: null })).digest('hex');
    const criada = await prisma.jornadaExcecao.findFirstOrThrow({ where: { restauranteId: t.id, chaveIdempotencia: corpo.chaveIdempotencia } });
    expect(criada.payloadHash).toBe(esperada);
    expect((await post(adminT, '/admin/jornada-excecoes', corpo)).status).toBe(201);
    expect((await post(adminT, '/admin/jornada-excecoes', { ...corpo, data: '2026-11-21' })).status).toBe(409);
    expect((await post(adminT, '/admin/jornada-excecoes', { ...corpo, chaveIdempotencia: 'j10-conflito' })).status).toBe(409);
    expect((await post(adminT, '/admin/jornada-excecoes', { ...corpo, usuarioId: externo.u.id, chaveIdempotencia: 'j10-externo' })).status).toBe(404);
    expect((await del(adminT, `/admin/jornada-excecoes/${criada.id}`)).status).toBe(200);
    expect((await post(adminT, '/admin/jornada-excecoes', { ...corpo, chaveIdempotencia: 'j10-reativada' })).status).toBe(201);
    expect(await prisma.jornadaExcecao.count({ where: { restauranteId: t.id, usuarioId: colab.u.id, data: new Date('2026-11-20T00:00:00.000Z') } })).toBe(2);
    expect(await prisma.appLog.count({ where: { restauranteId: t.id, entidade: 'JornadaExcecao', acao: { in: ['SALVAR_EXCECAO_JORNADA', 'CANCELAR_EXCECAO_JORNADA'] } } })).toBe(3);
  });

  it('J11 cancela intervalo finito, preserva sucessora independente e audita', async () => {
    mover('2026-10-01T12:00:00Z');
    const t = await mkTenant(prisma, 'E2E Cancelamento Escala');
    const admin = await mkUser(prisma, 'Admin Cancela Escala', UserRole.ADMIN, t.id);
    const adminT = await login(app, admin.email);
    const colab = await colaborador('Colab Cancela Escala', t.id);
    const anterior = await post(adminT, '/admin/escalas-trabalho', { usuarioId: colab.u.id, ...escalaSemana('2026-11-01', '08:00', '17:00'), vigenciaFim: '2026-11-30' });
    expect(anterior.status).toBe(201);
    const futura = await post(adminT, '/admin/escalas-trabalho', { usuarioId: colab.u.id, ...escalaSemana('2026-12-01', '09:00', '18:00'), vigenciaFim: '2026-12-10' });
    expect(futura.status).toBe(201);
    const sucessora = await post(adminT, '/admin/escalas-trabalho', { usuarioId: colab.u.id, ...escalaSemana('2026-12-11', '10:00', '19:00') });
    expect(sucessora.status).toBe(201);
    const excecao = await post(adminT, '/admin/jornada-excecoes', { usuarioId: colab.u.id, data: '2026-12-02', trabalha: true, entradaPrevista: '10:00', saidaPrevista: '16:00', chaveIdempotencia: 'j11-excecao' });
    expect(excecao.status).toBe(201);
    expect((await del(adminT, `/admin/escalas-trabalho/${futura.body.id}`)).status).toBe(200);
    expect((await prisma.escalaTrabalho.findUniqueOrThrow({ where: { id: anterior.body.id } })).vigenciaFim).toEqual(new Date('2026-12-10T00:00:00.000Z'));
    expect(await prisma.escalaTrabalho.findUnique({ where: { id: futura.body.id } })).toBeNull();
    expect(await prisma.escalaTrabalho.findUniqueOrThrow({ where: { id: sucessora.body.id } })).toMatchObject({ vigenciaInicio: new Date('2026-12-11T00:00:00.000Z'), vigenciaFim: null });
    expect(await prisma.appLog.count({ where: { restauranteId: t.id, entidadeId: futura.body.id, acao: 'CANCELAR_ESCALA_TRABALHO' } })).toBe(1);
    mover('2026-12-12T12:00:00Z');
    const espelho = await get(adminT, `/admin/espelho-ponto?competencia=2026-12&usuarioId=${colab.u.id}`);
    expect(espelho.status).toBe(200);
    expect(espelho.body.dias.find((x: any) => x.data === '2026-12-01')).toMatchObject({ minutosPrevistos: 540 });
    expect(espelho.body.dias.find((x: any) => x.data === '2026-12-02')).toMatchObject({ minutosPrevistos: 360 });
    expect(espelho.body.dias.find((x: any) => x.data === '2026-12-03')).toMatchObject({ minutosPrevistos: 540 });
    expect(espelho.body.dias.find((x: any) => x.data === '2026-12-11')).toMatchObject({ minutosPrevistos: 540 });
  });

  it('J12 calendário: planejado x realizado, modelo/vigência, exceção, folga, overnight, conflitos, filtros, tenants, RBAC, módulo e SUPER_ADMIN', async () => {
    mover('2026-10-01T12:00:00Z');
    const areaA = await prisma.area.create({ data: { nome: 'Área Calendário A', restauranteId: A.id } });
    const areaB = await prisma.area.create({ data: { nome: 'Área Calendário B', restauranteId: B.id } });
    const ca = await colaborador('Colab Calendário A', A.id);
    const cb = await colaborador('Colab Calendário B', B.id);
    await prisma.areaColaborador.createMany({ data: [{ areaId: areaA.id, usuarioId: ca.u.id }, { areaId: areaB.id, usuarioId: cb.u.id }] });
    const dias = [1, 2, 3, 4, 5].map((diaSemana) => ({ diaSemana, trabalha: true, entradaPrevista: '08:00', saidaPrevista: '17:00' }));
    const modelo = await post(adminA, '/admin/modelos-jornada', { nome: 'Calendário Modelo', dias: [...dias, { diaSemana: 6, trabalha: true, entradaPrevista: '18:00', saidaPrevista: '02:00' }] });
    expect(modelo.status).toBe(201);
    expect((await post(adminA, '/admin/modelos-jornada/atribuicoes', { modeloId: modelo.body.id, usuarioIds: [ca.u.id], vigenciaInicio: '2026-11-01', chaveIdempotencia: 'j12-modelo' })).status).toBe(201);
    await prisma.escalaTrabalho.create({ data: { usuarioId: cb.u.id, restauranteId: B.id, nome: 'Calendário B', vigenciaInicio: new Date('2026-11-01T00:00:00Z'), criadoPorId: adminAId, dias: { create: dias } } });
    expect((await post(adminA, '/admin/jornada-excecoes', { usuarioId: ca.u.id, data: '2026-11-04', trabalha: true, entradaPrevista: '09:00', saidaPrevista: '18:00', chaveIdempotencia: 'j12-excecao' })).status).toBe(201);
    expect((await post(adminA, '/admin/jornada-excecoes', { usuarioId: ca.u.id, data: '2026-11-05', trabalha: false, chaveIdempotencia: 'j12-folga' })).status).toBe(201);
    await prisma.classificacaoAusencia.createMany({ data: [{ restauranteId: A.id, usuarioId: ca.u.id, data: new Date('2026-11-04T00:00:00Z'), tipo: 'FALTA', classificadoPorId: adminAId }, { restauranteId: A.id, usuarioId: ca.u.id, data: new Date('2026-11-05T00:00:00Z'), tipo: 'FOLGA', classificadoPorId: adminAId }] });
    expect((await batida(ca.token, '2026-11-03T11:00:00Z', { tipo: 'ENTRADA' })).status).toBe(201);
    expect((await batida(ca.token, '2026-11-03T20:00:00Z', { tipo: 'SAIDA' })).status).toBe(201);
    const antes = await prisma.registroPonto.count();
    const proprio = await get(adminA, '/admin/espelho-ponto/calendario?competencia=2026-11');
    expect(proprio.status).toBe(200);
    expect(proprio.body.colaboradores.map((item: any) => item.usuarioId)).toEqual(expect.arrayContaining([ca.u.id]));
    expect(proprio.body.colaboradores.map((item: any) => item.usuarioId)).not.toContain(cb.u.id);
    const calendario = proprio.body.colaboradores.find((item: any) => item.usuarioId === ca.u.id);
    expect(calendario.dias.find((item: any) => item.data === '2026-11-03')).toMatchObject({ minutosPrevistos: 540, minutosRealizados: 540, pendente: false, fonteJornada: { tipo: 'MODELO', modeloId: modelo.body.id, versao: 1 }, vigencia: { inicio: '2026-11-01', fim: null } });
    expect(calendario.dias.find((item: any) => item.data === '2026-11-04')).toMatchObject({ minutosPrevistos: 540, excecao: true, pendente: false, conflitos: { ativo: true, motivos: ['EXCECAO_INCOMPATIVEL_COM_AUSENCIA'] } });
    expect(calendario.dias.find((item: any) => item.data === '2026-11-05')).toMatchObject({ minutosPrevistos: 0, excecao: true, classificacao: { tipo: 'FOLGA' } });
    expect(calendario.dias.find((item: any) => item.data === '2026-11-07')).toMatchObject({ minutosPrevistos: 480, overnight: true });
    expect(await prisma.registroPonto.count()).toBe(antes);
    const area = await get(adminA, `/admin/espelho-ponto/calendario?competencia=2026-11&areaId=${areaA.id}`);
    const externo = await get(adminA, `/admin/espelho-ponto/calendario?competencia=2026-11&usuarioId=${cb.u.id}`);
    const semToken = await api(app).get('/api/v1/admin/espelho-ponto/calendario?competencia=2026-11');
    const colaboradorNegado = await get(ca.token, '/admin/espelho-ponto/calendario?competencia=2026-11');
    expect([area.status, externo.status, semToken.status, colaboradorNegado.status]).toEqual([200, 404, 401, 403]);
    expect(area.body.colaboradores.map((item: any) => item.usuarioId)).toEqual([ca.u.id]);
    const superSemTenant = await get(superT, '/admin/espelho-ponto/calendario?competencia=2026-11');
    const superA = await get(superT, `/admin/espelho-ponto/calendario?competencia=2026-11&restauranteId=${A.id}`);
    const superC = await get(superT, `/admin/espelho-ponto/calendario?competencia=2026-11&restauranteId=${C.id}`);
    expect([superSemTenant.status, superA.status, superC.status]).toEqual([403, 200, 403]);
    expect(superA.body.colaboradores.map((item: any) => item.usuarioId)).toContain(ca.u.id);
    expect(superA.body.colaboradores.find((item: any) => item.usuarioId === ca.u.id).dias.find((item: any) => item.data === '2026-11-04').conflitos).toEqual({ ativo: true, motivos: ['EXCECAO_INCOMPATIVEL_COM_AUSENCIA'] });
  });

  it('J6 governança: módulo desativado bloqueia API, preserva dados, AppLog auditável, SUPER_ADMIN respeita tenant', async () => {
    const t = await mkTenant(prisma, 'E2E Governanca');
    const admin = await mkUser(prisma, 'Admin Gov', UserRole.ADMIN, t.id);
    const adminT = await login(app, admin.email);
    const c = await colaborador('Colab Gov', t.id);
    await post(adminT, '/admin/escalas-trabalho', { usuarioId: c.u.id, ...escalaSemana('2026-11-01') }).expect(201);
    await batida(c.token, '2026-11-03T11:00:00Z', { tipo: 'ENTRADA' }).expect(201);
    const cc = await colaborador('Colab Sem Modulo', C.id);

    await rep.step('J6 governança', 'tenant com moduloPonto=false => 403 e nada gravado', async () => {
      const r = await post(cc.token, '/collaborator/ponto/registrar', { tipo: 'ENTRADA' });
      const s = await get(cc.token, '/collaborator/espelho-ponto?competencia=2026-11');
      expect([r.status, s.status]).toEqual([403, 403]);
      expect(await dbBatidas(cc.u.id)).toHaveLength(0);
      return { http: '403/403', efeito: '0 registros no banco' };
    });
    await rep.step('J6 governança', 'SUPER_ADMIN respeita o tenant selecionado: A (ligado)=200, C (desligado)=403, sem tenant=403', async () => {
      const ok = await get(superT, `/admin/escalas-trabalho?restauranteId=${A.id}`);
      const off = await get(superT, `/admin/escalas-trabalho?restauranteId=${C.id}`);
      const nenhum = await get(superT, '/admin/escalas-trabalho');
      expect([ok.status, off.status, nenhum.status]).toEqual([200, 403, 403]);
      expect(ok.body.every((x: any) => x.restauranteId === A.id)).toBe(true);
      return { http: '200/403/403', efeito: 'flag do tenant escolhido na query; sem fallback global' };
    });
    await rep.step('J6 governança', 'SUPER_ADMIN desliga moduloPonto: bloqueia API, dados preservados, AppLog antes/depois', async () => {
      const antes = await dbBatidas(c.u.id);
      const off = await putSuper(superT, t.id, { moduloPonto: false });
      expect(off.status).toBe(200);
      const r1 = await post(c.token, '/collaborator/ponto/registrar', { tipo: 'PAUSA' });
      const r2 = await get(c.token, '/collaborator/espelho-ponto?competencia=2026-11');
      const r3 = await get(adminT, '/admin/escalas-trabalho');
      expect([r1.status, r2.status, r3.status]).toEqual([403, 403, 403]);
      expect(await dbBatidas(c.u.id)).toEqual(antes); // nada apagado nem criado
      expect(await prisma.escalaTrabalho.count({ where: { restauranteId: t.id } })).toBe(1);
      const logs = await prisma.appLog.findMany({ where: { restauranteId: t.id, acao: 'ATUALIZAR_MODULOS_RESTAURANTE' } });
      expect(logs).toHaveLength(1);
      expect(logs[0]).toMatchObject({ entidade: 'Restaurante', entidadeId: t.id });
      expect(logs[0].detalhes).toEqual({ alteracoes: { moduloPonto: { antes: true, depois: false } } });
      expect(logs[0].usuarioId).toBe(superId);
      return { http: '200/403x3', efeito: 'dados intactos; 1 AppLog {moduloPonto: true->false}' };
    });
    await rep.step('J6 governança', 'PUT idempotente não gera AppLog; religar restaura acesso aos mesmos dados', async () => {
      const igual = await putSuper(superT, t.id, { moduloPonto: false });
      expect(igual.status).toBe(200);
      expect(await prisma.appLog.count({ where: { restauranteId: t.id, acao: 'ATUALIZAR_MODULOS_RESTAURANTE' } })).toBe(1);
      const on = await putSuper(superT, t.id, { moduloPonto: true });
      expect(on.status).toBe(200);
      mover('2026-11-03T12:00:00Z');
      const r = await get(c.token, '/collaborator/ponto/status');
      expect(r.status).toBe(200);
      expect(r.body.registrosHoje).toHaveLength(1);
      expect(await prisma.appLog.count({ where: { restauranteId: t.id, acao: 'ATUALIZAR_MODULOS_RESTAURANTE' } })).toBe(2);
      return { http: '200/200/200', efeito: 'no-op sem log; reativação gera 2º log e devolve a mesma batida' };
    });
    await rep.step('J6 governança', 'somente SUPER_ADMIN altera módulos e lê AppLog; ADMIN/COLLAB => 403 sem efeito', async () => {
      const a1 = await putSuper(adminT, t.id, { moduloPonto: false });
      const a2 = await putSuper(c.token, t.id, { moduloPonto: false });
      expect([a1.status, a2.status]).toEqual([403, 403]);
      expect((await prisma.restaurante.findUnique({ where: { id: t.id } }))?.moduloPonto).toBe(true);
      const l = await get(superT, `/admin/logs?restauranteId=${t.id}&acao=ATUALIZAR_MODULOS_RESTAURANTE`);
      expect(l.status).toBe(200);
      expect(JSON.stringify(l.body)).toContain('ATUALIZAR_MODULOS_RESTAURANTE');
      return { http: '403/403/200', efeito: 'flag inalterada; log consultável via API' };
    });
    await rep.step('J6 governança', 'moduloFuncionarios=false bloqueia atestados e ausências; ponto segue ativo', async () => {
      await putSuper(superT, t.id, { moduloFuncionarios: false }).expect(200);
      const at = await post(adminT, '/admin/atestados', { usuarioId: c.u.id, inicio: '2026-11-03', fim: '2026-11-03', motivo: 'bloqueado' });
      const au = await get(adminT, '/admin/ausencias');
      const ponto = await get(c.token, '/collaborator/ponto/status');
      expect([at.status, au.status, ponto.status]).toEqual([403, 403, 200]);
      expect(await prisma.atestado.count({ where: { restauranteId: t.id } })).toBe(0);
      return { http: '403/403/200', efeito: 'flags independentes; 0 atestados criados' };
    });
  });

  it('B1 limita a semana à admissão e ao último dia, inclusive na virada da noite', async () => {
    const { u, token } = await colaborador('B1 Noturno', A.id);
    const caminho = '/admin/espelho-ponto/vinculo/' + u.id;
    const dados = { admissao: '2026-11-04', encerramento: '2026-11-06', versao: 0 };
    const dias = [1, 2, 3, 4, 5, 6].map(diaSemana => ({
      diaSemana, trabalha: true, entradaPrevista: '17:45', saidaPrevista: '01:00',
      modalidadeIntervalo: 'HORARIO_PLANEJADO', intervaloInicio: '23:45', intervaloFim: '00:15',
    }));
    const modelo = await post(adminA, '/admin/modelos-jornada', { nome: 'B1 noite', dias }).expect(201);
    await post(adminA, '/admin/modelos-jornada/atribuicoes', {
      modeloId: modelo.body.id, usuarioIds: [u.id], vigenciaInicio: '2026-11-01', chaveIdempotencia: 'b1-' + u.id,
    }).expect(201);
    const href = '/admin/espelho-ponto?competencia=2026-11&usuarioId=' + u.id;
    expect((await get(adminA, href).expect(200)).body.vinculo).toBeNull();
    for (const d of [4, 5, 6]) {
      await batida(token, '2026-11-0' + d + 'T20:45:00Z', { tipo: 'ENTRADA' }).expect(201);
      await batida(token, '2026-11-0' + (d + 1) + 'T02:45:00Z', { tipo: 'PAUSA' }).expect(201);
      await batida(token, '2026-11-0' + (d + 1) + 'T03:15:00Z', { tipo: 'RETORNO' }).expect(201);
      await batida(token, '2026-11-0' + (d + 1) + 'T04:00:00Z', { tipo: 'SAIDA' }).expect(201);
    }
    const batidas = await dbBatidas(u.id);
    expect(batidas).toHaveLength(12);
    await put(adminA, caminho, dados).expect(200);
    const semanaAberta = (await get(token, '/collaborator/banco-horas?competencia=2026-11').expect(200)).body.semanas[1];
    expect(semanaAberta).toMatchObject({ pendente: true, saldoOperacionalMinutos: null });
    mover('2026-11-09T12:00:00Z');
    const rh = (await get(adminA, href).expect(200)).body;
    const proprio = (await get(token, '/collaborator/espelho-ponto?competencia=2026-11').expect(200)).body;
    const banco = (await get(token, '/collaborator/banco-horas?competencia=2026-11').expect(200)).body;
    const esperado = { minutosPrevistos: 1215, minutosRealizados: 1215, saldoOperacionalMinutos: 0 };
    expect(rh.vinculo).toEqual({ ...dados, versao: 1 });
    expect(rh.totais).toMatchObject(esperado);
    expect(proprio.totais).toEqual(rh.totais);
    expect(proprio.dias[1]).toMatchObject({ foraDoVinculo: true, saldoOperacionalMinutos: null });
    expect(proprio.dias[5]).toMatchObject({ foraDoVinculo: false, minutosRealizados: 405, overnight: true });
    expect(proprio.dias[6]).toMatchObject({ foraDoVinculo: true, minutosPrevistos: null, batidas: [] });
    expect(banco.semanas[1]).toMatchObject({ ...esperado, inicio: '2026-11-02', fim: '2026-11-08' });
    expect(banco.semanas[2]).toMatchObject({ foraDoVinculo: true, pendente: false, saldoOperacionalMinutos: null });
    const resumo = await get(adminA, '/admin/espelho-ponto/resumo?competencia=2026-11').expect(200);
    expect(resumo.body.colaboradores).toContainEqual(expect.objectContaining({ usuarioId: u.id, ...esperado }));
    expect(await dbBatidas(u.id)).toEqual(batidas);
  });

  it('B1 exige gestor do restaurante, módulo, datas válidas e versão atual, com auditoria', async () => {
    const { u, token } = await colaborador('B1 Isolamento', A.id);
    const caminho = '/admin/espelho-ponto/vinculo/' + u.id;
    const dados = { admissao: '2026-11-04', encerramento: null, versao: 0 };
    await put(token, caminho, dados).expect(403);
    await put(adminB, caminho, dados).expect(404);
    await put(adminA, '/admin/espelho-ponto/vinculo/' + adminAId, dados).expect(404);
    await put(superT, caminho + '?restauranteId=' + C.id, dados).expect(403);
    await put(adminA, caminho, { ...dados, encerramento: '2026-11-03' }).expect(400);
    await put(adminA, caminho, { ...dados, admissao: '2026-02-29' }).expect(400);
    await put(adminA, caminho, { ...dados, encerramento: '2026-12-01T00:00:00Z' }).expect(400);
    await put(adminA, caminho, { ...dados, restauranteId: B.id }).expect(400);
    const tentativas = await Promise.all([put(adminA, caminho, dados), put(adminA, caminho, dados)]);
    expect(tentativas.map(r => r.status).sort()).toEqual([200, 409]);
    const alteracao = { ...dados, encerramento: dados.admissao, versao: 1 };
    await put(adminA, caminho, alteracao).expect(200);
    await put(adminA, caminho, alteracao).expect(409);
    const logs = await prisma.appLog.findMany({
      where: { acao: 'DEFINIR_VINCULO_PONTO', restauranteId: A.id, entidadeId: u.id }, orderBy: { id: 'asc' },
    });
    expect(logs).toHaveLength(2);
    expect(logs[1]).toMatchObject({ usuarioId: adminAId, detalhes: {
      usuarioId: u.id, anterior: { ...dados, versao: 1 }, atual: { ...alteracao, versao: 2 },
    } });
    expect(await prisma.vinculoPonto.count({ where: { usuarioId: u.id } })).toBe(1);
  });


  it('B2 concilia a semana e o mês do RH e do colaborador sem registrar falta ou ajuste', async () => {
    const { u, token } = await colaborador('B2 Conciliação', A.id);
    await post(adminA, '/admin/escalas-trabalho', {
      usuarioId: u.id, ...escalaSemana('2026-11-01', '08:00', '16:00'),
    }).expect(201);
    await put(adminA, '/admin/espelho-ponto/vinculo/' + u.id, {
      admissao: '2026-11-02', encerramento: '2026-11-06', versao: 0,
    }).expect(200);

    const classificar = (data: string, tipo: 'FOLGA' | 'FALTA') =>
      post(adminA, '/admin/ausencias/classificar', { usuarioId: u.id, data, tipo }).expect(201);
    await classificar('2026-11-03', 'FOLGA');
    for (const dados of [
      { inicio: '2026-11-04', fim: '2026-11-04' },
      { inicio: '2026-11-05', fim: '2026-11-05', horaInicio: '10:00', horaFim: '16:00' },
    ]) {
      const r = await post(adminA, '/admin/atestados', { usuarioId: u.id, ...dados, motivo: 'Consulta' }).expect(201);
      await put(adminA, '/admin/atestados/' + r.body.id + '/decidir', { situacao: 'APROVADO' }).expect(200);
    }
    await batida(token, '2026-11-02T11:00:00Z', { tipo: 'ENTRADA' }).expect(201);
    await batida(token, '2026-11-02T19:00:00Z', { tipo: 'SAIDA' }).expect(201);
    await batida(token, '2026-11-05T11:00:00Z', { tipo: 'ENTRADA' }).expect(201);
    await batida(token, '2026-11-05T15:00:00Z', { tipo: 'SAIDA' }).expect(201);
    const registros = await dbBatidas(u.id);
    const espelho = async () => (await get(token, '/collaborator/espelho-ponto?competencia=2026-11').expect(200)).body;
    mover('2026-11-06T18:59:59Z');
    const antes = await espelho();
    expect(antes.dias[5]).toMatchObject({ aguardandoJornada: true, saldoOperacionalMinutos: null });
    expect(antes.totais).toMatchObject({ minutosPrevistos: 1440, saldoOperacionalMinutos: 0 });
    mover('2026-11-06T19:00:00Z');
    const noFim = await espelho();
    expect(noFim.dias[5]).toMatchObject({ classificacao: null, pendente: false, saldoOperacionalMinutos: -480 });
    expect(noFim.semanas[1]).toMatchObject({ pendente: true, saldoOperacionalMinutos: null });
    mover('2026-11-09T12:00:00Z');
    const conferir = async (minutosPrevistos: number, saldoOperacionalMinutos: number) => {
      const proprio = await espelho();
      const banco = (await get(token, '/collaborator/banco-horas?competencia=2026-11').expect(200)).body;
      const rh = (await get(adminA, '/admin/espelho-ponto?competencia=2026-11&usuarioId=' + u.id).expect(200)).body;
      const resumo = (await get(adminA, '/admin/espelho-ponto/resumo?competencia=2026-11').expect(200)).body;
      const esperado = { minutosPrevistos, minutosRealizados: 720, minutosAbonados: 720, minutosBancoHoras: 0, saldoOperacionalMinutos, diasPendentes: 0 };
      expect(proprio.dias[4]).toMatchObject({ minutosRealizados: 240, minutosAbonados: 240, saldoOperacionalMinutos: 0 });
      expect(proprio.totais).toMatchObject(esperado);
      expect(rh.totais).toEqual(proprio.totais);
      expect(banco.semanas[1]).toMatchObject({ ...esperado, pendente: false });
      expect(resumo.colaboradores).toContainEqual(expect.objectContaining({ usuarioId: u.id, ...esperado }));
    };
    await conferir(1920, -480);
    const where = { usuarioId: u.id };
    expect(await prisma.classificacaoAusencia.count({ where })).toBe(1);
    expect(await prisma.notificacao.count({ where: { ...where, tipo: 'CLASSIFICACAO_FALTA' } })).toBe(0);
    await classificar('2026-11-06', 'FALTA');
    await conferir(1920, -480);
    await classificar('2026-11-06', 'FOLGA');
    await conferir(1440, 0);
    expect(await dbBatidas(u.id)).toEqual(registros);
    expect(await prisma.lancamentoBancoHoras.count({ where })).toBe(0);
  });

  it('B3 acumula só os dias apurados do vínculo e mantém o extrato separado e isolado por restaurante', async () => {
    const { u, token } = await colaborador('B3 Saldo', A.id);
    const externo = await colaborador('B3 Outro restaurante', B.id);
    const banco = async (mes: string) =>
      (await get(token, '/collaborator/banco-horas?competencia=' + mes).expect(200)).body;
    const caminho = '/admin/espelho-ponto?competencia=2026-11&usuarioId=' + u.id;
    const proprio = '/collaborator/espelho-ponto?competencia=2026-11';
    await post(adminA, '/admin/escalas-trabalho', {
      usuarioId: u.id, ...escalaSemana('2026-10-01', '08:00', '16:00'),
    }).expect(201);
    await batida(token, '2026-10-30T11:00:00Z', { tipo: 'ENTRADA' }).expect(201);
    await batida(token, '2026-10-30T21:00:00Z', { tipo: 'SAIDA' }).expect(201);
    expect((await banco('2026-10')).acumulado).toBeNull();
    await put(adminA, '/admin/espelho-ponto/vinculo/' + u.id, {
      admissao: '2026-10-30', encerramento: '2026-11-04', versao: 0,
    }).expect(200);
    const ajustar = (dataReferencia: string, minutosDelta: number) =>
      post(adminA, '/admin/banco-horas/lancamentos', {
        usuarioId: u.id, tipo: 'AJUSTE_MANUAL', minutosDelta, dataReferencia, motivo: 'Teste B3',
      }).expect(201);
    await ajustar('2026-10-30', -30);
    await ajustar('2026-11-06', 180);
    await batida(token, '2026-11-02T11:00:00Z', { tipo: 'ENTRADA' }).expect(201);
    const parcial = (await banco('2026-11')).acumulado;
    expect(parcial).toMatchObject({ diasPendentes: 1, primeiraPendencia: '2026-11-02', saldoMinutos: 90 });
    await batida(token, '2026-11-02T18:00:00Z', { tipo: 'SAIDA' }).expect(201);
    await post(adminA, '/admin/ausencias/classificar', { usuarioId: u.id, data: '2026-11-03', tipo: 'FOLGA' }).expect(201);
    mover('2026-11-04T15:00:00Z');
    expect((await banco('2026-11')).acumulado).toMatchObject({
      minutosPositivos: 120, minutosNegativos: -60, minutosAjustes: -30, diasPendentes: 0, saldoMinutos: 30,
    });
    mover('2026-11-12T12:00:00Z');
    const batidasAntes = await dbBatidas(u.id);
    const outubro = await banco('2026-10');
    expect(outubro.acumulado).toMatchObject({ inicio: '2026-10-30', fim: '2026-10-31', saldoMinutos: 90 });
    const novembro = await banco('2026-11');
    expect(novembro).toMatchObject({ minutosMes: 180, minutosTotalLancado: 150 });
    expect(novembro.acumulado).toMatchObject({
      inicio: '2026-10-30', fim: '2026-11-04', minutosPositivos: 120, minutosNegativos: -540,
      minutosAjustes: -30, diasApurados: 6, diasPendentes: 0, diasSemReferencia: 0, saldoMinutos: -450,
    });
    const rh = (await get(adminA, caminho).expect(200)).body;
    expect(rh.totais.saldoOperacionalMinutos).toBe(-540);
    expect(rh.acumulado).toEqual(novembro.acumulado);
    expect((await get(token, proprio + '&acumulado=true').expect(200)).body.acumulado).toEqual(rh.acumulado);
    expect((await get(token, proprio).expect(200)).body).not.toHaveProperty('acumulado');
    expect((await banco('2026-12')).acumulado).toEqual(rh.acumulado);
    await get(adminB, caminho).expect(404);
    await get(externo.token, caminho).expect(403);
    const alheio = await get(externo.token, '/collaborator/banco-horas?competencia=2026-11&usuarioId=' + u.id).expect(200);
    expect(alheio.body).toMatchObject({ acumulado: null, lancamentos: [], minutosTotalLancado: 0 });
    expect(await dbBatidas(u.id)).toEqual(batidasAntes);
    expect(await prisma.lancamentoBancoHoras.count({ where: { usuarioId: u.id } })).toBe(2);
    await ajustar('2026-10-30', 30);
    expect((await banco('2026-11')).acumulado).toMatchObject({ minutosAjustes: 0, saldoMinutos: -420 });
  });

  describe('B4 — folga por horas', () => {
    const col = '/collaborator/folgas';
    const adm = '/admin/folgas';
    const data = '2026-11-30';
    const motivo = { motivo: 'Reorganização da equipe' };

    async function preparar(nome: string) {
      const t = await mkTenant(prisma, nome, { moduloFuncionarios: false });
      const gestor = await mkUser(prisma, nome + ' Gestor', UserRole.ADMIN, t.id);
      const admin = await login(app, gestor.email);
      const { token, u } = await colaborador(nome + ' Colaborador', t.id);
      const vinculo = '/admin/espelho-ponto/vinculo/' + u.id;
      const configurar = (habilitada: boolean) => put(admin, adm + '/configuracao', { habilitada });
      const consultar = async () => (await get(token, col).expect(200)).body;
      const previa = (dia = data) => get(token, col + '/previa?data=' + dia);
      const solicitar = async (dia = data) => {
        const { assinatura } = (await previa(dia).expect(200)).body;
        return (await post(token, col, { data: dia, assinatura }).expect(201)).body.id;
      };
      const pedido = (id: number) => adm + '/' + id;
      const aprovar = (id: number) => put(admin, pedido(id) + '/aprovar');
      const { FolgasService } = await import('../src/modules/ponto/folgas.service');
      const servico = app.get(FolgasService);
      expect((await consultar()).habilitada).toBe(false);
      await previa().expect(403);
      await configurar(true).expect(200);
      await previa().expect(409);
      await put(admin, vinculo, { admissao: '2026-11-29', encerramento: null, versao: 0 }).expect(200);
      const dias = [0, 1, 2, 3, 4, 5, 6].map(diaSemana => diaSemana === 0 ? { diaSemana, trabalha: false } : {
        diaSemana, trabalha: true, entradaPrevista: '17:45', saidaPrevista: '01:00',
        modalidadeIntervalo: 'DURACAO_FLEXIVEL', intervaloMinimoMinutos: 20,
        intervaloReferenciaMinutos: 30, intervaloMaximoMinutos: 45,
      });
      const modelo = await post(admin, '/admin/modelos-jornada', { nome: nome + ' Noite', dias }).expect(201);
      await post(admin, '/admin/modelos-jornada/atribuicoes', {
        modeloId: modelo.body.id, usuarioIds: [u.id], vigenciaInicio: '2026-11-29', chaveIdempotencia: 'b4-' + u.id,
      }).expect(201);
      await batida(token, '2026-11-29T11:00:00Z', { tipo: 'ENTRADA' }).expect(201);
      await previa().expect(409);
      await batida(token, '2026-11-29T19:00:00Z', { tipo: 'SAIDA' }).expect(201);
      const turno = (await previa().expect(200)).body;
      expect(turno).toMatchObject({ entrada: '17:45', saida: '01:00', intervaloMinutos: 30, cargaMinutos: 405,
        saldo: { apurado: 480, reservado: 0, disponivel: 480 }, depois: 75 });
      return { t, u, gestor, token, admin, configurar, consultar, previa, solicitar, pedido, aprovar, servico, vinculo, turno };
    }

    if (navegador) {
      it.each([1365, 375])('Web integrada a %i px — pedido, reserva, débito e estorno', async largura => {
        const { conferirFolgaWeb } = await import('./helpers/folga-web');
        const { t, u, gestor, configurar, servico } = await preparar('B4 Web ' + largura);
        const where = { restauranteId: t.id, usuarioId: u.id };
        await configurar(false).expect(200);
        const id = await conferirFolgaWeb(largura, gestor.email, u.email, async () => {
          expect(await prisma.lancamentoBancoHoras.count({ where })).toBe(0);
          mover('2026-11-30T03:00:01Z');
          await servico.processarVencidas();
        });
        const lancamentos = await prisma.lancamentoBancoHoras.findMany({ where, orderBy: { id: 'asc' } });
        const dataTurno = new Date(data);
        const comum = { dataReferencia: dataTurno, criadoPorId: gestor.id, tipo: 'FOLGA_COMPENSATORIA' };
        expect(lancamentos).toMatchObject([{ ...comum, minutosDelta: -405 }, { ...comum, minutosDelta: 405 }]);
        expect(await prisma.pedidoFolga.findUnique({ where: { id } })).toMatchObject({
          ...where, data: dataTurno, gestorId: gestor.id, debitoId: lancamentos[0].id, estornoId: lancamentos[1].id,
        });
        expect(await prisma.classificacaoAusencia.findMany({ where })).toEqual([
          expect.objectContaining({ data: dataTurno, tipo: 'FOLGA', pedidoFolgaId: null }),
        ]);
      });
    }

    it('reserva uma vez sob concorrência, efetiva na virada do mês e estorna sem duplicar', async () => {
      const { t, u, token, admin, consultar, solicitar, pedido, aprovar, servico } = await preparar('B4 Saldo');
      const um = await solicitar(), dois = await solicitar('2026-12-01');
      expect((await consultar()).saldo.disponivel).toBe(480);
      const decisoes = await Promise.all([aprovar(um), aprovar(dois)]);
      expect(decisoes.map(r => r.status).sort()).toEqual([200, 409]);
      const [ganhou, perdeu] = decisoes[0].status === 200 ? [um, dois] : [dois, um];
      await aprovar(perdeu).expect(409);
      await aprovar(ganhou).expect(409);
      expect((await consultar()).saldo).toMatchObject({ apurado: 480, reservado: 405, disponivel: 75 });
      await put(admin, pedido(ganhou) + '/cancelar', motivo).expect(200);
      expect((await consultar()).saldo.disponivel).toBe(480);
      const id = ganhou === um ? await solicitar() : um;
      await aprovar(id).expect(200);
      const reservado = await get(token, '/collaborator/espelho-ponto?competencia=2026-11').expect(200);
      expect(reservado.body.dias.at(-1)).toMatchObject({ folga: 'APROVADA', minutosPrevistos: 405, minutosBancoHoras: 0 });
      mover('2026-11-30T03:00:01Z');
      await consultar();
      const where = { restauranteId: t.id, usuarioId: u.id };
      expect(await prisma.lancamentoBancoHoras.count({ where })).toBe(0);
      // Interrompe o débito depois da classificação, no meio da transação real.
      const falha = jest.spyOn(servico as any, 'lancar').mockRejectedValueOnce(new Error('rollback'));
      try { await servico.processarVencidas(); } finally { falha.mockRestore(); }
      expect(await prisma.classificacaoAusencia.count({ where })).toBe(0);
      expect((await consultar()).saldo.reservado).toBe(405);
      await Promise.all([servico.processarVencidas(), servico.processarVencidas()]);
      expect((await consultar()).saldo).toMatchObject({ apurado: 75, reservado: 0, disponivel: 75 });
      const espelho = async () => (await get(token, '/collaborator/espelho-ponto?competencia=2026-11').expect(200)).body.dias.at(-1);
      expect(await espelho()).toMatchObject({ minutosPrevistos: 0, minutosBancoHoras: -405, classificacao: { tipo: 'FOLGA', pedidoFolgaId: id } });
      const falta = () => post(admin, '/admin/ausencias/classificar', { usuarioId: u.id, data, tipo: 'FALTA' });
      await falta().expect(403); // A compensação funciona sem Funcionários. A classificação comum depende dele.
      await prisma.restaurante.update({ where: { id: t.id }, data: { moduloFuncionarios: true } });
      await falta().expect(400);
      const estornar = () => put(admin, pedido(id) + '/estornar', motivo);
      const duplo = await Promise.all([estornar(), estornar()]);
      expect(duplo.map(r => r.status).sort()).toEqual([200, 409]);
      expect((await consultar()).saldo).toMatchObject({ apurado: 480, reservado: 0, disponivel: 480 });
      expect(await espelho()).toMatchObject({ minutosPrevistos: 0, classificacao: { tipo: 'FOLGA', pedidoFolgaId: null } });
      const extrato = (await get(token, '/collaborator/banco-horas?competencia=2026-11').expect(200)).body;
      expect(extrato.lancamentos.map((l: any) => l.minutosDelta)).toEqual([-405, 405]);
      expect(await prisma.appLog.count({ where: { entidade: 'PedidoFolga', entidadeId: id, acao: 'FOLGA_ESTORNADA' } })).toBe(1);
      expect(await prisma.notificacao.count({ where: { ...where, tipo: 'FOLGA_COMPENSATORIA', mensagem: { contains: 'estornada' } } })).toBe(1);
      mover('2026-12-01T04:05:00Z');
      await falta().expect(201);
      expect(await espelho()).toMatchObject({ minutosBancoHoras: 0, saldoOperacionalMinutos: -405 });
      expect((await consultar()).saldo.disponivel).toBe(75);
    });

    it('restringe a autoria, o restaurante e o turno inteiro, preservando decisões ao desativar', async () => {
      const { u, t, token, admin, configurar, consultar, previa, solicitar, pedido, aprovar, turno, servico } = await preparar('B4 Acesso');
      const outro = await colaborador('B4 Segundo', t.id);
      const dto = { data, assinatura: turno.assinatura };
      await post(admin, col, dto).expect(403);
      await post(token, col, { ...dto, usuarioId: outro.u.id }).expect(400);
      await post(token, col, { ...dto, cargaMinutos: 1 }).expect(400);
      await post(admin, '/admin/banco-horas/lancamentos', {
        usuarioId: u.id, tipo: 'FOLGA_COMPENSATORIA', minutosDelta: -405, dataReferencia: data, ...motivo,
      }).expect(400);
      await previa('2026-11-29').expect(409);
      await previa('2026-12-06').expect(409);
      const tentativas = await Promise.all([post(token, col, dto), post(token, col, dto)]);
      expect(tentativas.map(r => r.status).sort()).toEqual([201, 409]);
      const id = tentativas.find(r => r.status === 201)!.body.id;
      await put(token, pedido(id) + '/aprovar').expect(403);
      await expect(servico.decidir(t.id, u.id, id, 'APROVADA')).rejects.toThrow('próprio');
      await put(adminB, pedido(id) + '/aprovar').expect(404);
      await put(superT, pedido(id) + '/aprovar?restauranteId=' + t.id).expect(403);
      await put(superT, adm + '/configuracao?restauranteId=' + t.id, { habilitada: false }).expect(403);
      await get(adminB, pedido(id) + '/previa').expect(404);
      await put(outro.token, col + '/' + id + '/retirar').expect(404);
      expect((await get(outro.token, col).expect(200)).body.pedidos).toHaveLength(0);
      await put(token, col + '/' + id + '/retirar').expect(200);
      await aprovar(id).expect(409);
      const recusa = pedido(await solicitar()) + '/recusar';
      await put(admin, recusa, { motivo: '  ' }).expect(400);
      await put(admin, recusa, motivo).expect(200);
      const pendente = await solicitar();
      expect((await get(admin, pedido(pendente) + '/previa').expect(200)).body.depois).toBe(75);
      await configurar(false).expect(200);
      await aprovar(pendente).expect(403);
      const historico = await consultar();
      expect(historico.pedidos.map((p: any) => p.situacao).sort()).toEqual(['PENDENTE', 'RECUSADA', 'RETIRADA']);
      expect(historico.saldo.disponivel).toBe(480);
      await put(token, col + '/' + pendente + '/retirar').expect(200);
    });

    it('na retomada, respeita ajustes do dia e preserva batidas posteriores à efetivação', async () => {
      const { u, token, admin, consultar, solicitar, pedido, aprovar, servico, configurar } = await preparar('B4 Retomada');
      const id = await solicitar();
      await aprovar(id).expect(200);
      const ajuste = (minutosDelta: number) => post(admin, '/admin/banco-horas/lancamentos', {
        usuarioId: u.id, dataReferencia: data, tipo: 'AJUSTE_MANUAL', minutosDelta, ...motivo,
      }).expect(201);
      await ajuste(-76);
      mover('2026-11-30T03:01:00Z');
      await servico.processarVencidas();
      expect((await consultar()).pedidos[0]).toMatchObject({ situacao: 'REVISAO', debitoId: null });
      await ajuste(76);
      await configurar(false).expect(200);
      await put(admin, pedido(id) + '/efetivar').expect(200);
      await batida(token, '2026-11-30T21:00:00Z', { tipo: 'ENTRADA' }).expect(201);
      await batida(token, '2026-11-30T22:00:00Z', { tipo: 'SAIDA' }).expect(201);
      expect((await consultar()).saldo.disponivel).toBe(135);
      const antes = await dbBatidas(u.id);
      await put(admin, pedido(id) + '/estornar', motivo).expect(200);
      expect((await consultar()).saldo.disponivel).toBe(540);
      expect(await dbBatidas(u.id)).toEqual(antes);
    });

    it('recupera uma aprovação atrasada sem descontar a jornada duas vezes', async () => {
      const { consultar, solicitar, aprovar, servico } = await preparar('B4 Virada');
      await aprovar(await solicitar()).expect(200);
      mover('2026-12-01T04:05:00Z');
      await servico.processarVencidas();
      expect((await consultar()).saldo).toMatchObject({ apurado: 75, reservado: 0, disponivel: 75 });
    });

    it('durante a indisponibilidade não desconta os dois turnos de uma vez como dívida e reserva', async () => {
      const { u, token, admin, consultar, solicitar, aprovar, servico } = await preparar('B4 Duas reservas');
      await post(admin, '/admin/banco-horas/lancamentos', {
        usuarioId: u.id, dataReferencia: '2026-11-29', tipo: 'AJUSTE_MANUAL', minutosDelta: 330, ...motivo,
      }).expect(201);
      await aprovar(await solicitar()).expect(200);
      await aprovar(await solicitar('2026-12-01')).expect(200);
      mover('2026-12-02T04:05:00Z');
      expect((await consultar()).saldo).toMatchObject({ apurado: 810, reservado: 810, disponivel: 0 });
      const banco = () => get(token, '/collaborator/banco-horas?competencia=2026-12').expect(200);
      expect((await banco()).body.acumulado.saldoMinutos).toBe(810);
      await servico.processarVencidas();
      const efetivadas = await consultar();
      expect(efetivadas.saldo).toMatchObject({ apurado: 0, reservado: 0, disponivel: 0 });
      expect(efetivadas.pedidos.map((p: { situacao: string }) => p.situacao)).toEqual(['EFETIVADA', 'EFETIVADA']);
      expect((await banco()).body.acumulado.saldoMinutos).toBe(0);
    });

    it('espera o turno noturno anterior fechar normalmente sem perder a reserva', async () => {
      const { token, consultar, solicitar, aprovar, servico } = await preparar('B4 Noturna');
      await aprovar(await solicitar('2026-12-01')).expect(200);
      await batida(token, '2026-11-30T20:45:00Z', { tipo: 'ENTRADA' }).expect(201);
      await batida(token, '2026-11-30T23:30:00Z', { tipo: 'PAUSA' }).expect(201);
      await batida(token, '2026-12-01T00:00:00Z', { tipo: 'RETORNO' }).expect(201);
      mover('2026-12-01T03:00:01Z');
      await servico.processarVencidas();
      const madrugada = await consultar();
      expect(madrugada.pedidos[0]).toMatchObject({ situacao: 'APROVADA', debitoId: null });
      expect(madrugada.saldo).toMatchObject({ reservado: 405, disponivel: null });
      await batida(token, '2026-12-01T04:00:00Z', { tipo: 'SAIDA' }).expect(201);
      await servico.processarVencidas();
      expect((await consultar()).saldo).toMatchObject({ apurado: 75, reservado: 0, disponivel: 75 });
    });

    it('identifica saída dentro do turno mesmo vinculada à entrada do dia anterior', async () => {
      const { token, u, admin, consultar, solicitar, aprovar, servico } = await preparar('B4 Sobreposição');
      await post(admin, '/admin/jornada-excecoes', {
        usuarioId: u.id, data: '2026-12-01', trabalha: true, entradaPrevista: '08:00', saidaPrevista: '14:45',
        chaveIdempotencia: 'b4-manha-' + u.id,
      }).expect(201);
      await aprovar(await solicitar('2026-12-01')).expect(200);
      await batida(token, '2026-12-01T01:00:00Z', { tipo: 'ENTRADA' }).expect(201);
      await batida(token, '2026-12-01T12:00:00Z', { tipo: 'SAIDA' }).expect(201);
      const anteriores = await dbBatidas(u.id);
      expect(anteriores.at(-1)?.dataOperacional.toISOString().slice(0, 10)).toBe('2026-11-30');
      await servico.processarVencidas();
      expect((await consultar()).pedidos[0]).toMatchObject({ situacao: 'REVISAO', debitoId: null, motivo: expect.stringMatching(/batida/i) });
      expect(await dbBatidas(u.id)).toEqual(anteriores);
    });

    it('cancelamentos de jornada e atestado esperam a mesma trava da aprovação', async () => {
      const { t, u, admin } = await preparar('B4 Trava');
      await prisma.restaurante.update({ where: { id: t.id }, data: { moduloFuncionarios: true } });
      const excecao = await post(admin, '/admin/jornada-excecoes', {
        usuarioId: u.id, data, trabalha: true, entradaPrevista: '08:00', saidaPrevista: '14:45',
        chaveIdempotencia: 'b4-trava-' + u.id,
      }).expect(201);
      const atestado = await post(admin, '/admin/atestados', {
        usuarioId: u.id, inicio: '2026-11-29', fim: '2026-11-29', motivo: 'Teste de sincronização',
      }).expect(201);
      let respostas: Promise<number[]> | undefined;
      const emEspera = await prisma.$transaction(async tx => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(${u.id}::int, ${t.id}::int)`;
        respostas = Promise.all([
          del(admin, '/admin/jornada-excecoes/' + excecao.body.id),
          put(admin, '/admin/atestados/' + atestado.body.id + '/cancelar'),
        ]).then(rs => rs.map(r => r.status));
        for (let i = 0; i < 80; i++) {
          const [fila] = await tx.$queryRaw<{esperando: number}[]>`
            SELECT count(*)::int AS esperando FROM pg_locks
            WHERE locktype = 'advisory' AND NOT granted AND objsubid = 2
              AND classid::int = ${u.id} AND objid::int = ${t.id}`;
          if (fila.esperando === 2) return true;
          await new Promise(resolve => setTimeout(resolve, 20));
        }
        return false;
      });
      expect(await respostas).toEqual([200, 200]);
      expect(emEspera).toBe(true);
    });

    it('revalida vínculo, jornada, atestado e saldo e encaminha mudança para revisão', async () => {
      const { t, u, token, admin, consultar, previa, solicitar, pedido, aprovar, servico, vinculo, turno } = await preparar('B4 Escala');
      await put(admin, vinculo, { admissao: '2026-11-29', encerramento: '2026-12-04', versao: 1 }).expect(200);
      await previa('2026-12-05').expect(409);
      await prisma.restaurante.update({ where: { id: t.id }, data: { moduloFuncionarios: true } });
      await post(admin, '/admin/atestados', { usuarioId: u.id, inicio: '2026-12-04', fim: '2026-12-04', motivo: 'Teste' }).expect(201);
      await previa('2026-12-03').expect(409);
      const ajustar = (minutosDelta: number) => post(admin, '/admin/banco-horas/lancamentos', {
        usuarioId: u.id, dataReferencia: '2026-11-29', tipo: 'AJUSTE_MANUAL', minutosDelta, ...motivo,
      }).expect(201);
      const id = await solicitar();
      await ajustar(-76);
      await aprovar(id).expect(409);
      await ajustar(1);
      await aprovar(id).expect(200);
      expect((await consultar()).saldo.disponivel).toBe(0);
      const mudar = (dia: string) => post(admin, '/admin/jornada-excecoes', {
        usuarioId: u.id, data: dia, trabalha: true, entradaPrevista: '17:00', saidaPrevista: '23:00',
        chaveIdempotencia: 'alterar-' + dia,
      }).expect(201);
      await mudar(data);
      mover('2026-11-30T03:01:00Z');
      await servico.processarVencidas();
      expect((await consultar()).pedidos[0]).toMatchObject({ situacao: 'REVISAO', debitoId: null });
      await put(admin, pedido(id) + '/efetivar').expect(409);
      await put(admin, pedido(id) + '/cancelar', motivo).expect(200);
      await post(token, col, { data: '2026-12-01', assinatura: turno.assinatura }).expect(409);
      const novo = await solicitar('2026-12-01');
      await mudar('2026-12-01');
      await aprovar(novo).expect(409);
      expect(await prisma.classificacaoAusencia.count({ where: { usuarioId: u.id } })).toBe(0);
    });
  });
});
