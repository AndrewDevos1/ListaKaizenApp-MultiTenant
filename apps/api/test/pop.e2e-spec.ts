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

d('POPs #91 and legacy contracts (HTTP + PostgreSQL)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  let restauranteId: number;
  let otherRestauranteId: number;
  let adminToken: string;
  let otherAdminToken: string;
  let collaboratorToken: string;
  let collaborator2Token: string;
  let collaboratorId: number;

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    process.env.JWT_SECRET = 'test-secret';
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    app.setGlobalPrefix('api');
    await app.init();
    await app.listen(0, '127.0.0.1');
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
    const suffix = Date.now();
    restauranteId = (await prisma.restaurante.create({ data: { nome: `POP ${suffix}` } })).id;
    otherRestauranteId = (await prisma.restaurante.create({ data: { nome: `POP B ${suffix}` } })).id;
    const admin = await prisma.usuario.create({ data: { nome: 'Admin', email: `pop-admin-${suffix}@test.local`, senha: 'x', role: 'ADMIN', aprovado: true, restauranteId } });
    const otherAdmin = await prisma.usuario.create({ data: { nome: 'Admin B', email: `pop-admin-b-${suffix}@test.local`, senha: 'x', role: 'ADMIN', aprovado: true, restauranteId: otherRestauranteId } });
    const collaborator = await prisma.usuario.create({ data: { nome: 'Colaborador', email: `pop-col-${suffix}@test.local`, senha: 'x', role: 'COLLABORATOR', aprovado: true, restauranteId } });
    const collaborator2 = await prisma.usuario.create({ data: { nome: 'Outro', email: `pop-col-b-${suffix}@test.local`, senha: 'x', role: 'COLLABORATOR', aprovado: true, restauranteId } });
    collaboratorId = collaborator.id;
    adminToken = jwt.sign({ sub: admin.id, role: 'ADMIN', restauranteId });
    otherAdminToken = jwt.sign({ sub: otherAdmin.id, role: 'ADMIN', restauranteId: otherRestauranteId });
    collaboratorToken = jwt.sign({ sub: collaborator.id, role: 'COLLABORATOR', restauranteId });
    collaborator2Token = jwt.sign({ sub: collaborator2.id, role: 'COLLABORATOR', restauranteId });
  });

  afterAll(async () => { await app?.close(); });

  it('preserves legacy template and execution lifecycle', async () => {
    const template = await request(app.getHttpServer()).post('/api/v1/admin/pop/templates').set('Authorization', `Bearer ${adminToken}`).send({ nome: 'Legado', tipo: 'OPERACIONAL', passos: [{ descricao: 'Medir', ordem: 1 }] }).expect(201);
    await request(app.getHttpServer()).get('/api/v1/collaborator/pop/templates').set('Authorization', `Bearer ${collaboratorToken}`).expect(200).expect(({ body }) => expect(body.some((row: { id: number }) => row.id === template.body.id)).toBe(true));
    const execution = await request(app.getHttpServer()).post('/api/v1/collaborator/pop/execucoes').set('Authorization', `Bearer ${collaboratorToken}`).send({ templateId: template.body.id }).expect(201);
    const passoId = execution.body.itens[0].passoId;
    await request(app.getHttpServer()).put(`/api/v1/collaborator/pop/execucoes/${execution.body.id}/passos/${passoId}/marcar`).set('Authorization', `Bearer ${collaboratorToken}`).send({ marcado: true }).expect(200);
    await request(app.getHttpServer()).put(`/api/v1/collaborator/pop/execucoes/${execution.body.id}/concluir`).set('Authorization', `Bearer ${collaboratorToken}`).expect(200).expect(({ body }) => expect(body.status).toBe('CONCLUIDO'));
    await request(app.getHttpServer()).get('/api/v1/admin/pop/execucoes').set('Authorization', `Bearer ${adminToken}`).expect(200).expect(({ body }) => expect(body.some((row: { id: number }) => row.id === execution.body.id)).toBe(true));
  });

  it('publishes an ordered recurring list only to assigned collaborators and restores it intact', async () => {
    const first = await request(app.getHttpServer()).post('/api/v1/admin/pop/templates').set('Authorization', `Bearer ${adminToken}`).send({ nome: 'Tarefa A', tipo: 'ABERTURA', passos: [] }).expect(201);
    const second = await request(app.getHttpServer()).post('/api/v1/admin/pop/templates').set('Authorization', `Bearer ${adminToken}`).send({ nome: 'Tarefa B', tipo: 'LIMPEZA', passos: [] }).expect(201);
    const list = await request(app.getHttpServer()).post('/api/v1/admin/pop/listas').set('Authorization', `Bearer ${adminToken}`).send({ nome: 'Abertura diária', recorrencia: 'DIARIA', templateIds: [second.body.id, first.body.id], colaboradorIds: [collaboratorId] }).expect(201);
    expect(list.body.tarefas.map((task: { templateId: number }) => task.templateId)).toEqual([second.body.id, first.body.id]);
    await request(app.getHttpServer()).get('/api/v1/collaborator/pop/listas').set('Authorization', `Bearer ${collaboratorToken}`).expect(200).expect(({ body }) => expect(body.map((row: { id: number }) => row.id)).toContain(list.body.id));
    await request(app.getHttpServer()).get('/api/v1/collaborator/pop/listas').set('Authorization', `Bearer ${collaborator2Token}`).expect(200).expect(({ body }) => expect(body.map((row: { id: number }) => row.id)).not.toContain(list.body.id));
    await request(app.getHttpServer()).get(`/api/v1/admin/pop/listas/${list.body.id}`).set('Authorization', `Bearer ${otherAdminToken}`).expect(404);
    await request(app.getHttpServer()).delete(`/api/v1/admin/pop/listas/${list.body.id}`).set('Authorization', `Bearer ${adminToken}`).expect(200);
    await request(app.getHttpServer()).get('/api/v1/collaborator/pop/listas').set('Authorization', `Bearer ${collaboratorToken}`).expect(200).expect(({ body }) => expect(body.map((row: { id: number }) => row.id)).not.toContain(list.body.id));
    await request(app.getHttpServer()).get('/api/v1/admin/pop/listas/excluidas').set('Authorization', `Bearer ${adminToken}`).expect(200).expect(({ body }) => expect(body.map((row: { id: number }) => row.id)).toContain(list.body.id));
    await request(app.getHttpServer()).post(`/api/v1/admin/pop/listas/${list.body.id}/restore`).set('Authorization', `Bearer ${adminToken}`).expect(200);
    const restored = await request(app.getHttpServer()).get(`/api/v1/admin/pop/listas/${list.body.id}`).set('Authorization', `Bearer ${adminToken}`).expect(200);
    expect(restored.body.tarefas.map((task: { templateId: number }) => task.templateId)).toEqual([second.body.id, first.body.id]);
  });

  it('edits category, reorders and atomically retries collaborator assignment', async () => {
    const categoria = await request(app.getHttpServer()).post('/api/v1/admin/pop/categorias').set('Authorization', `Bearer ${adminToken}`).send({ nome: 'Higiene' }).expect(201);
    const a = await request(app.getHttpServer()).post('/api/v1/admin/pop/templates').set('Authorization', `Bearer ${adminToken}`).send({ nome: 'Reord A', tipo: 'LIMPEZA', passos: [] }).expect(201);
    const b = await request(app.getHttpServer()).post('/api/v1/admin/pop/templates').set('Authorization', `Bearer ${adminToken}`).send({ nome: 'Reord B', tipo: 'LIMPEZA', passos: [] }).expect(201);
    const list = await request(app.getHttpServer()).post('/api/v1/admin/pop/listas').set('Authorization', `Bearer ${adminToken}`).send({ nome: 'Editar POP', templateIds: [a.body.id, b.body.id] }).expect(201);
    await request(app.getHttpServer()).put(`/api/v1/admin/pop/listas/${list.body.id}`).set('Authorization', `Bearer ${adminToken}`).send({ descricao: 'editada', categoriaId: categoria.body.id, publico: true }).expect(200);
    const reordered = await request(app.getHttpServer()).put(`/api/v1/admin/pop/listas/${list.body.id}/reordenar`).set('Authorization', `Bearer ${adminToken}`).send({ templateIds: [b.body.id, a.body.id] }).expect(200);
    expect(reordered.body.tarefas.map((t: { templateId: number }) => t.templateId)).toEqual([b.body.id, a.body.id]);
    await Promise.all([1, 2].map(() => request(app.getHttpServer()).post(`/api/v1/admin/pop/listas/${list.body.id}/colaboradores`).set('Authorization', `Bearer ${adminToken}`).send({ usuarioId: collaboratorId }).expect(201)));
    const assigned = await request(app.getHttpServer()).get(`/api/v1/admin/pop/listas/${list.body.id}`).set('Authorization', `Bearer ${adminToken}`).expect(200);
    expect(assigned.body.colaboradores.filter((c: { usuarioId: number }) => c.usuarioId === collaboratorId)).toHaveLength(1);
    await request(app.getHttpServer()).delete(`/api/v1/admin/pop/listas/${list.body.id}/colaboradores/${collaboratorId}`).set('Authorization', `Bearer ${adminToken}`).expect(200);
    await request(app.getHttpServer()).get(`/api/v1/collaborator/pop/listas/${list.body.id}`).set('Authorization', `Bearer ${collaborator2Token}`).expect(200);
  });
});
