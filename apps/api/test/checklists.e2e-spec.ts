import { INestApplication, ValidationPipe } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';
import { isDisposableTestDatabaseUrl } from './disposable-test-db';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';

const url = process.env.TEST_DATABASE_URL;
const d = isDisposableTestDatabaseUrl(url) ? describe : describe.skip;

jest.setTimeout(120000);

d('checklists #121 (HTTP + PostgreSQL real)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  let restauranteId: number;
  let otherRestauranteId: number;
  let adminToken: string;
  let superAdminToken: string;
  let otherAdminToken: string;
  let collaboratorToken: string;
  let ownerId: number;

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    process.env.JWT_SECRET = 'int-test-secret';
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    app.setGlobalPrefix('api');
    await app.init();
    await app.listen(0, '127.0.0.1');
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
    const suffix = Date.now();
    restauranteId = (await prisma.restaurante.create({ data: { nome: `Checklist ${suffix}` } })).id;
    otherRestauranteId = (await prisma.restaurante.create({ data: { nome: `Outro ${suffix}` } })).id;
    ownerId = (await prisma.usuario.create({ data: { nome: 'Owner', email: `owner-${suffix}@test.local`, senha: 'x', role: 'COLLABORATOR', aprovado: true, restauranteId } })).id;
    const admin = await prisma.usuario.create({ data: { nome: 'Admin', email: `admin-${suffix}@test.local`, senha: 'x', role: 'ADMIN', aprovado: true, restauranteId } });
    const otherAdmin = await prisma.usuario.create({ data: { nome: 'Admin B', email: `admin-b-${suffix}@test.local`, senha: 'x', role: 'ADMIN', aprovado: true, restauranteId: otherRestauranteId } });
    const superAdmin = await prisma.usuario.create({ data: { nome: 'Super', email: `super-${suffix}@test.local`, senha: 'x', role: 'SUPER_ADMIN', aprovado: true } });
    adminToken = jwt.sign({ sub: admin.id, role: 'ADMIN', restauranteId });
    superAdminToken = jwt.sign({ sub: superAdmin.id, role: 'SUPER_ADMIN', restauranteId });
    otherAdminToken = jwt.sign({ sub: otherAdmin.id, role: 'ADMIN', restauranteId: otherRestauranteId });
    collaboratorToken = jwt.sign({ sub: ownerId, role: 'COLLABORATOR', restauranteId });
  });

  afterAll(async () => { await app?.close(); });

  async function approvedQuick(items: Array<{ nome: string; quantidade?: number; unidade?: string; itemId?: number; observacao?: string; descartado?: boolean }>) {
    return prisma.listaRapida.create({ data: { restauranteId, usuarioId: ownerId, nome: 'Rápida', status: 'APROVADO', itens: { create: items } }, include: { itens: true } });
  }

  it('converte lista aprovada, preserva snapshots, descarta itens, suporta temporário e WhatsApp', async () => {
    const catalogo = await prisma.item.create({ data: { restauranteId, nome: 'Arroz atual', unidadeMedida: 'kg' } });
    const lista = await approvedQuick([
      { nome: 'Arroz na lista', quantidade: 2, unidade: 'pacote', itemId: catalogo.id, observacao: 'marca A' },
      { nome: 'Temporário', quantidade: 0, unidade: 'un', observacao: 'urgente' },
      { nome: 'Descartado', quantidade: 3, descartado: true },
    ]);
    const result = await request(app.getHttpServer()).post(`/api/v1/admin/listas-rapidas/${lista.id}/converter-checklist`).set('Authorization', `Bearer ${adminToken}`).send({ nome: 'Compra semanal', observacoes: 'até sexta', quantidades: [{ listaRapidaItemId: lista.itens[0].id, quantidade: 5 }] }).expect(201);
    expect(result.body).toMatchObject({ listaRapidaId: lista.id, nomeSnapshot: 'Compra semanal', observacoesSnapshot: 'até sexta' });
    expect(result.body.itens).toEqual(expect.arrayContaining([
      expect.objectContaining({ itemId: catalogo.id, nomeSnapshot: 'Arroz na lista', unidadeSnapshot: 'pacote', observacoesSnapshot: 'marca A', qtdPedida: 5 }),
      expect.objectContaining({ itemId: null, nomeSnapshot: 'Temporário', unidadeSnapshot: 'un', observacoesSnapshot: 'urgente', qtdPedida: 0 }),
    ]));
    expect(result.body.itens).toHaveLength(2);
    await prisma.item.update({ where: { id: catalogo.id }, data: { nome: 'Mudado', unidadeMedida: 'g' } });
    const detail = await request(app.getHttpServer()).get(`/api/v1/admin/checklists/${result.body.id}`).set('Authorization', `Bearer ${adminToken}`).expect(200);
    expect(detail.body.itens[0]).toHaveProperty('nomeSnapshot');
    const whatsApp = await request(app.getHttpServer()).get(`/api/v1/admin/checklists/${result.body.id}/whatsapp`).set('Authorization', `Bearer ${adminToken}`).expect(200);
    expect(whatsApp.body.texto).toContain('PENDENTES');
    await request(app.getHttpServer()).put(`/api/v1/admin/checklist-itens/${result.body.itens[0].id}/marcar`).set('Authorization', `Bearer ${adminToken}`).expect(200);
    expect((await request(app.getHttpServer()).get(`/api/v1/admin/checklists/${result.body.id}/whatsapp`).set('Authorization', `Bearer ${adminToken}`).expect(200)).body.texto).toContain('COMPRADOS');
  });

  it('rejeita conversão inválida sem escrita, isola tenant e RBAC', async () => {
    const pending = await prisma.listaRapida.create({ data: { restauranteId, usuarioId: ownerId, nome: 'Pendente', status: 'PENDENTE', itens: { create: [{ nome: 'X' }] } } });
    await request(app.getHttpServer()).post(`/api/v1/admin/listas-rapidas/${pending.id}/converter-checklist`).set('Authorization', `Bearer ${adminToken}`).send({}).expect(409);
    expect(await prisma.checklist.count({ where: { listaRapidaId: pending.id } })).toBe(0);
    const invalid = await approvedQuick([{ nome: 'Negativo', quantidade: -1 }]);
    await request(app.getHttpServer()).post(`/api/v1/admin/listas-rapidas/${invalid.id}/converter-checklist`).set('Authorization', `Bearer ${adminToken}`).send({}).expect(400);
    expect(await prisma.checklist.count({ where: { listaRapidaId: invalid.id } })).toBe(0);
    await request(app.getHttpServer()).post(`/api/v1/admin/listas-rapidas/${invalid.id}/converter-checklist`).set('Authorization', `Bearer ${collaboratorToken}`).send({}).expect(403);
    const ownerB = await prisma.usuario.create({ data: { nome: 'Owner B', email: `owner-b-${Date.now()}@test.local`, senha: 'x', role: 'COLLABORATOR', aprovado: true, restauranteId: otherRestauranteId } });
    const outsider = await prisma.listaRapida.create({ data: { restauranteId: otherRestauranteId, usuarioId: ownerB.id, nome: 'Outro tenant', status: 'APROVADO', itens: { create: [{ nome: 'X' }] } } });
    await request(app.getHttpServer()).post(`/api/v1/admin/listas-rapidas/${outsider.id}/converter-checklist`).set('Authorization', `Bearer ${adminToken}`).send({}).expect(404);
  });

  it('cria submissão apenas com pedidos aprovados, idempotente em corrida; transições só ABERTO', async () => {
    const item = await prisma.item.create({ data: { restauranteId, nome: 'Feijão', unidadeMedida: 'kg' } });
    const lista = await prisma.lista.create({ data: { restauranteId, nome: 'Lista origem' } });
    const submissao = await prisma.submissao.create({ data: { restauranteId, listaId: lista.id, usuarioId: ownerId, status: 'APROVADO', pedidos: { create: [{ itemId: item.id, qtdSolicitada: 4, status: 'APROVADO' }, { itemId: item.id, qtdSolicitada: 8, status: 'REJEITADO' }] } } });
    const [a, b] = await Promise.all([request(app.getHttpServer()).post('/api/v1/admin/checklists').set('Authorization', `Bearer ${adminToken}`).send({ submissaoId: submissao.id }), request(app.getHttpServer()).post('/api/v1/admin/checklists').set('Authorization', `Bearer ${adminToken}`).send({ submissaoId: submissao.id })]);
    expect([a.status, b.status].sort()).toEqual([201, 409]);
    const checklist = await prisma.checklist.findFirstOrThrow({ where: { submissaoId: submissao.id }, include: { itens: true } });
    expect(checklist.itens).toHaveLength(1);
    const finalizados = await Promise.all([request(app.getHttpServer()).put(`/api/v1/admin/checklists/${checklist.id}/finalizar`).set('Authorization', `Bearer ${adminToken}`), request(app.getHttpServer()).put(`/api/v1/admin/checklists/${checklist.id}/finalizar`).set('Authorization', `Bearer ${adminToken}`)]);
    expect(finalizados.map((r) => r.status).sort()).toEqual([200, 400]);
    await request(app.getHttpServer()).put(`/api/v1/admin/checklists/${checklist.id}/reabrir`).set('Authorization', `Bearer ${adminToken}`).expect(200);
    const checklistItem = checklist.itens[0];
    const toggles = await Promise.all([
      request(app.getHttpServer()).put(`/api/v1/admin/checklist-itens/${checklistItem.id}/marcar`).set('Authorization', `Bearer ${adminToken}`),
      request(app.getHttpServer()).put(`/api/v1/admin/checklist-itens/${checklistItem.id}/marcar`).set('Authorization', `Bearer ${adminToken}`),
    ]);
    expect(toggles.map((response) => response.status).sort()).toEqual([200, 200]);
    expect((await prisma.checklistItem.findUniqueOrThrow({ where: { id: checklistItem.id } })).marcado).toBe(false);
  });
});
