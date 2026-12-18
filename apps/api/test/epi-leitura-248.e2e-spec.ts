import { INestApplication } from '@nestjs/common';
import { PrismaClient, UserRole } from '@prisma/client';
import { api, bearer, bootApp, login, mkTenant, mkUser } from './helpers/e2e-app';
import { isDisposableTestDatabaseUrl } from './disposable-test-db';

const url = process.env.TEST_DATABASE_URL;
const enabled = process.env.AUTHZ248_EPI_HTTP === '1';
if (enabled && (!isDisposableTestDatabaseUrl(url) || new URL(url!).pathname !== '/authz248_epi_http_test' || new URL(url!).port !== '59878')) throw new Error('Banco exclusivo authz248_epi_http_test na porta 59878 obrigatório');

(enabled ? describe : describe.skip)('EPI delegado HTTP e revogação', () => {
  let app: INestApplication, db: PrismaClient;
  let tenant: number, actor: number, peer: number, outsider: number, area: number, cargo: number, token: string;
  const path = (id: number) => `/api/v1/admin/entregas-epi/funcionarios/${id}`;
  beforeAll(async () => {
    ({ app, prisma: db } = await bootApp());
    tenant = (await mkTenant(db, 'EPI HTTP', { moduloAlmoxarifadoEpi: true })).id;
    const a = await mkUser(db, 'EPI actor', UserRole.COLLABORATOR, tenant); actor = a.id;
    peer = (await mkUser(db, 'EPI peer', UserRole.COLLABORATOR, tenant)).id;
    const other = (await mkTenant(db, 'EPI other', { moduloAlmoxarifadoEpi: true })).id;
    outsider = (await mkUser(db, 'EPI outsider', UserRole.COLLABORATOR, other)).id;
    area = (await db.area.create({ data: { restauranteId: tenant, nome: 'EPI setor' } })).id;
    await db.areaColaborador.create({ data: { areaId: area, usuarioId: peer } });
    cargo = (await db.cargo.create({ data: { restauranteId: tenant, nome: 'EPI cargo', concessoes: { create: { acao: 'EPI_ENTREGAS_LER', escopo: 'SETOR', alvoId: area } } } })).id;
    await db.usuario.update({ where: { id: actor }, data: { cargoId: cargo } });
    token = await login(app, a.email);
  });
  afterAll(async () => { await app?.close(); await db?.$disconnect(); });

  it('restringe alvo, detalhe, rota ampla e mutações', async () => {
    const entrega = await db.entregaEpi.create({ data: { restauranteId: tenant, funcionarioId: peer, criadoPorId: actor, chaveIdempotencia: 'epi-http-248', hashCriacao: 'fixture', observacoes: 'sigiloso' } });
    const lista = await api(app).get(path(peer)).set(bearer(token)).expect(200);
    expect(lista.body).toEqual([expect.objectContaining({ id: entrega.id, funcionarioId: peer })]);
    expect(JSON.stringify(lista.body)).not.toMatch(/sigiloso|chaveIdempotencia|hashCriacao|aceiteTermo|valorReferencia/);
    const detalhe = await api(app).get(path(peer) + '/' + entrega.id).set(bearer(token)).expect(200);
    expect(detalhe.body).toEqual(lista.body[0]);
    await api(app).get(path(outsider)).set(bearer(token)).expect(403);
    await api(app).get(path(actor)).set(bearer(token)).expect(403);
    await api(app).get(path(peer) + '/999999').set(bearer(token)).expect(403);
    await api(app).get('/api/v1/admin/entregas-epi').set(bearer(token)).expect(403);
    await api(app).post('/api/v1/admin/entregas-epi').set(bearer(token)).send({}).expect(403);
  });

  it('revoga cargo e setor na sessão aberta', async () => {
    await db.usuario.update({ where: { id: actor }, data: { cargoId: null } });
    await api(app).get(path(peer)).set(bearer(token)).expect(403);
    await db.usuario.update({ where: { id: actor }, data: { cargoId: cargo } });
    await db.areaColaborador.delete({ where: { areaId_usuarioId: { areaId: area, usuarioId: peer } } });
    await api(app).get(path(peer)).set(bearer(token)).expect(403);
  });

  it('nega leitura iniciada antes da revogação concorrente do cargo', async () => {
    let pending!: Promise<number>;
    await db.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM usuarios WHERE id = ${actor} FOR UPDATE`;
      pending = api(app).get(path(peer)).set(bearer(token)).then(r => r.status);
      let waiting = false;
      for (let i = 0; i < 100; i++) {
        const [state] = await db.$queryRaw<{ waiting: boolean }[]>`SELECT EXISTS (SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND pid <> pg_backend_pid() AND wait_event_type = 'Lock' AND query LIKE '%FROM usuarios%' AND query LIKE '%FOR SHARE%') AS waiting`;
        if (state.waiting) { waiting = true; break; }
        await new Promise(resolve => setTimeout(resolve, 25));
      }
      expect(waiting).toBe(true);
      await tx.usuario.update({ where: { id: actor }, data: { cargoId: null } });
      expect(await Promise.race([pending.then(() => 'answered'), new Promise(resolve => setTimeout(() => resolve('blocked'), 250))])).toBe('blocked');
    });
    expect(await pending).toBe(403);
    await db.usuario.update({ where: { id: actor }, data: { cargoId: cargo } });
  });

  it('revoga módulo na sessão aberta', async () => {
    await db.areaColaborador.create({ data: { areaId: area, usuarioId: peer } });
    await db.restaurante.update({ where: { id: tenant }, data: { moduloAlmoxarifadoEpi: false } });
    await api(app).get(path(peer)).set(bearer(token)).expect(403);
  });
});
