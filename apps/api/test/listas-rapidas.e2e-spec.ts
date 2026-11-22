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

d('listas rápidas #115 (HTTP + PostgreSQL real)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  let restauranteId: number;
  let ownerId: number;
  let otherId: number;
  let adminId: number;
  let ownerDraftId: number;
  let otherDraftId: number;
  let pendingId: number;
  let token: string;
  let adminToken: string;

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
    restauranteId = (await prisma.restaurante.create({ data: { nome: `LR${suffix}` } })).id;
    ownerId = (await prisma.usuario.create({ data: { nome: 'Owner', email: `owner-${suffix}@test.local`, senha: 'x', role: 'COLLABORATOR', aprovado: true, restauranteId } })).id;
    otherId = (await prisma.usuario.create({ data: { nome: 'Other', email: `other-${suffix}@test.local`, senha: 'x', role: 'COLLABORATOR', aprovado: true, restauranteId } })).id;
    adminId = (await prisma.usuario.create({ data: { nome: 'Admin', email: `admin-${suffix}@test.local`, senha: 'x', role: 'ADMIN', aprovado: true, restauranteId } })).id;
    adminToken = jwt.sign({ sub: adminId, email: `admin-${suffix}@test.local`, role: 'ADMIN', restauranteId });
    ownerDraftId = (await prisma.listaRapida.create({ data: { restauranteId, usuarioId: ownerId, nome: 'Excluir', itens: { create: [{ nome: 'Tomate' }, { nome: 'Cebola' }] } } })).id;
    otherDraftId = (await prisma.listaRapida.create({ data: { restauranteId, usuarioId: otherId, nome: 'Outro', itens: { create: [{ nome: 'Preservar' }] } } })).id;
    pendingId = (await prisma.listaRapida.create({ data: { restauranteId, usuarioId: ownerId, nome: 'Pendente', status: 'PENDENTE', itens: { create: [{ nome: 'Preservar' }] } } })).id;
    token = jwt.sign({ sub: ownerId, email: `owner-${suffix}@test.local`, role: 'COLLABORATOR', restauranteId });
  });

  afterAll(async () => { await app?.close(); });

  it('exclui rascunho próprio com itens sem afetar outro colaborador ou lista pendente', async () => {
    await request(app.getHttpServer())
      .delete(`/api/v1/collaborator/listas-rapidas/${ownerDraftId}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    await expect(prisma.listaRapida.findUnique({ where: { id: ownerDraftId } })).resolves.toBeNull();
    expect(await prisma.listaRapidaItem.count({ where: { listaRapidaId: ownerDraftId } })).toBe(0);
    expect(await prisma.listaRapida.findUnique({ where: { id: otherDraftId } })).toMatchObject({ usuarioId: otherId });
    expect(await prisma.listaRapidaItem.count({ where: { listaRapidaId: otherDraftId } })).toBe(1);
    expect(await prisma.listaRapida.findUnique({ where: { id: pendingId } })).toMatchObject({ status: 'PENDENTE' });
    expect(await prisma.listaRapidaItem.count({ where: { listaRapidaId: pendingId } })).toBe(1);
  });

  it('rejeita prioridade inválida ao criar e adicionar item', async () => {
    const create = await request(app.getHttpServer())
      .post('/api/v1/collaborator/listas-rapidas')
      .set('Authorization', `Bearer ${token}`)
      .send({ nome: 'Prioridade inválida', itens: [{ nome: 'X', prioridade: 'livre' }] });
    expect(create.status).toBe(400);

    const add = await request(app.getHttpServer())
      .post(`/api/v1/collaborator/listas-rapidas/${otherDraftId}/itens`)
      .set('Authorization', `Bearer ${jwt.sign({ sub: otherId, role: 'COLLABORATOR', restauranteId })}`)
      .send({ nome: 'X', prioridade: 'livre' });
    expect(add.status).toBe(400);
  });


  it('serializa decisão administrativa com edição ou descarte sem alteração após aprovação', async () => {
    for (const operation of ['editar', 'descartar'] as const) {
      for (let attempt = 0; attempt < 5; attempt += 1) {
        const lista = await prisma.listaRapida.create({ data: { restauranteId, usuarioId: ownerId, nome: `Corrida ${operation} ${attempt} ${Date.now()}`, status: 'PENDENTE', itens: { create: [{ nome: 'Original' }] } }, include: { itens: true } });
        const itemId = lista.itens[0].id;
        const mutate = operation === 'editar'
          ? request(app.getHttpServer()).put(`/api/v1/admin/listas-rapidas/itens/${itemId}`).set('Authorization', `Bearer ${adminToken}`).send({ nome: 'Alterado' })
          : request(app.getHttpServer()).put(`/api/v1/admin/listas-rapidas/itens/${itemId}/descartar`).set('Authorization', `Bearer ${adminToken}`);
        const [decide, changed] = await Promise.all([
          request(app.getHttpServer()).put(`/api/v1/admin/listas-rapidas/${lista.id}/aprovar`).set('Authorization', `Bearer ${adminToken}`).send({ mensagemAdmin: 'Aprovada' }),
          mutate,
        ]);
        expect([[200, 409], [409, 200]]).toContainEqual([decide.status, changed.status]);

        const persisted = await prisma.listaRapida.findUniqueOrThrow({ where: { id: lista.id }, include: { itens: true } });
        if (decide.status === 200) {
          expect(persisted.status).toBe('APROVADO');
          if (operation === 'editar') expect(persisted.itens[0].nome).toBe('Original');
          else expect(persisted.itens[0].descartado).toBe(false);
          const notificacoes = await request(app.getHttpServer()).get('/api/v1/notificacoes').set('Authorization', `Bearer ${token}`).expect(200);
          expect(notificacoes.body).toEqual(expect.arrayContaining([
            expect.objectContaining({ referenciaId: lista.id, tipo: 'LISTA_RAPIDA_APROVADA', deepLink: `/collaborator/listas-rapidas/${lista.id}` }),
          ]));
        } else {
          expect(persisted.status).toBe('PENDENTE');
          if (operation === 'editar') expect(persisted.itens[0].nome).toBe('Alterado');
          else expect(persisted.itens[0].descartado).toBe(true);
          const notificacoes = await request(app.getHttpServer()).get('/api/v1/notificacoes').set('Authorization', `Bearer ${token}`).expect(200);
          expect(notificacoes.body).not.toEqual(expect.arrayContaining([
            expect.objectContaining({ referenciaId: lista.id, tipo: 'LISTA_RAPIDA_APROVADA' }),
          ]));
        }
      }
    }
  });

  it('preserva decisão ao arquivar, desarquiva, restaura descarte e só exclui arquivada', async () => {
    const lista = await prisma.listaRapida.create({ data: { restauranteId, usuarioId: ownerId, nome: 'Ciclo admin', status: 'PENDENTE', itens: { create: [{ nome: 'Item' }] } }, include: { itens: true } });
    const itemId = lista.itens[0].id;
    await request(app.getHttpServer()).put(`/api/v1/admin/listas-rapidas/itens/${itemId}/descartar`).set('Authorization', `Bearer ${adminToken}`).expect(200);
    await request(app.getHttpServer()).put(`/api/v1/admin/listas-rapidas/itens/${itemId}/restaurar`).set('Authorization', `Bearer ${adminToken}`).expect(200);
    await request(app.getHttpServer()).put(`/api/v1/admin/listas-rapidas/${lista.id}/rejeitar`).set('Authorization', `Bearer ${adminToken}`).send({ mensagemAdmin: 'Ajuste' }).expect(200);
    await request(app.getHttpServer()).delete(`/api/v1/admin/listas-rapidas/${lista.id}`).set('Authorization', `Bearer ${adminToken}`).expect(409);
    await request(app.getHttpServer()).put(`/api/v1/admin/listas-rapidas/${lista.id}/arquivar`).set('Authorization', `Bearer ${adminToken}`).expect(200);
    expect(await prisma.listaRapida.findUniqueOrThrow({ where: { id: lista.id } })).toMatchObject({ status: 'ARQUIVADO', statusAnteriorArquivamento: 'REJEITADO', mensagemAdmin: 'Ajuste' });
    await request(app.getHttpServer()).put(`/api/v1/admin/listas-rapidas/${lista.id}/desarquivar`).set('Authorization', `Bearer ${adminToken}`).expect(200);
    expect(await prisma.listaRapida.findUniqueOrThrow({ where: { id: lista.id } })).toMatchObject({ status: 'REJEITADO', mensagemAdmin: 'Ajuste' });
    await request(app.getHttpServer()).put(`/api/v1/admin/listas-rapidas/${lista.id}/arquivar`).set('Authorization', `Bearer ${adminToken}`).expect(200);
    await request(app.getHttpServer()).delete(`/api/v1/admin/listas-rapidas/${lista.id}`).set('Authorization', `Bearer ${adminToken}`).expect(200);
    await expect(prisma.listaRapida.findUnique({ where: { id: lista.id } })).resolves.toBeNull();
  });

  it('nega admin de outro restaurante', async () => {
    const restauranteB = await prisma.restaurante.create({ data: { nome: `B${Date.now()}` } });
    const adminB = await prisma.usuario.create({ data: { nome: 'Admin B', email: `admin-b-${Date.now()}@test.local`, senha: 'x', role: 'ADMIN', aprovado: true, restauranteId: restauranteB.id } });
    const tokenB = jwt.sign({ sub: adminB.id, role: 'ADMIN', restauranteId: restauranteB.id });
    const lista = await prisma.listaRapida.create({ data: { restauranteId, usuarioId: ownerId, nome: 'Isolada', status: 'PENDENTE' } });
    await request(app.getHttpServer()).put(`/api/v1/admin/listas-rapidas/${lista.id}/aprovar`).set('Authorization', `Bearer ${tokenB}`).send({}).expect(404);
  });

  it('serializa submeter e remover: submissão vencedora nunca fica sem item', async () => {
    const listaId = (await prisma.listaRapida.create({
      data: { restauranteId, usuarioId: ownerId, nome: `Corrida ${Date.now()}`, itens: { create: [{ nome: 'Único' }] } },
      include: { itens: true },
    })).id;
    const itemId = (await prisma.listaRapidaItem.findFirstOrThrow({ where: { listaRapidaId: listaId } })).id;

    const [submit, remove] = await Promise.all([
      request(app.getHttpServer()).post(`/api/v1/collaborator/listas-rapidas/${listaId}/submeter`).set('Authorization', `Bearer ${token}`),
      request(app.getHttpServer()).delete(`/api/v1/collaborator/listas-rapidas/itens/${itemId}`).set('Authorization', `Bearer ${token}`),
    ]);

    expect([200, 201, 400, 404, 409]).toContain(submit.status);
    expect([200, 201, 400, 404, 409]).toContain(remove.status);
    const lista = await prisma.listaRapida.findUniqueOrThrow({ where: { id: listaId } });
    if (lista.status === 'PENDENTE') {
      expect(await prisma.listaRapidaItem.count({ where: { listaRapidaId: listaId } })).toBeGreaterThan(0);
    }
  });
});
