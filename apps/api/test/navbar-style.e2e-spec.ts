import { execFileSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaClient } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import * as request from 'supertest';
import { AppModule } from '../src/app.module';

jest.setTimeout(180000);

describe('navbar style persistence (disposable PostgreSQL)', () => {
  const schema = `navbar_style_${randomUUID().replace(/-/g, '')}`;
  const originalUrl = process.env.DATABASE_URL;
  const originalJwtSecret = process.env.JWT_SECRET;
  const password = 'Synthetic-test-only#87';
  let app: INestApplication;
  let db: PrismaClient;
  let admin: PrismaClient;
  let tenantId: number;
  let otherTenantId: number;
  let operatorId: number;
  let targetId: number;
  let otherUserId: number;
  let operatorToken: string;
  let targetToken: string;
  let otherToken: string;
  let schemaCreated = false;

  const get = (token: string) => request(app.getHttpServer()).get('/api/v1/auth/navbar-style').set('Authorization', `Bearer ${token}`);
  const put = (token: string, style: string) => request(app.getHttpServer()).put('/api/v1/auth/navbar-style').set('Authorization', `Bearer ${token}`).send({ style });
  const logs = (userId: number) => db.appLog.count({ where: { acao: 'NAVBAR_STYLE_UPDATED', usuarioId: userId } });

  beforeAll(async () => {
    const raw = process.env.TEST_DATABASE_URL;
    const url = new URL(raw || 'postgresql://invalid/');
    if (url.protocol !== 'postgresql:' || url.hostname !== '127.0.0.1' || url.port !== '55491' ||
      url.pathname !== '/kaizen_cfg208_test' || !url.username || !url.password || url.searchParams.has('schema')) {
      throw new Error('Navbar integration requires task-owned 127.0.0.1:55491/kaizen_cfg208_test without a preset schema');
    }
    admin = new PrismaClient({ datasources: { db: { url: raw } } });
    await admin.$connect();
    const [identity] = await admin.$queryRaw<{ db: string; host: string; port: number }[]>`
      SELECT current_database() AS db, host(inet_server_addr()) AS host, inet_server_port() AS port`;
    if (identity?.db !== 'kaizen_cfg208_test' || identity.host !== '127.0.0.1' || identity.port !== 55491) {
      throw new Error(`PostgreSQL connection identity mismatch: db=${identity?.db}, host=${identity?.host}, port=${identity?.port}`);
    }
    url.searchParams.set('schema', schema);
    process.env.DATABASE_URL = url.toString();
    process.env.JWT_SECRET = randomBytes(48).toString('hex');
    schemaCreated = true;
    execFileSync(process.execPath, [require.resolve('prisma/build/index.js'), 'migrate', 'deploy'], {
      cwd: process.cwd(), env: process.env, stdio: 'pipe', timeout: 120000,
    });
    db = new PrismaClient();
    await db.$connect();
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestApplication();
    app.setGlobalPrefix('api');
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();

    tenantId = (await db.restaurante.create({ data: { nome: 'Synthetic navbar tenant' } })).id;
    otherTenantId = (await db.restaurante.create({ data: { nome: 'Other synthetic navbar tenant' } })).id;
    const senha = await bcrypt.hash(password, 10);
    const createUser = (name: string, role: 'SUPER_ADMIN' | 'ADMIN', restauranteId?: number) => db.usuario.create({ data: {
      nome: name, email: `${name}-${randomUUID()}@example.invalid`, senha, role, restauranteId,
      ativo: true, aprovado: true,
    } });
    const operator = await createUser('Operator', 'SUPER_ADMIN');
    const target = await createUser('Target', 'ADMIN', tenantId);
    const other = await createUser('Other', 'ADMIN', otherTenantId);
    operatorId = operator.id;
    targetId = target.id;
    otherUserId = other.id;
    const login = async (email: string) => (await request(app.getHttpServer()).post('/api/v1/auth/login')
      .send({ email, senha: password }).expect(201)).body.accessToken as string;
    operatorToken = await login(operator.email);
    targetToken = await login(target.email);
    otherToken = await login(other.email);
  });

  afterAll(async () => {
    try {
      try { if (app) await app.close(); }
      finally {
        try { if (db) await db.$disconnect(); }
        finally {
          if (admin) {
            try {
              if (schemaCreated) await admin.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
            } finally { await admin.$disconnect(); }
          }
        }
      }
    } finally {
      if (originalUrl === undefined) delete process.env.DATABASE_URL;
      else process.env.DATABASE_URL = originalUrl;
      if (originalJwtSecret === undefined) delete process.env.JWT_SECRET;
      else process.env.JWT_SECRET = originalJwtSecret;
    }
  });

  it('rolls back both preference insert and update when AppLog insert fails', async () => {
    const before = await logs(targetId);
    await db.$executeRawUnsafe(`CREATE FUNCTION "${schema}".reject_navbar_log() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'synthetic navbar log failure'; END $$`);
    await db.$executeRawUnsafe(`CREATE TRIGGER reject_navbar_log BEFORE INSERT ON "${schema}"."app_logs" FOR EACH ROW WHEN (NEW.acao = 'NAVBAR_STYLE_UPDATED') EXECUTE FUNCTION "${schema}".reject_navbar_log()`);
    try {
      await put(targetToken, 'next').expect(500);
      expect(await db.usuarioNavbarEstilo.findUnique({ where: { usuarioId: targetId } })).toBeNull();
      expect(await logs(targetId)).toBe(before);
      await db.usuarioNavbarEstilo.create({ data: { usuarioId: targetId, style: 'next' } });
      await put(targetToken, 'current').expect(500);
      expect((await db.usuarioNavbarEstilo.findUniqueOrThrow({ where: { usuarioId: targetId } })).style).toBe('next');
      expect(await logs(targetId)).toBe(before);
      expect((await get(targetToken).expect(200)).body).toEqual({ style: 'next' });
    } finally {
      await db.$executeRawUnsafe(`DROP TRIGGER reject_navbar_log ON "${schema}"."app_logs"`);
      await db.$executeRawUnsafe(`DROP FUNCTION "${schema}".reject_navbar_log()`);
    }
  });

  it('persists a successful preference and matching audit without crossing users or tenants', async () => {
    const before = await logs(targetId);
    await put(targetToken, 'current').expect(200);
    expect((await get(targetToken).expect(200)).body).toEqual({ style: 'current' });
    expect((await get(otherToken).expect(200)).body).toEqual({ style: 'current' });
    expect(await db.usuarioNavbarEstilo.findUnique({ where: { usuarioId: otherUserId } })).toBeNull();
    expect(await logs(targetId)).toBe(before + 1);
    expect(await db.appLog.findFirst({ where: { acao: 'NAVBAR_STYLE_UPDATED', usuarioId: targetId }, orderBy: { id: 'desc' } }))
      .toMatchObject({ entidadeId: targetId, restauranteId: tenantId, operatorId: null, impersonationSessionId: null });
  });

  it('scopes real impersonation to target preference and records operator/session audit', async () => {
    const started = await request(app.getHttpServer()).post('/api/v1/auth/impersonation/start')
      .set('Authorization', `Bearer ${operatorToken}`).send({ targetUserId: targetId, restauranteId: tenantId }).expect(201);
    const effective = started.body.accessToken as string;
    const session = await db.impersonationSession.findFirstOrThrow({ where: { operatorId, targetUserId: targetId, endedAt: null }, orderBy: { id: 'desc' } });
    const before = await logs(targetId);
    expect((await get(effective).expect(200)).body).toEqual({ style: 'current' });
    await put(effective, 'next').expect(200);
    expect((await get(targetToken).expect(200)).body).toEqual({ style: 'next' });
    expect((await get(otherToken).expect(200)).body).toEqual({ style: 'current' });
    expect((await get(operatorToken).expect(200)).body).toEqual({ style: 'current' });
    expect(await db.usuarioNavbarEstilo.findUnique({ where: { usuarioId: otherUserId } })).toBeNull();
    expect(await db.usuarioNavbarEstilo.findUnique({ where: { usuarioId: operatorId } })).toBeNull();
    expect(await logs(targetId)).toBe(before + 1);
    expect(await db.appLog.findFirst({ where: { acao: 'NAVBAR_STYLE_UPDATED', usuarioId: targetId }, orderBy: { id: 'desc' } }))
      .toMatchObject({ restauranteId: tenantId, entidadeId: targetId, operatorId, impersonationSessionId: session.id });
    await request(app.getHttpServer()).post('/api/v1/auth/impersonation/end')
      .set('Authorization', `Bearer ${effective}`).expect(201);
    await get(effective).expect(401);
    await put(effective, 'current').expect(401);
    expect((await db.usuarioNavbarEstilo.findUniqueOrThrow({ where: { usuarioId: targetId } })).style).toBe('next');
    expect(await logs(targetId)).toBe(before + 1);
  });
});
