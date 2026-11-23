import { INestApplication } from '@nestjs/common';
import { PrismaClient, UserRole } from '@prisma/client';
import { api, bearer, bootApp, describeDb, login, mkTenant, mkUser } from './helpers/e2e-app';

describeDb('E2E Prontuários (API + PostgreSQL descartável)', () => {
  let app: INestApplication;
  let prisma: PrismaClient;
  let tenantA: { id: number }, tenantB: { id: number };
  let adminA: string, adminB: string, superAdmin: string, colaborador: string;
  let funcionarioId: number, colaboradorDesligadoId: number, adminAlvoId: number;
  const get = (token: string, path: string) => api(app).get(`/api/v1${path}`).set(bearer(token));
  const post = (token: string, path: string, body: object) => api(app).post(`/api/v1${path}`).set(bearer(token)).send(body);

  beforeAll(async () => {
    ({ app, prisma } = await bootApp());
    tenantA = await mkTenant(prisma, 'Prontuario A');
    tenantB = await mkTenant(prisma, 'Prontuario B');
    const [a, b, superUser, funcionario, desligado, adminAlvo] = await Promise.all([
      mkUser(prisma, 'Admin Prontuario A', UserRole.ADMIN, tenantA.id),
      mkUser(prisma, 'Admin Prontuario B', UserRole.ADMIN, tenantB.id),
      mkUser(prisma, 'Super Prontuario', UserRole.SUPER_ADMIN, null),
      mkUser(prisma, 'Funcionaria Prontuario', UserRole.COLLABORATOR, tenantA.id),
      mkUser(prisma, 'Funcionaria Desligada', UserRole.COLLABORATOR, tenantA.id),
      mkUser(prisma, 'Admin Alvo', UserRole.ADMIN, tenantA.id),
    ]);
    funcionarioId = funcionario.id;
    colaboradorDesligadoId = desligado.id;
    adminAlvoId = adminAlvo.id;
    await prisma.usuario.update({ where: { id: colaboradorDesligadoId }, data: { ativo: false } });
    [adminA, adminB, superAdmin, colaborador] = await Promise.all([login(app, a.email), login(app, b.email), login(app, superUser.email), login(app, funcionario.email)]);
  });

  afterAll(async () => { await app?.close(); await prisma?.$disconnect(); });

  it('consulta histórico próprio, separa tenants, exige role e SUPER_ADMIN seleciona tenant', async () => {
    await post(adminA, '/admin/atestados', { usuarioId: funcionarioId, inicio: '2026-11-03', fim: '2026-11-03', motivo: 'Consulta médica' }).expect(201);
    await post(adminA, '/admin/ausencias/classificar', { usuarioId: funcionarioId, data: '2026-11-04', tipo: 'FOLGA', motivo: 'Escala' }).expect(201);

    const proprio = await get(adminA, `/admin/prontuarios/${funcionarioId}`).expect(200);
    expect(proprio.body.funcionario).toEqual({ id: funcionarioId, nome: 'Funcionaria Prontuario', ativo: true });
    for (const campo of ['email', 'username', 'role', 'aprovado', 'criadoEm']) expect(proprio.body.funcionario).not.toHaveProperty(campo);
    expect(proprio.body.atestados).toHaveLength(1);
    expect(proprio.body.atestados[0]).toMatchObject({ motivo: 'Consulta médica', situacao: 'PENDENTE', criadoPor: { nome: 'Admin Prontuario A' } });
    expect(proprio.body.ausencias).toHaveLength(1);
    expect(proprio.body.ausencias[0]).toMatchObject({ tipo: 'FOLGA', motivo: 'Escala', classificadoPor: { nome: 'Admin Prontuario A' } });
    expect(await prisma.appLog.count({ where: { restauranteId: tenantA.id, acao: { in: ['ATESTADO_CRIADO', 'CLASSIFICAR_AUSENCIA'] } } })).toBe(2);

    const adminAlvo = await get(adminA, `/admin/prontuarios/${adminAlvoId}`).expect(404);
    expect(adminAlvo.body).not.toHaveProperty('funcionario');
    const desligado = await get(adminA, `/admin/prontuarios/${colaboradorDesligadoId}`).expect(200);
    expect(desligado.body.funcionario).toEqual({ id: colaboradorDesligadoId, nome: 'Funcionaria Desligada', ativo: false });
    await get(adminB, `/admin/prontuarios/${funcionarioId}`).expect(404);
    await get(colaborador, `/admin/prontuarios/${funcionarioId}`).expect(403);
    await get(superAdmin, `/admin/prontuarios/${funcionarioId}`).expect(403);
    await get(superAdmin, `/admin/prontuarios/${funcionarioId}?restauranteId=${tenantA.id}`).expect(200);
  });
});
