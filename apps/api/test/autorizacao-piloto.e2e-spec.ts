import { INestApplication } from '@nestjs/common';
import { PrismaClient, UserRole } from '@prisma/client';
import { api, bearer, bootApp, login, mkTenant, mkUser } from './helpers/e2e-app';
import { isDisposableTestDatabaseUrl } from './disposable-test-db';

// Opt-in: TEST_DATABASE_URL must identify the exclusive local fixture.
const url = process.env.TEST_DATABASE_URL;
const enabled = process.env.AUTHZ247_HTTP === '1';
if (enabled && (!isDisposableTestDatabaseUrl(url) || new URL(url!).pathname !== '/authz247_http_test' || new URL(url!).port !== '55495')) {
  throw new Error('HTTP exige banco exclusivo authz247_http_test no PostgreSQL local porta 55495');
}
(enabled ? describe : describe.skip)('pilot own mirror through HTTP and disposable PostgreSQL', () => {
  let app: INestApplication;
  let db: PrismaClient;
  let a: number, b: number, own: number, other: number, inactive: number, foreignId: number;
  let ownToken: string, otherToken: string, bToken: string, inactiveToken: string, adminToken: string, superToken: string;
  const mirror = (token: string, query = '') => api(app).get(`/api/v1/collaborator/espelho-ponto?competencia=2026-11${query}`).set(bearer(token));

  beforeAll(async () => {
    ({ app, prisma: db } = await bootApp());
    const tenantA = await mkTenant(db, 'Authz Pilot A');
    const tenantB = await mkTenant(db, 'Authz Pilot B');
    a = tenantA.id; b = tenantB.id;
    const self = await mkUser(db, 'Authz Pilot Self', UserRole.COLLABORATOR, a);
    const peer = await mkUser(db, 'Authz Pilot Peer', UserRole.COLLABORATOR, a);
    const disabled = await mkUser(db, 'Authz Pilot Disabled', UserRole.COLLABORATOR, a);
    const foreign = await mkUser(db, 'Authz Pilot Foreign', UserRole.COLLABORATOR, b);
    const admin = await mkUser(db, 'Authz Pilot Admin', UserRole.ADMIN, a);
    const operator = await mkUser(db, 'Authz Pilot Operator', UserRole.SUPER_ADMIN, null);
    own = self.id; other = peer.id; inactive = disabled.id; foreignId = foreign.id;
    [ownToken, otherToken, bToken, inactiveToken, adminToken, superToken] = await Promise.all([
      login(app, self.email), login(app, peer.email), login(app, foreign.email), login(app, disabled.email), login(app, admin.email), login(app, operator.email),
    ]);
  });
  afterAll(async () => { await app?.close(); await db?.$disconnect(); });

  it('serves only the authenticated subject and rejects query subject substitution across tenants', async () => {
    const self = await mirror(ownToken).expect(200);
    expect(self.body).toMatchObject({ competencia: '2026-11' });
    await mirror(otherToken).expect(200);
    await mirror(bToken).expect(200);
    await mirror(ownToken, `&usuarioId=${other}`).expect(403);
    await mirror(ownToken, `&usuarioId=${inactive}`).expect(403);
    await mirror(ownToken, `&usuarioId=${foreignId}`).expect(403);
    await mirror(ownToken, `&restauranteId=${b}`).expect(403);
    await mirror(ownToken, `&restauranteId=${a}`).expect(200);
    await api(app).get('/api/v1/collaborator/espelho-ponto?competencia=2026-11').expect(401);
    expect(await db.registroPonto.count({ where: { restauranteId: a } })).toBe(0);
  });

  it('revalidates inactive user and disabled module even for an issued token', async () => {
    await db.usuario.update({ where: { id: inactive }, data: { ativo: false } });
    expect([401, 403]).toContain((await mirror(inactiveToken)).status);
    await db.restaurante.update({ where: { id: a }, data: { moduloPonto: false } });
    expect((await mirror(ownToken)).status).toBe(403);
    await db.restaurante.update({ where: { id: a }, data: { moduloPonto: true } });
    await mirror(ownToken).expect(200);
  });

  it('personification retains own scope; foreign subject remains denied', async () => {
    const start = await api(app).post('/api/v1/auth/impersonation/start').set(bearer(superToken))
      .send({ targetUserId: own, restauranteId: a }).expect(201);
    const effective = start.body.accessToken as string;
    expect(effective).toBeTruthy();
    await mirror(effective).expect(200);
    await mirror(effective, `&usuarioId=${other}`).expect(403);
    await api(app).post('/api/v1/auth/impersonation/end').set(bearer(effective)).expect(201);
    expect([401, 403]).toContain((await mirror(effective)).status);
  });

  it('revoked cross-tenant grant cannot cross tenant boundary, including direct SQL', async () => {
    const grant = await db.autorizacaoConcessao.create({ data: {
      restauranteId: a, principalId: own, acao: 'PONTO_ESPELHO_LER', escopo: 'PROPRIO',
    } });
    await db.autorizacaoConcessao.update({ where: { id: grant.id }, data: { revogadaEm: new Date() } });
    expect(await db.autorizacaoConcessao.count({ where: { id: grant.id, revogadaEm: null } })).toBe(0);
    await mirror(ownToken).expect(200); // intrinsic self access, independent of revoked grant
    await mirror(ownToken, `&usuarioId=${other}`).expect(403);
    await expect(db.$executeRaw`UPDATE autorizacao_concessoes SET restaurante_id = ${b} WHERE id = ${grant.id}`).rejects.toThrow();
    expect((await db.autorizacaoConcessao.findUniqueOrThrow({ where: { id: grant.id } })).restauranteId).toBe(a);
    await mirror(adminToken, `&usuarioId=${other}`).expect(403);
    await expect(db.$executeRaw`INSERT INTO autorizacao_concessoes (restaurante_id, principal_id, acao, escopo, alvo_id) VALUES (${a}, ${own}, 'PONTO_ESPELHO_LER', 'FUNCIONARIO'::"AutorizacaoEscopo", NULL)`).rejects.toThrow();
    expect(await db.autorizacaoConcessao.count({ where: { principalId: own, escopo: 'FUNCIONARIO' } })).toBe(0);
  });
});
