import { INestApplication } from '@nestjs/common';
import { PrismaClient, UserRole } from '@prisma/client';
import { api, bearer, bootApp, login, mkTenant, mkUser } from './helpers/e2e-app';
import { isDisposableTestDatabaseUrl } from './disposable-test-db';

const url = process.env.TEST_DATABASE_URL;
const enabled = process.env.AUTHZ248_ESPELHO_RACE === '1';
if (enabled && (!isDisposableTestDatabaseUrl(url) || new URL(url!).pathname !== '/authz248_espelho_race_test' || new URL(url!).port !== '55495')) throw new Error('Banco exclusivo authz248_espelho_race_test na porta 55495 obrigatório');

(enabled ? describe : describe.skip)('espelho delegado: revogação concorrente', () => {
  let app: INestApplication, db: PrismaClient;
  let tenant: number, actor: number, peer: number, area: number, cargo: number, token: string, adminToken: string;
  const path = (id: number) => `/api/v1/collaborator/equipe/espelho-ponto?usuarioId=${id}&competencia=2030-01`;
  async function aguardarLock(tabela = 'usuarios') {
    for (let i = 0; i < 100; i++) {
      const waiting = await db.$queryRaw<{ exists: boolean }[]>`SELECT EXISTS (SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND pid <> pg_backend_pid() AND wait_event_type = 'Lock' AND query LIKE ${`%FROM ${tabela}%`} AND query LIKE '%FOR SHARE%') AS "exists"`;
      if (waiting[0].exists) return;
      await new Promise(resolve => setTimeout(resolve, 25));
    }
    throw new Error('Leitura não chegou ao lock em 2,5 segundos');
  }
  beforeAll(async () => {
    ({ app, prisma: db } = await bootApp());
    tenant = (await mkTenant(db, 'Espelho race')).id;
    const a = await mkUser(db, 'Espelho race actor', UserRole.COLLABORATOR, tenant); actor = a.id;
    peer = (await mkUser(db, 'Espelho race peer', UserRole.COLLABORATOR, tenant)).id;
    const admin = await mkUser(db, 'Espelho race admin', UserRole.ADMIN, tenant);
    area = (await db.area.create({ data: { restauranteId: tenant, nome: 'Race setor' } })).id;
    await db.areaColaborador.create({ data: { areaId: area, usuarioId: peer } });
    cargo = (await db.cargo.create({ data: { restauranteId: tenant, nome: 'Race cargo', concessoes: { create: { acao: 'PONTO_ESPELHO_EQUIPE_LER', escopo: 'SETOR', alvoId: area } } } })).id;
    await db.usuario.update({ where: { id: actor }, data: { cargoId: cargo } });
    token = await login(app, a.email); adminToken = await login(app, admin.email);
  });
  afterAll(async () => { await app?.close(); await db?.$disconnect(); });

  it('permite somente leitura individual delegada; nega listagem ampla e escopo alheio', async () => {
    await api(app).get(path(peer)).set(bearer(token)).expect(200);
    await api(app).get('/api/v1/collaborator/equipe/espelho-ponto?competencia=2030-01').set(bearer(token)).expect(403);
    await api(app).get(path(actor)).set(bearer(token)).expect(403);
    await api(app).get('/api/v1/collaborator/espelho-ponto?competencia=2030-01').set(bearer(token)).expect(200);
  });

  it('nega leitura iniciada antes de revogar cargo mas bloqueada no ator', async () => {
    let pending!: Promise<number>;
    await db.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM usuarios WHERE id = ${actor} FOR UPDATE`;
      pending = api(app).get(path(peer)).set(bearer(token)).then(r => r.status);
      await aguardarLock();
      await tx.usuario.update({ where: { id: actor }, data: { cargoId: null } });
      expect(await Promise.race([pending.then(() => 'answered'), new Promise(resolve => setTimeout(() => resolve('blocked'), 250))])).toBe('blocked');
    });
    expect(await pending).toBe(403);
    await api(app).get('/api/v1/admin/espelho-ponto').query({ usuarioId: peer, competencia: '2030-01' }).set(bearer(adminToken)).expect(200);
  });

  it('nega leitura iniciada antes de remover pessoa do setor', async () => {
    await db.usuario.update({ where: { id: actor }, data: { cargoId: cargo } });
    let pending!: Promise<number>;
    await db.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM usuarios WHERE id = ${peer} FOR UPDATE`;
      pending = api(app).get(path(peer)).set(bearer(token)).then(r => r.status);
      await aguardarLock();
      await tx.areaColaborador.delete({ where: { areaId_usuarioId: { areaId: area, usuarioId: peer } } });
      expect(await Promise.race([pending.then(() => 'answered'), new Promise(resolve => setTimeout(() => resolve('blocked'), 250))])).toBe('blocked');
    });
    expect(await pending).toBe(403);
  });
});
