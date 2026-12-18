import { INestApplication } from '@nestjs/common';
import { PrismaClient, UserRole } from '@prisma/client';
import { api, bearer, bootApp, login, mkTenant, mkUser } from './helpers/e2e-app';
import { isDisposableTestDatabaseUrl } from './disposable-test-db';

const url = process.env.TEST_DATABASE_URL;
const enabled = process.env.AUTHZ248_HTTP === '1';
if (enabled && (!isDisposableTestDatabaseUrl(url) || new URL(url!).pathname !== '/authz248_http_test' || new URL(url!).port !== '55495')) {
  throw new Error('HTTP exige banco exclusivo authz248_http_test no PostgreSQL local porta 55495');
}

(enabled ? describe : describe.skip)('delegated cargos over HTTP and isolated PostgreSQL', () => {
  let app: INestApplication;
  let db: PrismaClient;
  let a: number, b: number, lead: number, teammate: number, outsider: number, foreign: number, disabled: number, adminId: number;
  let adminToken: string, leadToken: string, foreignToken: string, superToken: string;
  let cargoId: number;
  const grants = (areaId: number) => ({ nome: 'Lider de setor', concessoes: [{ acao: 'PONTO_ESPELHO_EQUIPE_LER', escopo: 'SETOR', alvoId: areaId }] });
  const cargos = () => '/api/v1/admin/cargos';
  const assign = (id: number, cargo: number | null, token = adminToken) => api(app).put(`${cargos()}/usuario/${id}`).set(bearer(token)).send({ cargoId: cargo });
  const mirror = (token: string, id: number) => api(app).get(`/api/v1/collaborator/equipe/espelho-ponto?usuarioId=${id}&competencia=2026-11`).set(bearer(token));

  beforeAll(async () => {
    ({ app, prisma: db } = await bootApp());
    const tenantA = await mkTenant(db, 'Cargo HTTP A');
    const tenantB = await mkTenant(db, 'Cargo HTTP B');
    a = tenantA.id; b = tenantB.id;
    const sector = await db.area.create({ data: { nome: 'Setor HTTP', restauranteId: a } });
    const otherSector = await db.area.create({ data: { nome: 'Outro setor HTTP', restauranteId: a } });
    const leader = await mkUser(db, 'Cargo HTTP Leader', UserRole.COLLABORATOR, a);
    const peer = await mkUser(db, 'Cargo HTTP Peer', UserRole.COLLABORATOR, a);
    const other = await mkUser(db, 'Cargo HTTP Other', UserRole.COLLABORATOR, a);
    const outside = await mkUser(db, 'Cargo HTTP Foreign', UserRole.COLLABORATOR, b);
    const inactive = await mkUser(db, 'Cargo HTTP Inactive', UserRole.COLLABORATOR, a);
    const admin = await mkUser(db, 'Cargo HTTP Admin', UserRole.ADMIN, a);
    const operator = await mkUser(db, 'Cargo HTTP Operator', UserRole.SUPER_ADMIN, null);
    lead = leader.id; teammate = peer.id; outsider = other.id; foreign = outside.id; disabled = inactive.id; adminId = admin.id;
    await db.areaColaborador.createMany({ data: [
      { areaId: sector.id, usuarioId: teammate }, { areaId: otherSector.id, usuarioId: outsider },
    ] });
    [adminToken, leadToken, foreignToken, superToken] = await Promise.all([
      login(app, admin.email), login(app, leader.email), login(app, outside.email), login(app, operator.email),
    ]);
    const created = await api(app).post(cargos()).set(bearer(adminToken)).send(grants(sector.id)).expect(201);
    cargoId = created.body.id;
    expect(created.body).toMatchObject({ restauranteId: a, nome: 'Lider de setor', concessoes: [{ escopo: 'SETOR', alvoId: sector.id }] });
  });
  afterAll(async () => { await app?.close(); await db?.$disconnect(); });

  it('ADMIN creates, assigns and revokes sector access with persistent audit', async () => {
    expect((await db.cargo.findUniqueOrThrow({ where: { id: cargoId }, include: { concessoes: true } })).concessoes).toHaveLength(1);
    await mirror(leadToken, teammate).expect(403);
    await assign(lead, cargoId).expect(200);
    expect((await db.usuario.findUniqueOrThrow({ where: { id: lead } })).cargoId).toBe(cargoId);
    await mirror(leadToken, teammate).expect(200);
    await mirror(leadToken, outsider).expect(403);
    await mirror(leadToken, foreign).expect(403);
    await assign(lead, null).expect(200);
    expect((await db.usuario.findUniqueOrThrow({ where: { id: lead } })).cargoId).toBeNull();
    await mirror(leadToken, teammate).expect(403);
    expect(await db.cargoAuditoria.count({ where: { restauranteId: a, OR: [{ cargoId }, { alvoId: lead }] } })).toBe(3);
  });

  it('rejects foreign tenant, inactive target, self assignment and direct privilege escalation without writes', async () => {
    await assign(lead, cargoId).expect(200);
    await db.usuario.update({ where: { id: disabled }, data: { ativo: false } });
    await assign(foreign, cargoId).expect(403);
    await assign(adminId, cargoId).expect(403);
    await assign(disabled, cargoId).expect(403);
    await assign(lead, cargoId, leadToken).expect(403);
    await api(app).post(cargos()).set(bearer(leadToken)).send({ nome: 'Escalada', concessoes: [{ acao: 'EQUIPE_GERIR', escopo: 'TODOS' }] }).expect(403);
    await api(app).post(cargos()).set(bearer(adminToken)).send({ nome: 'Escalada', concessoes: [{ acao: 'EQUIPE_GERIR', escopo: 'TODOS' }] }).expect(400);
    await api(app).get(cargos()).set(bearer(foreignToken)).expect(403);
    expect((await db.usuario.findUniqueOrThrow({ where: { id: foreign } })).cargoId).toBeNull();
    expect((await db.usuario.findUniqueOrThrow({ where: { id: disabled } })).cargoId).toBeNull();
    expect((await db.usuario.findUniqueOrThrow({ where: { id: adminId } })).cargoId).toBeNull();
    expect(await db.cargo.count({ where: { restauranteId: a, nome: 'Escalada' } })).toBe(0);
  });

  it('revalidates inactive subject, principal and point module for issued token', async () => {
    await db.usuario.update({ where: { id: teammate }, data: { ativo: false } });
    await mirror(leadToken, teammate).expect(403);
    await db.usuario.update({ where: { id: teammate }, data: { ativo: true } });
    await db.restaurante.update({ where: { id: a }, data: { moduloPonto: false } });
    await mirror(leadToken, teammate).expect(403);
    await db.restaurante.update({ where: { id: a }, data: { moduloPonto: true } });
    await db.usuario.update({ where: { id: lead }, data: { ativo: false } });
    expect([401, 403]).toContain((await mirror(leadToken, teammate)).status);
    await db.usuario.update({ where: { id: lead }, data: { ativo: true } });
    await mirror(leadToken, teammate).expect(200);
  });

  it('correção delegada exige concessão por ação e alvo; leitura de batidas permanece admin', async () => {
    const path = '/api/v1/admin/ponto/batidas';
    const payload = { usuarioId: teammate, tipo: 'ENTRADA', registradoEm: '2026-11-03T11:00:00Z', motivo: 'Conferência' };
    const sector = await db.areaColaborador.findFirstOrThrow({ where: { usuarioId: teammate } });
    await assign(lead, cargoId).expect(200);
    await api(app).post(path).set(bearer(leadToken)).send(payload).expect(403);
    await api(app).put(`${cargos()}/${cargoId}`).set(bearer(adminToken)).send({ nome: 'Lider de setor', concessoes: [{ acao: 'PONTO_BATIDA_INSERIR', escopo: 'SETOR', alvoId: sector.areaId }] }).expect(200);
    const created = await api(app).post(path).set(bearer(leadToken)).send(payload).expect(201);
    await api(app).get(`${path}?usuarioId=${teammate}&data=2026-11-03`).set(bearer(leadToken)).expect(403);
    await api(app).post(path).set(bearer(leadToken)).send({ ...payload, usuarioId: outsider }).expect(403);
    await api(app).post(path).set(bearer(leadToken)).send({ ...payload, usuarioId: foreign }).expect(403);
    await api(app).post(`${path}?restauranteId=${b}`).set(bearer(leadToken)).send({ ...payload, usuarioId: foreign }).expect(403);
    await api(app).post(path).set(bearer(leadToken)).send({ ...payload, usuarioId: lead }).expect(403);
    await api(app).patch(`${path}/${created.body.id}`).set(bearer(leadToken)).send({ versao: 1, motivo: 'Ajuste' }).expect(403);
    await api(app).delete(`${path}/${created.body.id}`).set(bearer(leadToken)).send({ versao: 1, motivo: 'Duplicado' }).expect(403);
    expect(await db.correcaoPonto.count({ where: { registroPontoId: created.body.id } })).toBe(1);
    await api(app).put(`${cargos()}/${cargoId}`).set(bearer(adminToken)).send({ nome: 'Lider de setor', concessoes: [{ acao: 'PONTO_BATIDA_CORRIGIR', escopo: 'FUNCIONARIO', alvoId: teammate }, { acao: 'PONTO_BATIDA_REMOVER', escopo: 'FUNCIONARIO', alvoId: teammate }] }).expect(200);
    await api(app).patch(`${path}/${created.body.id}`).set(bearer(leadToken)).send({ versao: 1, motivo: 'Ajuste' }).expect(200);
    await api(app).delete(`${path}/${created.body.id}`).set(bearer(leadToken)).send({ versao: 2, motivo: 'Duplicado' }).expect(200);
    await api(app).get(`${path}?usuarioId=${teammate}&data=2026-11-03`).set(bearer(adminToken)).expect(200);
    expect(await db.correcaoPonto.count({ where: { registroPontoId: created.body.id } })).toBe(3);
    await api(app).post(path).set(bearer(leadToken)).send({ ...payload, usuarioId: teammate }).expect(403);
    await api(app).put(`${cargos()}/${cargoId}`).set(bearer(adminToken)).send({ nome: 'Lider de setor', concessoes: [{ acao: 'PONTO_BATIDA_INSERIR', escopo: 'SETOR', alvoId: sector.areaId }] }).expect(200);
    await db.areaColaborador.delete({ where: { areaId_usuarioId: { areaId: sector.areaId, usuarioId: teammate } } });
    await api(app).post(path).set(bearer(leadToken)).send(payload).expect(403);
    expect(await db.correcaoPonto.count({ where: { restauranteId: a, atorId: lead, acao: 'INSERIR' } })).toBe(1);
    await db.areaColaborador.create({ data: { areaId: sector.areaId, usuarioId: teammate } });
    await db.usuario.update({ where: { id: teammate }, data: { role: UserRole.ADMIN } });
    await api(app).post(path).set(bearer(leadToken)).send(payload).expect(403);
    await db.usuario.update({ where: { id: teammate }, data: { role: UserRole.COLLABORATOR } });
    await db.usuario.update({ where: { id: lead }, data: { cargoId: null } });
    await api(app).post(path).set(bearer(leadToken)).send(payload).expect(403);
    await assign(lead, cargoId).expect(200);
    await db.restaurante.update({ where: { id: a }, data: { moduloPonto: false } });
    await api(app).post(path).set(bearer(leadToken)).send(payload).expect(403);
    await db.restaurante.update({ where: { id: a }, data: { moduloPonto: true } });
    await api(app).put(`${cargos()}/${cargoId}`).set(bearer(adminToken)).send({ nome: 'Lider de setor', concessoes: [] }).expect(200);
    await api(app).post(path).set(bearer(leadToken)).send(payload).expect(403);
    await api(app).put(`${cargos()}/${cargoId}`).set(bearer(adminToken)).send({ nome: 'Lider de setor', concessoes: [{ acao: 'PONTO_BATIDA_INSERIR', escopo: 'SETOR', alvoId: sector.areaId }] }).expect(200);
  });

  it('impersonation cannot use delegated privilege or mutate cargos', async () => {
    const started = await api(app).post('/api/v1/auth/impersonation/start').set(bearer(superToken))
      .send({ targetUserId: lead, restauranteId: a }).expect(201);
    const impersonated = started.body.accessToken as string;
    expect(impersonated).toBeTruthy();
    await mirror(impersonated, teammate).expect(403);
    await api(app).post('/api/v1/admin/ponto/batidas').set(bearer(impersonated)).send({ usuarioId: teammate, tipo: 'ENTRADA', registradoEm: '2026-11-03T11:00:00Z', motivo: 'Conferência' }).expect(403);
    await assign(lead, null, impersonated).expect(403);
    expect((await db.usuario.findUniqueOrThrow({ where: { id: lead } })).cargoId).toBe(cargoId);
    await api(app).post('/api/v1/auth/impersonation/end').set(bearer(impersonated)).expect(201);
  });
});
