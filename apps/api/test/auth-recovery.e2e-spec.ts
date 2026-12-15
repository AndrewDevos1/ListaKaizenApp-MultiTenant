import { execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaClient } from '@prisma/client';
import * as request from 'supertest';
import { AppModule } from '../src/app.module';
import { EmailDeliveryError, EmailService } from '../src/modules/email/email.service';
import { AuthEmailOutboxService } from '../src/modules/email/auth-email-outbox.service';

jest.setTimeout(180000);

describe('auth recovery against isolated migrated PostgreSQL (e2e)', () => {
  let app: INestApplication;
  let db: PrismaClient;
  const originalUrl = process.env.DATABASE_URL;
  const originalOrigin = process.env.AUTH_PUBLIC_ORIGIN;
  const originalKey = process.env.AUTH_EMAIL_ENCRYPTION_KEY;
  const schema = `auth_recovery_${randomUUID().replace(/-/g, '')}`;
  const inbox: { to: string; html: string }[] = [];
  const password = 'SyntheticStart#84';
  const nextPassword = 'SyntheticNext#85';
  const email = `recovery-${randomUUID()}@example.invalid`;
  let userId: number;
  let rawUrl: string;

  const api = () => request(app.getHttpServer());
  const login = (secret = password) => api().post('/api/v1/auth/login').send({ email, senha: secret });
  const profile = (token: string) => api().get('/api/v1/auth/profile').set('Authorization', `Bearer ${token}`);
  const latestToken = (recipient = email) => {
    const mail = [...inbox].reverse().find(item => item.to === recipient);
    expect(mail).toBeDefined();
    const match = mail!.html.match(/[?&]token=([a-f0-9]{64})/);
    expect(match).not.toBeNull();
    return match![1];
  };
  const record = (token: string) => db.credentialToken.findUniqueOrThrow({ where: { digest: createHash('sha256').update(token).digest('hex') } });

  beforeAll(async () => {
    // Never run this suite against an arbitrary database, including the older synthetic DB.
    const url = new URL(process.env.DATABASE_URL || 'postgresql://invalid/');
    if (url.hostname !== '127.0.0.1' || url.port !== '55489' || url.pathname !== '/kaizen_auth_v2_test' || url.username !== 'postgres') {
      throw new Error('Auth recovery E2E requires isolated kaizen_auth_v2_test on 127.0.0.1:55489');
    }
    rawUrl = url.toString();
    url.searchParams.set('schema', schema);
    process.env.DATABASE_URL = url.toString();
    process.env.AUTH_PUBLIC_ORIGIN = 'https://synthetic.example.invalid';
    process.env.AUTH_EMAIL_ENCRYPTION_KEY = '11'.repeat(32);
    execFileSync(process.execPath, [require.resolve('prisma/build/index.js'), 'migrate', 'deploy'], { cwd: process.cwd(), env: process.env, stdio: 'pipe', timeout: 120000 });
    db = new PrismaClient();
    await db.$connect();
    const fixture = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(EmailService)
      .useValue({ send: jest.fn(async (to: string, _subject: string, html: string) => { inbox.push({ to, html }); }) })
      .compile();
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
        // Schema identifier comes exclusively from randomUUID, never from user input.
        const admin = new PrismaClient({ datasources: { db: { url: rawUrl } } });
        try { await admin.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`); }
        finally { await admin.$disconnect(); }
      }
    } finally {
      if (originalUrl === undefined) delete process.env.DATABASE_URL; else process.env.DATABASE_URL = originalUrl;
      if (originalOrigin === undefined) delete process.env.AUTH_PUBLIC_ORIGIN; else process.env.AUTH_PUBLIC_ORIGIN = originalOrigin;
      if (originalKey === undefined) delete process.env.AUTH_EMAIL_ENCRYPTION_KEY; else process.env.AUTH_EMAIL_ENCRYPTION_KEY = originalKey;
    }
  });

  it('registers invite-scoped account; blocks login until email verification; rejects verification replay', async () => {
    const tenant = await db.restaurante.create({ data: { nome: 'Synthetic recovery tenant' } });
    const invite = await db.conviteToken.create({ data: { token: randomUUID(), email, restauranteId: tenant.id, expiresAt: new Date(Date.now() + 3600000) } });
    await api().post('/api/v1/auth/register').send({ nome: 'Synthetic Tester', email, senha: password, conviteToken: invite.token }).expect(201);
    const user = await db.usuario.findUniqueOrThrow({ where: { email } });
    userId = user.id;
    expect(user).toMatchObject({ restauranteId: tenant.id, aprovado: true, emailVerificationRequired: true, emailVerifiedAt: null });
    await login().expect(401);
    const token = latestToken();
    expect(await record(token)).toMatchObject({ userId, purpose: 'EMAIL_VERIFY', consumedAt: null });
    await api().post('/api/v1/auth/email/verify').send({ token }).expect(201);
    await api().post('/api/v1/auth/email/verify').send({ token }).expect(400);
    expect((await db.usuario.findUniqueOrThrow({ where: { id: userId } })).emailVerifiedAt).toBeInstanceOf(Date);
    await login().expect(201);
  });

  it('resends verification; rejects expired token without changing account', async () => {
    await db.usuario.update({ where: { id: userId }, data: { emailVerifiedAt: null } });
    const generic = await api().post('/api/v1/auth/email/request-verification').send({ email }).expect(200);
    await api().post('/api/v1/auth/email/request-verification').send({ email: 'missing@example.invalid' }).expect(200)
      .expect(({ body }) => expect(body).toEqual(generic.body));
    const token = latestToken();
    await db.credentialToken.update({ where: { digest: createHash('sha256').update(token).digest('hex') }, data: { expiresAt: new Date(Date.now() - 1000) } });
    await api().post('/api/v1/auth/email/verify').send({ token }).expect(400);
    await login().expect(401);
    await api().post('/api/v1/auth/email/request-verification').send({ email }).expect(200);
    const replacement = latestToken();
    expect(replacement).not.toBe(token);
    await api().post('/api/v1/auth/email/verify').send({ token: replacement }).expect(201);
  });

  it('forgot password stays indistinguishable; expired reset cannot rotate credentials', async () => {
    const generic = await api().post('/api/v1/auth/forgot-password').send({ email }).expect(200);
    await api().post('/api/v1/auth/forgot-password').send({ email: 'absent@example.invalid' }).expect(200)
      .expect(({ body }) => expect(body).toEqual(generic.body));
    const token = latestToken();
    expect(await record(token)).toMatchObject({ purpose: 'RESET', userId, consumedAt: null });
    await db.credentialToken.update({ where: { digest: createHash('sha256').update(token).digest('hex') }, data: { expiresAt: new Date(Date.now() - 1000) } });
    await api().post('/api/v1/auth/reset-password').send({ token, newPassword: nextPassword }).expect(400);
    await login().expect(201);
    await login(nextPassword).expect(401);
  });

  it('reset consumes token once and revokes existing JWT while preserving verified email', async () => {
    const oldJwt = (await login().expect(201)).body.accessToken;
    await profile(oldJwt).expect(200);
    await api().post('/api/v1/auth/forgot-password').send({ email }).expect(200);
    const token = latestToken();
    await api().post('/api/v1/auth/reset-password').send({ token, newPassword: nextPassword }).expect(200);
    await api().post('/api/v1/auth/reset-password').send({ token, newPassword: nextPassword }).expect(400);
    expect((await record(token)).consumedAt).toBeInstanceOf(Date);
    await profile(oldJwt).expect(401);
    await login().expect(401);
    const newJwt = (await login(nextPassword).expect(201)).body.accessToken;
    await profile(newJwt).expect(200);
    expect((await db.usuario.findUniqueOrThrow({ where: { id: userId } })).emailVerifiedAt).toBeInstanceOf(Date);
  });

  it('blocks B issuance while A delivery is delayed, so B cannot redeem first', async () => {
    const address = `delayed-${randomUUID()}@example.invalid`;
    const subject = 'Confirme seu e-mail';
    const user = await db.usuario.create({ data: { nome: 'Delayed delivery', email: address, senha: password, emailVerificationRequired: true, aprovado: true } });
    const sender = app.get(EmailService);
    let releaseA!: () => void;
    let enteredA!: () => void;
    const startedA = new Promise<void>(resolve => { enteredA = resolve; });
    let calls = 0;
    const send = jest.spyOn(sender, 'send').mockImplementation(async (to, title, html) => {
      if (to === address && title === subject && ++calls === 1) {
        enteredA();
        await new Promise<void>(resolve => { releaseA = resolve; });
      }
      inbox.push({ to, html });
    });
    try {
      await api().post('/api/v1/auth/email/request-verification').send({ email: address }).expect(200);
      await startedA;
      const second = api().post('/api/v1/auth/email/request-verification').send({ email: address });
      const pending = second.then(response => response);
      // A holds the user lock. Neither B delivery nor redemption can overtake it.
      expect(inbox.filter(item => item.to === address)).toHaveLength(0);
      releaseA();
      expect((await pending).status).toBe(200);
      const outbox = app.get(require('../src/modules/email/auth-email-outbox.service').AuthEmailOutboxService);
      await outbox.drain();
      expect(inbox.filter(item => item.to === address)).toHaveLength(2);
      const b = latestToken(address);
      await api().post('/api/v1/auth/email/verify').send({ token: b }).expect(201);
    } finally {
      if (releaseA) releaseA();
      send.mockRestore();
      await db.usuario.delete({ where: { id: user.id } });
    }
  });

  it('recovers encrypted pending email after worker restart without raw token at rest', async () => {
    const address = `restart-${randomUUID()}@example.invalid`;
    const user = await db.usuario.create({ data: { nome: 'Restart delivery', email: address, senha: password, emailVerificationRequired: true, aprovado: true } });
    const outbox = app.get(require('../src/modules/email/auth-email-outbox.service').AuthEmailOutboxService);
    const sender = app.get(EmailService);
    const send = jest.spyOn(sender, 'send').mockRejectedValue(new Error('offline'));
    try {
      await api().post('/api/v1/auth/email/request-verification').send({ email: address }).expect(200);
      const job = await db.authEmailOutbox.findFirstOrThrow({ where: { userId: user.id } });
      expect(job.deliveredAt).toBeNull();
      expect(job.ciphertext).not.toMatch(/^[a-f0-9]{64}$/);
      sender.send = async (to: string, _subject: string, html: string) => { inbox.push({ to, html }); };
      await db.authEmailOutbox.update({ where: { id: job.id }, data: { nextAttemptAt: new Date(Date.now() - 1000) } });
      await outbox.onModuleDestroy();
      await outbox.onModuleInit();
      await new Promise<void>((resolve, reject) => {
        const deadline = Date.now() + 3000;
        const poll = async () => {
          await outbox.drain();
          if (inbox.some(item => item.to === address)) resolve();
          else if (Date.now() > deadline) reject(new Error('Restart delivery timed out'));
          else setTimeout(poll, 20);
        };
        void poll();
      });
      expect(inbox.filter(item => item.to === address)).toHaveLength(1);
      expect((await db.authEmailOutbox.findUniqueOrThrow({ where: { id: job.id } })).ciphertext).toBe('');
      await api().post('/api/v1/auth/email/verify').send({ token: latestToken(address) }).expect(201);
    } finally {
      send.mockRestore();
      sender.send = async (to: string, _subject: string, html: string) => { inbox.push({ to, html }); };
      await db.usuario.delete({ where: { id: user.id } });
    }
  });

  it('persists terminal provider failure; never redispatches after restart', async () => {
    const address = `permanent-${randomUUID()}@example.invalid`;
    const user = await db.usuario.create({ data: { nome: 'Terminal delivery', email: address, senha: password, emailVerificationRequired: true, aprovado: true } });
    const outbox = app.get(AuthEmailOutboxService);
    const sender = app.get(EmailService);
    const send = jest.spyOn(sender, 'send').mockRejectedValue(new EmailDeliveryError(false));
    try {
      await api().post('/api/v1/auth/email/request-verification').send({ email: address }).expect(200);
      await outbox.drain();
      const job = await db.authEmailOutbox.findFirstOrThrow({ where: { userId: user.id } });
      expect(job).toMatchObject({ attempts: 1, ciphertext: '', deliveredAt: null, failedAt: expect.any(Date) });
      const count = send.mock.calls.length;
      await outbox.onModuleDestroy();
      await outbox.onModuleInit();
      await outbox.drain();
      expect(send).toHaveBeenCalledTimes(count);
    } finally {
      send.mockRestore();
      await db.usuario.delete({ where: { id: user.id } });
    }
  });

  it('inactive account denies login and outstanding reset without sending email', async () => {
    const beforeIssue = inbox.length;
    await api().post('/api/v1/auth/forgot-password').send({ email }).expect(200);
    await new Promise<void>((resolve, reject) => {
      const deadline = Date.now() + 3000;
      const poll = () => inbox.length > beforeIssue ? resolve() : Date.now() > deadline ? reject(new Error('Delivery timed out')) : setTimeout(poll, 10);
      poll();
    });
    const token = latestToken();
    expect((await record(token)).consumedAt).toBeNull();
    await db.usuario.update({ where: { id: userId }, data: { ativo: false } });
    const before = inbox.length;
    await api().post('/api/v1/auth/forgot-password').send({ email }).expect(200);
    expect(inbox).toHaveLength(before);
    await login(nextPassword).expect(401);
    await api().post('/api/v1/auth/reset-password').send({ token, newPassword: password }).expect(400);
    expect((await record(token)).consumedAt).toBeNull();
  });
});
