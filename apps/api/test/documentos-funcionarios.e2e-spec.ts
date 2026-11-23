import { INestApplication } from '@nestjs/common';
import { PrismaClient, UserRole } from '@prisma/client';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { api, bearer, bootApp, describeDb, login, mkTenant, mkUser } from './helpers/e2e-app';

describeDb('E2E documentos de funcionário fail-closed (API + PostgreSQL descartável)', () => {
  let app: INestApplication, prisma: PrismaClient, storage: string;
  let tenantA: { id: number }, tenantB: { id: number }, funcionario: { id: number };
  let adminA: string, adminB: string, superAdmin: string;
  const pdf = Buffer.from('%PDF-1.7\n');
  const get = (token: string, path: string) => api(app).get(`/api/v1${path}`).set(bearer(token));

  beforeAll(async () => {
    storage = await mkdtemp(join(tmpdir(), 'kaizen-documentos-'));
    process.env.PRIVATE_DOCUMENT_STORAGE = storage;
    ({ app, prisma } = await bootApp());
    tenantA = await mkTenant(prisma, 'Documentos A'); tenantB = await mkTenant(prisma, 'Documentos B');
    const [a, b, s, f] = await Promise.all([
      mkUser(prisma, 'Admin Documentos A', UserRole.ADMIN, tenantA.id), mkUser(prisma, 'Admin Documentos B', UserRole.ADMIN, tenantB.id),
      mkUser(prisma, 'Super Documentos', UserRole.SUPER_ADMIN, null), mkUser(prisma, 'Funcionaria Documento', UserRole.COLLABORATOR, tenantA.id),
    ]);
    funcionario = f;
    [adminA, adminB, superAdmin] = await Promise.all([login(app, a.email), login(app, b.email), login(app, s.email)]);
  });
  afterAll(async () => { await app?.close(); await prisma?.$disconnect(); await rm(storage, { recursive: true, force: true }); delete process.env.PRIVATE_DOCUMENT_STORAGE; });

  it('persiste somente metadados privados tenant scoped, bloqueia tenant errado e audita acesso', async () => {
    const enviado = await api(app).post(`/api/v1/admin/prontuarios/${funcionario.id}/documentos`).set(bearer(adminA)).attach('file', pdf, { filename: 'atestado.pdf', contentType: 'application/pdf' }).expect(201);
    expect(enviado.body).toMatchObject({ nome: 'atestado.pdf', tipo: 'application/pdf', tamanho: pdf.length });
    expect(enviado.body).not.toHaveProperty('storageKey');
    const documento = await prisma.documentoFuncionario.findUniqueOrThrow({ where: { id: enviado.body.id } });
    expect(documento).toMatchObject({ restauranteId: tenantA.id, funcionarioId: funcionario.id, mimeType: 'application/pdf' });
    expect(documento.storageKey).toMatch(/^funcionarios\/\d+\/\d+\/[0-9a-f-]+\.pdf$/);
    await get(adminA, `/admin/prontuarios/${funcionario.id}/documentos`).expect(200).expect((r) => expect(r.body[0]).not.toHaveProperty('storageKey'));
    await get(adminB, `/admin/prontuarios/${funcionario.id}/documentos`).expect(404);
    await get(adminB, `/admin/prontuarios/${funcionario.id}/documentos/${documento.id}`).expect(404);
    await get(superAdmin, `/admin/prontuarios/${funcionario.id}/documentos/${documento.id}`).expect(403);
    const baixado = await get(superAdmin, `/admin/prontuarios/${funcionario.id}/documentos/${documento.id}?restauranteId=${tenantA.id}`).expect(200);
    expect(baixado.headers['cache-control']).toBe('no-store'); expect(baixado.headers['x-content-type-options']).toBe('nosniff'); expect(baixado.body).toEqual(pdf);
    expect(await prisma.appLog.count({ where: { restauranteId: tenantA.id, entidade: 'DocumentoFuncionario', acao: { in: ['DOCUMENTO_FUNCIONARIO_ENVIADO', 'DOCUMENTO_FUNCIONARIO_ACESSADO'] } } })).toBe(2);
  });

  it('rejeita conteúdo inválido sem metadado nem blob', async () => {
    const antes = await prisma.documentoFuncionario.count({ where: { restauranteId: tenantA.id } });
    await api(app).post(`/api/v1/admin/prontuarios/${funcionario.id}/documentos`).set(bearer(adminA)).attach('file', Buffer.from('<html>'), { filename: 'x.pdf', contentType: 'application/pdf' }).expect(400);
    expect(await prisma.documentoFuncionario.count({ where: { restauranteId: tenantA.id } })).toBe(antes);
  });
});
