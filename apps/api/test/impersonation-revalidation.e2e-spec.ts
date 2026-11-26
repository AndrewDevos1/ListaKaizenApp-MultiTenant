import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaClient, UserRole } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import * as request from 'supertest';
import { AppModule } from '../src/app.module';
import { createSchemaName, prepareIsolatedDatabase, truncateAllTables } from './helpers/e2e-db';

jest.setTimeout(120000);
describe('impersonation live authorization', () => {
  let app: INestApplication;
  let prisma: PrismaClient;
  let operatorId: number;
  let targetId: number;
  let tenant: number;
  let token: string;
  beforeAll(async () => {
    const url = process.env.TEST_DATABASE_URL;
    if (!url || !new URL(url).pathname.endsWith('_test')) throw new Error('Disposable *_test DB required');
    prepareIsolatedDatabase(url, createSchemaName('impersonation_revalidation'));
    prisma = new PrismaClient();
    await prisma.$connect();
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestApplication();
    app.setGlobalPrefix('api');
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    await app.listen(0, '127.0.0.1');
    tenant = (await prisma.restaurante.create({ data: { nome: 'Synthetic tenant' } })).id;
    const senha = await bcrypt.hash('Synthetic-test-only#87', 10);
    operatorId = (await prisma.usuario.create({ data: { nome: 'Operator', email: 'operator@synthetic.local', senha, role: 'SUPER_ADMIN', ativo: true, aprovado: true } })).id;
    targetId = (await prisma.usuario.create({ data: { nome: 'Target', email: 'target@synthetic.local', senha, role: 'ADMIN', restauranteId: tenant, ativo: true, aprovado: true } })).id;
    token = (await request(app.getHttpServer()).post('/api/v1/auth/login').send({ email: 'operator@synthetic.local', senha: 'Synthetic-test-only#87' }).expect(201)).body.accessToken;
  });
  it.each([UserRole.SUPPLIER, UserRole.CONTADOR, UserRole.SUPER_ADMIN])('rejects out-of-scope target role %s', async role => {
    await prisma.usuario.update({ where: { id: targetId }, data: { role } });
    try {
      await request(app.getHttpServer()).post('/api/v1/auth/impersonation/start').set('Authorization', `Bearer ${token}`).send({ targetUserId: targetId, restauranteId: tenant }).expect(404);
    } finally {
      await prisma.usuario.update({ where: { id: targetId }, data: { role: 'ADMIN' } });
    }
  });
  it.each([
    { role: UserRole.SUPER_ADMIN }, { role: UserRole.SUPPLIER }, { role: UserRole.CONTADOR },
    { restauranteId: null }, { restauranteId: -1 },
  ])('rejects an issued session after target change %j', async change => {
    const otherTenant = await prisma.restaurante.create({ data: { nome: 'Other synthetic tenant' } });
    const started = await request(app.getHttpServer()).post('/api/v1/auth/impersonation/start').set('Authorization', `Bearer ${token}`).send({ targetUserId: targetId, restauranteId: tenant }).expect(201);
    const effective = started.body.accessToken;
    await request(app.getHttpServer()).get('/api/v1/auth/profile').set('Authorization', `Bearer ${effective}`).expect(200);
    try {
      await prisma.usuario.update({ where: { id: targetId }, data: change.restauranteId === -1 ? { restauranteId: otherTenant.id } : change });
      await request(app.getHttpServer()).get('/api/v1/auth/profile').set('Authorization', `Bearer ${effective}`).expect(401);
      await request(app.getHttpServer()).post('/api/v1/auth/impersonation/end').set('Authorization', `Bearer ${effective}`).expect(401);
    } finally {
      await prisma.usuario.update({ where: { id: targetId }, data: { role: 'ADMIN', restauranteId: tenant } });
    }
  });
  it.each([UserRole.ADMIN, UserRole.COLLABORATOR])('ends eligible %s session safely', async role => {
    await prisma.usuario.update({ where: { id: targetId }, data: { role } });
    try {
      const started = await request(app.getHttpServer()).post('/api/v1/auth/impersonation/start').set('Authorization', `Bearer ${token}`).send({ targetUserId: targetId, restauranteId: tenant }).expect(201);
      const effective = started.body.accessToken;
      await request(app.getHttpServer()).get('/api/v1/auth/profile').set('Authorization', `Bearer ${effective}`).expect(200);
      const ended = await request(app.getHttpServer()).post('/api/v1/auth/impersonation/end').set('Authorization', `Bearer ${effective}`).expect(201);
      expect(ended.body.user.role).toBe('SUPER_ADMIN');
      await request(app.getHttpServer()).get('/api/v1/auth/profile').set('Authorization', `Bearer ${effective}`).expect(401);
    } finally {
      await prisma.usuario.update({ where: { id: targetId }, data: { role: 'ADMIN' } });
    }
  });
  afterAll(async () => {
    if (app) await app.close();
    if (prisma) { await truncateAllTables(prisma); await prisma.$disconnect(); }
  });
  it.each([{ ativo: false }, { aprovado: false }, { role: UserRole.ADMIN }])('rejects active session after operator change %j', async change => {
    await prisma.usuario.update({ where: { id: operatorId }, data: { ativo: true, aprovado: true, role: 'SUPER_ADMIN' } });
    const started = await request(app.getHttpServer()).post('/api/v1/auth/impersonation/start').set('Authorization', `Bearer ${token}`).send({ targetUserId: targetId, restauranteId: tenant }).expect(201);
    const effective = started.body.accessToken;
    await request(app.getHttpServer()).get('/api/v1/auth/profile').set('Authorization', `Bearer ${effective}`).expect(200);
    await prisma.usuario.update({ where: { id: operatorId }, data: change });
    await request(app.getHttpServer()).get('/api/v1/auth/profile').set('Authorization', `Bearer ${effective}`).expect(401);
    await request(app.getHttpServer()).post('/api/v1/auth/impersonation/end').set('Authorization', `Bearer ${effective}`).expect(401);
  });
});
