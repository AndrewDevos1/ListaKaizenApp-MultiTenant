import { INestApplication } from '@nestjs/common';
import { PrismaClient, UserRole } from '@prisma/client';
import { api, bearer, bootApp, describeDb, login, mkTenant, mkUser } from './helpers/e2e-app';

describeDb('segurança administrativa A/B (API e banco descartável)', () => {
  let app: INestApplication;
  let prisma: PrismaClient;
  let a: { id: number }, b: { id: number };
  let adminA: string, superAdmin: string;
  let employeeA: { id: number }, employeeB: { id: number };

  beforeAll(async () => {
    ({ app, prisma } = await bootApp());
    a = await mkTenant(prisma, 'Usuarios A');
    b = await mkTenant(prisma, 'Usuarios B');
    const admin = await mkUser(prisma, 'Admin A', UserRole.ADMIN, a.id);
    const root = await mkUser(prisma, 'Super Admin', UserRole.SUPER_ADMIN, null);
    employeeA = await mkUser(prisma, 'Funcionario A', UserRole.COLLABORATOR, a.id);
    employeeB = await mkUser(prisma, 'Funcionario B', UserRole.COLLABORATOR, b.id);
    adminA = await login(app, admin.email);
    superAdmin = await login(app, root.email);
  });
  afterAll(async () => {
    await app?.close();
    await prisma?.$disconnect();
  });

  it('nega promoção global e mantém role persistida', async () => {
    await api(app).put(`/api/v1/admin/usuarios/${employeeA.id}/role`)
      .set(bearer(adminA)).send({ role: 'SUPER_ADMIN' }).expect(403);
    expect((await prisma.usuario.findUniqueOrThrow({ where: { id: employeeA.id } })).role).toBe(UserRole.COLLABORATOR);
    await api(app).post('/api/v1/admin/usuarios').set(bearer(adminA))
      .send({ nome: 'Global', email: 'global-no-test@example.invalid', senha: 'senha-local', role: 'SUPER_ADMIN' }).expect(403);
    expect(await prisma.usuario.count({ where: { email: 'global-no-test@example.invalid' } })).toBe(0);
  });

  it('nega acesso cruzado e preserva conta de outro restaurante', async () => {
    const before = await prisma.usuario.findUniqueOrThrow({ where: { id: employeeB.id } });
    await api(app).put(`/api/v1/admin/usuarios/${employeeB.id}`).set(bearer(adminA))
      .send({ nome: 'Alterado' }).expect(404);
    await api(app).delete(`/api/v1/admin/usuarios/${employeeB.id}`).set(bearer(adminA)).expect(404);
    expect(await prisma.usuario.findUniqueOrThrow({ where: { id: employeeB.id } })).toEqual(before);
    const listed = await api(app).get('/api/v1/admin/usuarios').set(bearer(adminA)).expect(200);
    expect(listed.body.map((user: { id: number }) => user.id)).not.toContain(employeeB.id);
  });

  it('preserva administração local e suporte global legítimos', async () => {
    await api(app).put(`/api/v1/admin/usuarios/${employeeA.id}/role`)
      .set(bearer(adminA)).send({ role: 'ADMIN' }).expect(200);
    expect((await prisma.usuario.findUniqueOrThrow({ where: { id: employeeA.id } })).role).toBe(UserRole.ADMIN);
    const listed = await api(app).get(`/api/v1/admin/usuarios?restauranteId=${b.id}`)
      .set(bearer(superAdmin)).expect(200);
    expect(listed.body.map((user: { id: number }) => user.id)).toContain(employeeB.id);
  });
});
