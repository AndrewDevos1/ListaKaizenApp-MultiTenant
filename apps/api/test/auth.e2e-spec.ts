import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { PrismaClient, UserRole } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import * as request from 'supertest';
import { AppModule } from '../src/app.module';
import { createSchemaName, prepareIsolatedDatabase, truncateAllTables } from './helpers/e2e-db';

jest.setTimeout(120000);

describe('Auth and password reset (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaClient;
  const schema = process.env.E2E_DB_SCHEMA || createSchemaName('e2e_auth');
  const senha = 'SenhaInicial#84';
  let restauranteA: number;
  let restauranteB: number;
  let adminAToken: string;
  let superAdminToken: string;
  let alvoA: { id: number; email: string; username: string };
  let alvoB: { id: number };

  const login = (email: string, password = senha) => request(app.getHttpServer())
    .post('/api/v1/auth/login').send({ email, senha: password });

  beforeAll(async () => {
    if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL não configurada para testes E2E');
    prepareIsolatedDatabase(process.env.DATABASE_URL, schema);
    prisma = new PrismaClient();
    await prisma.$connect();
    await truncateAllTables(prisma);
    const moduleFixture: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    app.setGlobalPrefix('api');
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    await app.listen(0, '127.0.0.1');

    const [a, b] = await Promise.all([
      prisma.restaurante.create({ data: { nome: 'Tenant A', moduloFuncionarios: true } }),
      prisma.restaurante.create({ data: { nome: 'Tenant B', moduloFuncionarios: true } }),
    ]);
    restauranteA = a.id;
    restauranteB = b.id;
    const hash = await bcrypt.hash(senha, 10);
    const users = await prisma.$transaction([
      prisma.usuario.create({ data: { nome: 'Admin A', email: 'admin.a@e2e.local', senha: hash, role: UserRole.ADMIN, aprovado: true, ativo: true, restauranteId: a.id } }),
      prisma.usuario.create({ data: { nome: 'Super', email: 'super@e2e.local', senha: hash, role: UserRole.SUPER_ADMIN, aprovado: true, ativo: true } }),
      prisma.usuario.create({ data: { nome: 'Alvo A', email: 'alvo.a@e2e.local', username: 'alvo_a', senha: hash, aprovado: true, ativo: true, restauranteId: a.id } }),
      prisma.usuario.create({ data: { nome: 'Alvo B', email: 'alvo.b@e2e.local', username: 'alvo_b', senha: hash, aprovado: true, ativo: true, restauranteId: b.id } }),
      prisma.usuario.create({ data: { nome: 'Inativo', email: 'inativo@e2e.local', username: 'inativo', senha: hash, aprovado: true, ativo: false, restauranteId: a.id } }),
      prisma.usuario.create({ data: { nome: 'Pendente', email: 'pendente@e2e.local', username: 'pendente', senha: hash, aprovado: false, ativo: true, restauranteId: a.id } }),
      prisma.usuario.create({ data: { nome: 'Colisão email', email: 'colisao', senha: hash, aprovado: true, ativo: true, restauranteId: a.id } }),
      prisma.usuario.create({ data: { nome: 'Colisão username', email: 'outra@e2e.local', username: 'colisao', senha: hash, aprovado: true, ativo: true, restauranteId: a.id } }),
    ]);
    alvoA = { id: users[2].id, email: users[2].email, username: users[2].username! };
    alvoB = { id: users[3].id };
    adminAToken = (await login('admin.a@e2e.local')).body.accessToken;
    superAdminToken = (await login('super@e2e.local')).body.accessToken;
  });

  afterAll(async () => {
    if (app) await app.close();
    if (prisma) { await truncateAllTables(prisma); await prisma.$disconnect(); }
  });

  it('authenticates exact persisted email and case-sensitive username identifiers', async () => {
    await login(alvoA.email).expect(201);
    await login(alvoA.username).expect(201);
    await login(alvoA.email.toUpperCase()).expect(401);
    await login(` ${alvoA.username} `).expect(401);
    await login(alvoA.username.toUpperCase()).expect(401);
  });

  it.each(['inativo', 'pendente', 'colisao'])('rejects invalid identifier state: %s', async (email) => {
    await login(email).expect(401);
  });

  it('resets only an ADMIN target in its selected tenant and temporary password authenticates', async () => {
    const response = await request(app.getHttpServer())
      .post(`/api/v1/admin/usuarios/${alvoA.id}/resetar-senha`)
      .set('Authorization', `Bearer ${adminAToken}`).expect(201);
    expect(response.body.novaSenha).toMatch(/^[A-Za-z0-9_-]{32}$/);
    expect(response.text).toBe(JSON.stringify({ novaSenha: response.body.novaSenha }));
    await login(alvoA.username, response.body.novaSenha).expect(201);
    await expect(prisma.usuario.findUnique({ where: { id: alvoA.id } })).resolves.toMatchObject({
      ativo: true,
      aprovado: true,
    });
  });

  it('denies ADMIN reset across tenants', async () => {
    await request(app.getHttpServer())
      .post(`/api/v1/admin/usuarios/${alvoB.id}/resetar-senha`)
      .set('Authorization', `Bearer ${adminAToken}`).expect(404);
  });

  it('requires explicit tenant selection for SUPER_ADMIN reset', async () => {
    const alvoAntes = await prisma.usuario.findUniqueOrThrow({ where: { id: alvoB.id } });
    await request(app.getHttpServer())
      .post(`/api/v1/admin/usuarios/${alvoB.id}/resetar-senha`)
      .set('Authorization', `Bearer ${superAdminToken}`).expect(400);
    await expect(prisma.usuario.findUnique({ where: { id: alvoB.id } })).resolves.toEqual(alvoAntes);
    const response = await request(app.getHttpServer())
      .post(`/api/v1/admin/usuarios/${alvoB.id}/resetar-senha?restauranteId=${restauranteB}`)
      .set('Authorization', `Bearer ${superAdminToken}`).expect(201);
    await login('alvo_b', response.body.novaSenha).expect(201);
    await expect(prisma.usuario.findUnique({ where: { id: alvoB.id } })).resolves.toMatchObject({
      ativo: true,
      aprovado: true,
    });
  });
});
