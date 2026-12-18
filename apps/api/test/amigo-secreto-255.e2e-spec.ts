import { INestApplication } from '@nestjs/common';
import { PrismaClient, UserRole } from '@prisma/client';
import { api, bearer, bootApp, login, mkTenant, mkUser } from './helpers/e2e-app';
import { isDisposableTestDatabaseUrl } from './disposable-test-db';

const url = process.env.TEST_DATABASE_URL;
const enabled = process.env.AMIGO255_HTTP === '1';
if (enabled && (!isDisposableTestDatabaseUrl(url) || new URL(url!).hostname !== '127.0.0.1' || new URL(url!).port !== '55495' || new URL(url!).pathname !== '/amigo255_test')) {
  throw new Error('HTTP #255 exige PostgreSQL local 127.0.0.1:55495/amigo255_test exclusivo');
}

(enabled ? describe : describe.skip)('amigo secreto #255 HTTP e PostgreSQL descartável', () => {
  let app: INestApplication;
  let db: PrismaClient;
  let a: number, b: number, adminA: string, adminB: string, gerente: string, superAdmin: string, adminAId: number;
  let funcionariosA: { id: number; nome: string }[], funcionarioB: { id: number; nome: string };
  const path = '/api/v1/admin/usuarios/amigo-secreto/funcionarios';
  const get = (token: string, query = '') => api(app).get(path + query).set(bearer(token));

  beforeAll(async () => {
    ({ app, prisma: db } = await bootApp());
    const tenantA = await mkTenant(db, 'Amigo 255 A');
    const tenantB = await mkTenant(db, 'Amigo 255 B');
    a = tenantA.id; b = tenantB.id;
    const admin = await mkUser(db, 'Amigo Admin A', UserRole.ADMIN, a);
    const otherAdmin = await mkUser(db, 'Amigo Admin B', UserRole.ADMIN, b);
    const root = await mkUser(db, 'Amigo Root', UserRole.SUPER_ADMIN, null);
    const first = await mkUser(db, 'Amigo Zeta', UserRole.COLLABORATOR, a);
    const second = await mkUser(db, 'Amigo Alfa', UserRole.COLLABORATOR, a);
    funcionarioB = await mkUser(db, 'Amigo Estrangeiro', UserRole.COLLABORATOR, b);
    await mkUser(db, 'Amigo Inativo', UserRole.COLLABORATOR, a, { ativo: false });
    await mkUser(db, 'Amigo Pendente', UserRole.COLLABORATOR, a, { aprovado: false });
    await mkUser(db, 'Amigo Fornecedor', UserRole.SUPPLIER, a);
    const manager = await mkUser(db, 'Amigo Gerente', UserRole.COLLABORATOR, a);
    const cargo = await db.cargo.create({ data: { restauranteId: a, nome: 'Gerente Amigo 255', ativo: true } });
    await db.usuario.update({ where: { id: manager.id }, data: { cargoId: cargo.id } });
    funcionariosA = [second, manager, first].map(({ id, nome }) => ({ id, nome }));
    adminAId = admin.id;
    [adminA, adminB, gerente, superAdmin] = await Promise.all([
      login(app, admin.email), login(app, otherAdmin.email), login(app, manager.email), login(app, root.email),
    ]);
  });

  afterAll(async () => { await app?.close(); await db?.$disconnect(); });

  it('ADMIN A recebe só colaboradores ativos e aprovados, ordenados, somente id/nome', async () => {
    const response = await get(adminA).expect(200);
    expect(response.body).toEqual(funcionariosA);
    expect(response.body.some((user: { id: number }) => user.id === funcionarioB.id)).toBe(false);
  });

  it('ADMIN B recebe exclusivamente seus colaboradores', async () => {
    expect((await get(adminB).expect(200)).body).toEqual([{ id: funcionarioB.id, nome: funcionarioB.nome }]);
  });

  it('COLLABORATOR com cargo gerente não acessa, sem vazamento', async () => {
    const response = await get(gerente).expect(403);
    expect(JSON.stringify(response.body)).not.toContain(funcionarioB.nome);
    expect(JSON.stringify(response.body)).not.toContain(funcionariosA[0].nome);
  });

  it('SUPER_ADMIN sem personificação não acessa, mesmo com query tenant', async () => {
    for (const query of ['', `?restauranteId=${a}`]) {
      const response = await get(superAdmin, query).expect(403);
      expect(JSON.stringify(response.body)).not.toContain(funcionarioB.nome);
    }
  });

  it('personificação de ADMIN A pelo SUPER_ADMIN não libera a rota', async () => {
    const started = await api(app).post('/api/v1/auth/impersonation/start').set(bearer(superAdmin))
      .send({ targetUserId: adminAId, restauranteId: a }).expect(201);
    const effective = started.body.accessToken as string;
    expect(effective).toEqual(expect.any(String));
    try {
      const response = await get(effective).expect(403);
      expect(JSON.stringify(response.body)).not.toContain(funcionariosA[0].nome);
    } finally {
      await api(app).post('/api/v1/auth/impersonation/end').set(bearer(effective)).expect(201);
    }
  });

  it('query restauranteId adversarial não desloca o escopo de ADMIN A', async () => {
    const response = await get(adminA, `?restauranteId=${b}`).expect(200);
    expect(response.body).toEqual(funcionariosA);
    expect(JSON.stringify(response.body)).not.toContain(funcionarioB.nome);
  });

  it('tenant desativado nega acesso sem expor colaboradores', async () => {
    await db.restaurante.update({ where: { id: a }, data: { ativo: false } });
    try {
      const response = await get(adminA).expect(403);
      expect(JSON.stringify(response.body)).not.toContain(funcionariosA[0].nome);
    } finally {
      await db.restaurante.update({ where: { id: a }, data: { ativo: true } });
    }
  });

  it('sem autenticação não entrega dados', async () => {
    const response = await api(app).get(path).expect(401);
    expect(JSON.stringify(response.body)).not.toContain(funcionariosA[0].nome);
  });
});
