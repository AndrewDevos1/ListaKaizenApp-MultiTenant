import { INestApplication } from '@nestjs/common';
import { ContadorPermissao, PrismaClient, UserRole } from '@prisma/client';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { api, bearer, bootApp, describeDb, login, mkTenant, mkUser } from './helpers/e2e-app';

describeDb('E2E portal contador', () => {
  let app: INestApplication; let prisma: PrismaClient; let storage: string;
  let a: { id: number }; let b: { id: number }; let contador: { id: number; email: string }; let funcionario: { id: number; nome: string }; let admin: { email: string };
  let contadorToken: string; let adminToken: string;
  const get = (path: string) => api(app).get(`/api/v1${path}`).set(bearer(contadorToken));

  beforeAll(async () => {
    storage = await mkdtemp(join(tmpdir(), 'kaizen-contador-')); process.env.PRIVATE_DOCUMENT_STORAGE = storage;
    ({ app, prisma } = await bootApp()); a = await mkTenant(prisma, 'Contador A'); b = await mkTenant(prisma, 'Contador B');
    [contador, funcionario, admin] = await Promise.all([
      mkUser(prisma, 'Contador', UserRole.CONTADOR, null), mkUser(prisma, 'Funcionario', UserRole.COLLABORATOR, a.id), mkUser(prisma, 'Admin', UserRole.ADMIN, a.id),
    ]);
    [contadorToken, adminToken] = await Promise.all([login(app, contador.email), login(app, admin.email)]);
  });
  afterAll(async () => { await app?.close(); await prisma?.$disconnect(); await rm(storage, { recursive: true, force: true }); delete process.env.PRIVATE_DOCUMENT_STORAGE; });

  it('separa PONTO de DOCUMENTOS, exige tenant e vínculo explícito', async () => {
    await get('/contador/funcionarios').expect(403);
    await prisma.contadorRestaurante.create({ data: { contadorId: contador.id, restauranteId: a.id, permissoes: [ContadorPermissao.PONTO] } });
    await prisma.contadorFuncionario.create({ data: { contadorId: contador.id, restauranteId: a.id, funcionarioId: funcionario.id } });
    await get(`/contador/funcionarios?restauranteId=${a.id}`).expect(200).expect((r) => expect(r.body).toEqual([{ id: funcionario.id, nome: funcionario.nome }]));
    await get(`/contador/funcionarios/${funcionario.id}/ponto?restauranteId=${a.id}`).expect(200);
    await get(`/contador/funcionarios/${funcionario.id}/documentos?restauranteId=${a.id}`).expect(403);
    await get(`/contador/funcionarios/${funcionario.id}/ponto?restauranteId=${b.id}`).expect(403);
  });

  it('configuração ADMIN revoga vínculos e DOCUMENTOS baixa por fachada autorizada', async () => {
    await api(app).post(`/api/v1/admin/contador/vinculos`).set(bearer(adminToken)).send({ contadorId: contador.id, funcionarioId: funcionario.id, permissoes: ['DOCUMENTOS'] }).expect(201);
    const upload = await api(app).post(`/api/v1/admin/prontuarios/${funcionario.id}/documentos`).set(bearer(adminToken)).attach('file', Buffer.from('%PDF-1.7\ncontador'), { filename: 'privado.pdf', contentType: 'application/pdf' }).expect(201);
    await get(`/contador/funcionarios/${funcionario.id}/ponto?restauranteId=${a.id}`).expect(403);
    await get(`/contador/funcionarios/${funcionario.id}/documentos?restauranteId=${a.id}`).expect(200).expect((r) => expect(r.body[0]).not.toHaveProperty('storageKey'));
    const download = await get(`/contador/funcionarios/${funcionario.id}/documentos/${upload.body.id}?restauranteId=${a.id}`).expect(200);
    expect(download.headers['cache-control']).toBe('no-store'); expect(download.headers['x-content-type-options']).toBe('nosniff'); expect(download.body).toEqual(Buffer.from('%PDF-1.7\ncontador'));
    await api(app).post(`/api/v1/admin/contador/vinculos`).set(bearer(adminToken)).send({ contadorId: contador.id, funcionarioId: funcionario.id, permissoes: [] }).expect(201);
    expect(await prisma.contadorFuncionario.count({ where: { contadorId: contador.id, restauranteId: a.id } })).toBe(0);
    await get(`/contador/funcionarios/${funcionario.id}/documentos?restauranteId=${a.id}`).expect(403);
  });
});
