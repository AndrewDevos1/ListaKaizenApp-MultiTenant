import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaClient } from '@prisma/client';
import * as request from 'supertest';
import { AppModule } from '../src/app.module';
import { EmailService } from '../src/modules/email/email.service';

jest.setTimeout(180000);

describe('registration atomicity (isolated PostgreSQL)', () => {
  let app: INestApplication;
  let db: PrismaClient;
  let rawUrl: string;
  const schema = `auth_register_${randomUUID().replace(/-/g, '')}`;
  const original = { url: process.env.DATABASE_URL, origin: process.env.AUTH_PUBLIC_ORIGIN, key: process.env.AUTH_EMAIL_ENCRYPTION_KEY };
  const send = jest.fn(async () => {});
  const register = (email: string, conviteToken: string) => request(app.getHttpServer()).post('/api/v1/auth/register')
    .send({ nome: 'Synthetic registrant', email, senha: 'SyntheticPassword#91', conviteToken });
  const invite = async (email: string) => db.conviteToken.create({ data: { token: randomUUID(), email, expiresAt: new Date(Date.now() + 3600000) } });

  beforeAll(async () => {
    const url = new URL(process.env.DATABASE_URL || 'postgresql://invalid/');
    if (url.hostname !== '127.0.0.1' || url.port !== '55489' || url.pathname !== '/kaizen_auth_v2_test' || url.username !== 'postgres') {
      throw new Error('Registration integration requires isolated kaizen_auth_v2_test on 127.0.0.1:55489');
    }
    rawUrl = url.toString();
    url.searchParams.set('schema', schema);
    process.env.DATABASE_URL = url.toString();
    process.env.AUTH_PUBLIC_ORIGIN = 'https://synthetic.example.invalid';
    process.env.AUTH_EMAIL_ENCRYPTION_KEY = '22'.repeat(32);
    execFileSync(process.execPath, [require.resolve('prisma/build/index.js'), 'migrate', 'deploy'], { cwd: process.cwd(), env: process.env, stdio: 'pipe', timeout: 120000 });
    db = new PrismaClient();
    await db.$connect();
    const fixture = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(EmailService).useValue({ send }).compile();
    app = fixture.createNestApplication();
    app.setGlobalPrefix('api');
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
  });

  afterAll(async () => {
    try {
      if (app) await app.close();
      if (db) {
        await db.$disconnect();
        const admin = new PrismaClient({ datasources: { db: { url: rawUrl } } });
        try { await admin.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`); }
        finally { await admin.$disconnect(); }
      }
    } finally {
      if (original.url === undefined) delete process.env.DATABASE_URL; else process.env.DATABASE_URL = original.url;
      if (original.origin === undefined) delete process.env.AUTH_PUBLIC_ORIGIN; else process.env.AUTH_PUBLIC_ORIGIN = original.origin;
      if (original.key === undefined) delete process.env.AUTH_EMAIL_ENCRYPTION_KEY; else process.env.AUTH_EMAIL_ENCRYPTION_KEY = original.key;
    }
  });

  it('rolls back account and invite when encrypted verification enqueue fails', async () => {
    const email = `atomic-fail-${randomUUID()}@example.invalid`;
    const token = await invite(email);
    await db.$executeRawUnsafe(`CREATE FUNCTION "${schema}".reject_registration_outbox() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'synthetic outbox insert failure'; END $$`);
    await db.$executeRawUnsafe(`CREATE TRIGGER reject_registration_outbox BEFORE INSERT ON "${schema}"."auth_email_outbox" FOR EACH ROW EXECUTE FUNCTION "${schema}".reject_registration_outbox()`);
    try {
      await register(email, token.token).expect(500);
      expect(await db.usuario.findUnique({ where: { email } })).toBeNull();
      expect((await db.conviteToken.findUniqueOrThrow({ where: { id: token.id } })).usado).toBe(false);
      expect(await db.credentialToken.count({ where: { email } })).toBe(0);
      expect(send).not.toHaveBeenCalled();
    } finally {
      await db.$executeRawUnsafe(`DROP TRIGGER reject_registration_outbox ON "${schema}"."auth_email_outbox"`);
      await db.$executeRawUnsafe(`DROP FUNCTION "${schema}".reject_registration_outbox()`);
    }
  });

  it('commits verification token and encrypted outbox with account; never returns token', async () => {
    const email = `atomic-ok-${randomUUID()}@example.invalid`;
    const token = await invite(email);
    send.mockRejectedValueOnce(new Error('synthetic delivery failure'));
    const response = await register(email, token.token).expect(201);
    const user = await db.usuario.findUniqueOrThrow({ where: { email } });
    const record = await db.credentialToken.findFirstOrThrow({ where: { userId: user.id, purpose: 'EMAIL_VERIFY' }, include: { outbox: true } });
    expect((await db.conviteToken.findUniqueOrThrow({ where: { id: token.id } })).usado).toBe(true);
    expect(record.outbox).toMatchObject({ address: email, path: '/verify-email' });
    expect(record.outbox!.ciphertext).not.toMatch(/^[a-f0-9]{64}$/);
    expect(JSON.stringify(response.body)).not.toContain(record.digest);
    expect(response.body).not.toHaveProperty('token');
  });
});
