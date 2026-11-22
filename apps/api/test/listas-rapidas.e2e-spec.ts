import { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';
import { isDisposableTestDatabaseUrl } from './disposable-test-db';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';

const url = process.env.TEST_DATABASE_URL;
const d = isDisposableTestDatabaseUrl(url) ? describe : describe.skip;

jest.setTimeout(120000);

d('listas rápidas #90 (HTTP + PostgreSQL real)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  let restauranteId: number;
  let ownerId: number;
  let otherId: number;
  let ownerDraftId: number;
  let otherDraftId: number;
  let pendingId: number;
  let token: string;

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    process.env.JWT_SECRET = 'int-test-secret';
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestApplication();
    app.setGlobalPrefix('api');
    await app.init();
    await app.listen(0, '127.0.0.1');
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);

    const suffix = Date.now();
    restauranteId = (await prisma.restaurante.create({ data: { nome: `LR${suffix}` } })).id;
    ownerId = (await prisma.usuario.create({ data: { nome: 'Owner', email: `owner-${suffix}@test.local`, senha: 'x', role: 'COLLABORATOR', aprovado: true, restauranteId } })).id;
    otherId = (await prisma.usuario.create({ data: { nome: 'Other', email: `other-${suffix}@test.local`, senha: 'x', role: 'COLLABORATOR', aprovado: true, restauranteId } })).id;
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
});
