import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import { PrismaClient } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import * as request from 'supertest';
import { AppModule } from '../src/app.module';
import { EmailService } from '../src/modules/email/email.service';

jest.setTimeout(120000);

describe('public restaurant onboarding (disposable Docker database)', () => {
  let app: INestApplication;
  let db: PrismaClient;
  let rawUrl: string;
  const schema = `public_onboarding_${randomUUID().replace(/-/g, '')}`;
  const sent: { to: string; html: string }[] = [];
  const original = { url: process.env.DATABASE_URL, origin: process.env.AUTH_PUBLIC_ORIGIN, key: process.env.AUTH_EMAIL_ENCRYPTION_KEY, legal: process.env.LEGAL_DOCUMENTS_APPROVED };
  const email = (name: string) => `${name}-${randomUUID()}@example.invalid`;
  const register = (address: string, restauranteNome: string) => request(app.getHttpServer()).post('/api/v1/auth/register-restaurant')
    .send({ nome: 'Cliente Sintético', email: address, senha: 'SyntheticPassword#91', restauranteNome,
      telefone: '+55 11 91234-5678', acceptedTerms: true, termsVersion: '2026-12-13-draft-1', privacyVersion: '2026-12-13-draft-1' });
  const login = (address: string) => request(app.getHttpServer()).post('/api/v1/auth/login')
    .send({ email: address, senha: 'SyntheticPassword#91' });

  beforeAll(async () => {
    const url = new URL(process.env.DATABASE_URL || 'postgresql://invalid/');
    if (!['127.0.0.1', 'host.docker.internal'].includes(url.hostname) || url.port !== '55491' || url.pathname !== '/kaizen_onboarding_test' || url.username !== 'postgres') {
      throw new Error('Only the disposable onboarding database on 127.0.0.1:55491 is allowed');
    }
    rawUrl = url.toString();
    url.searchParams.set('schema', schema);
    process.env.DATABASE_URL = url.toString();
    process.env.AUTH_PUBLIC_ORIGIN = 'https://synthetic.example.invalid';
    process.env.AUTH_EMAIL_ENCRYPTION_KEY = '33'.repeat(32);
    process.env.LEGAL_DOCUMENTS_APPROVED = 'true';
    execFileSync(process.execPath, [require.resolve('prisma/build/index.js'), 'migrate', 'deploy'], { cwd: process.cwd(), env: process.env, stdio: 'pipe', timeout: 120000 });
    db = new PrismaClient();
    await db.$connect();
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(EmailService).useValue({ assertConfigured: () => undefined, send: async (to: string, _subject: string, html: string) => { sent.push({ to, html }); } }).compile();
    app = module.createNestApplication();
    app.setGlobalPrefix('api');
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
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
      if (original.legal === undefined) delete process.env.LEGAL_DOCUMENTS_APPROVED; else process.env.LEGAL_DOCUMENTS_APPROVED = original.legal;
    }
  });

  beforeEach(async () => { await db.authRateLimit.deleteMany(); });

  it('confirms two independent ADMIN accounts and denies cross-tenant scope', async () => {
    const a = email('restaurant-a');
    const b = email('restaurant-b');
    await register(a.toUpperCase(), 'Restaurante A').expect(200);
    await register(b, 'Restaurante B').expect(200);
    await login(a).expect(401);
    await request(app.getHttpServer()).post('/api/v1/auth/email/request-verification').send({ email: a.toUpperCase() }).expect(200);
    for (const address of [a, b]) {
      const user = await db.usuario.findUniqueOrThrow({ where: { email: address } });
      expect(user).toMatchObject({ role: 'ADMIN', aprovado: true, emailVerificationRequired: true, emailVerifiedAt: null });
      expect(user.restauranteId).toBeTruthy();
      for (let n = 0; n < 30 && !sent.some(item => item.to === address); n++) await new Promise(resolve => setTimeout(resolve, 100));
      const html = sent.find(item => item.to === address)?.html;
      expect(html).toBeTruthy();
      const token = html!.match(/token=([a-f0-9]{64})/)?.[1];
      expect(token).toBeTruthy();
      await request(app.getHttpServer()).post('/api/v1/auth/email/verify').send({ token }).expect(201);
    }
    const beforeRecovery = await db.authEmailOutbox.count();
    await request(app.getHttpServer()).post('/api/v1/auth/forgot-password').send({ email: a.toUpperCase() }).expect(200);
    expect(await db.authEmailOutbox.count()).toBe(beforeRecovery + 1);
    const [authA, authB] = await Promise.all([login(a.toUpperCase()).expect(201), login(b).expect(201)]);
    expect(authA.body.user.restauranteId).not.toBe(authB.body.user.restauranteId);
    expect(authA.body.user.role).toBe('ADMIN');
    expect(authB.body.user.role).toBe('ADMIN');
    const ownerA = await db.restaurante.findUniqueOrThrow({ where: { id: authA.body.user.restauranteId } });
    expect(ownerA.ownerUserId).toBe(authA.body.user.id);
    const profileA = await request(app.getHttpServer()).put('/api/restaurantes/profile')
      .set('Authorization', `Bearer ${authA.body.accessToken}`)
      .send({ tipoEstabelecimento: 'Restaurante', cidade: 'Recife', quantidadeFuncionarios: 4 }).expect(200);
    expect(profileA.body).toMatchObject({ cidade: 'Recife', quantidadeFuncionarios: 4 });
    const profileB = await request(app.getHttpServer()).get('/api/restaurantes/profile')
      .set('Authorization', `Bearer ${authB.body.accessToken}`).expect(200);
    expect(profileB.body.cidade).toBeNull();
    await request(app.getHttpServer()).get('/api/restaurantes').set('Authorization', `Bearer ${authA.body.accessToken}`).expect(403);
    for (const auth of [authA, authB]) {
      const profile = await request(app.getHttpServer()).get('/api/v1/auth/profile').set('Authorization', `Bearer ${auth.body.accessToken}`).expect(200);
      expect(profile.body.restauranteId).toBe(auth.body.user.restauranteId);
      expect(profile.body.role).toBe('ADMIN');
      const foreignId = auth === authA ? authB.body.user.restauranteId : authA.body.user.restauranteId;
      await request(app.getHttpServer()).get(`/api/restaurantes/${foreignId}/usuarios`).set('Authorization', `Bearer ${auth.body.accessToken}`).expect(403);
    }
    expect(await db.restaurante.count({ where: { id: { in: [authA.body.user.restauranteId, authB.body.user.restauranteId] } } })).toBe(2);
    const operator = await db.usuario.create({ data: { nome: 'Operador Sintético', email: email('operator'), senha: await bcrypt.hash('SyntheticPassword#91', 10), role: 'SUPER_ADMIN', aprovado: true } });
    const operatorLogin = await login(operator.email).expect(201);
    const list = await request(app.getHttpServer()).get('/api/restaurantes').set('Authorization', `Bearer ${operatorLogin.body.accessToken}`).expect(200);
    for (const tenant of [authA, authB]) {
      expect(list.body).toEqual(expect.arrayContaining([expect.objectContaining({ id: tenant.body.user.restauranteId, adminPrincipalEmail: tenant.body.user.email })]));
    }
  });

  it('preserves exact usernames and rejects ambiguous identifiers', async () => {
    const address = email('legacy-identifier');
    const password = await bcrypt.hash('SyntheticPassword#91', 10);
    const legacy = await db.usuario.create({ data: { nome: 'Legacy', email: address.toUpperCase(), username: 'Legacy_Exact', senha: password, aprovado: true } });
    await login('Legacy_Exact').expect(201);
    await login('legacy_exact').expect(401);
    await login(address.toLowerCase()).expect(201);
    const other = await db.usuario.create({ data: { nome: 'Collision', email: email('collision'), username: address.toLowerCase(), senha: password, aprovado: true } });
    await login(address.toLowerCase()).expect(401);
    const before = await db.authEmailOutbox.count();
    await request(app.getHttpServer()).post('/api/v1/auth/forgot-password').send({ email: address.toLowerCase() }).expect(200);
    expect(await db.authEmailOutbox.count()).toBe(before); // Ambiguous login identifier: no recovery token.
    await db.usuario.update({ where: { id: other.id }, data: { username: null } });
    const duplicate = await db.usuario.create({ data: { nome: 'Legacy duplicate', email: address.toLowerCase(), senha: password, aprovado: true } });
    await login(address).expect(401);
    const pending = await db.authEmailOutbox.count();
    await request(app.getHttpServer()).post('/api/v1/auth/forgot-password').send({ email: address }).expect(200);
    expect(await db.authEmailOutbox.count()).toBe(pending);
    expect(legacy.id).not.toBe(duplicate.id);
  });

  it('serializes concurrent mixed-case registration and rolls back on outbox failure', async () => {
    const address = email('concurrent');
    const attempts = await Promise.all([register(address, 'Concurrent A'), register(address.toUpperCase(), 'Concurrent B')]);
    expect(attempts.map(response => response.status)).toEqual([200, 200]);
    expect(await db.restaurante.count({ where: { nome: { in: ['Concurrent A', 'Concurrent B'] } } })).toBe(1);
    const failed = email('rollback');
    await db.$executeRawUnsafe(`CREATE FUNCTION reject_registration_outbox() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'synthetic outbox insert failure'; END $$`);
    await db.$executeRawUnsafe(`CREATE TRIGGER reject_registration_outbox BEFORE INSERT ON auth_email_outbox FOR EACH ROW EXECUTE FUNCTION reject_registration_outbox()`);
    try {
      await register(failed, 'Rollback').expect(500);
      expect(await db.usuario.findUnique({ where: { email: failed } })).toBeNull();
      expect(await db.restaurante.count({ where: { nome: 'Rollback' } })).toBe(0);
    } finally {
      await db.$executeRawUnsafe(`DROP TRIGGER reject_registration_outbox ON auth_email_outbox`);
      await db.$executeRawUnsafe(`DROP FUNCTION reject_registration_outbox()`);
    }
  });

  it('ignores spoofed forwarded IP and blocks abuse before account creation', async () => {
    const address = email('abuse-existing');
    await db.usuario.create({ data: { nome: 'Existing', email: address, senha: await bcrypt.hash('SyntheticPassword#91', 10), role: 'COLLABORATOR', aprovado: true } });
    const before = await db.restaurante.count();
    for (let n = 0; n < 100; n++) {
      const response = await request(app.getHttpServer()).post('/api/v1/auth/register-restaurant')
        .set('X-Forwarded-For', `198.51.100.${n % 250 + 1}`)
        .send({ nome: 'Abuse', email: address, senha: 'SyntheticPassword#91', restauranteNome: 'No creation', telefone: '+55 11 91234-5678', acceptedTerms: true, termsVersion: '2026-12-13-draft-1', privacyVersion: '2026-12-13-draft-1' });
      expect(response.status).toBe(200);
    }
    const blocked = await request(app.getHttpServer()).post('/api/v1/auth/register-restaurant')
      .set('X-Forwarded-For', '203.0.113.47')
      .send({ nome: 'Blocked', email: email('blocked'), senha: 'SyntheticPassword#91', restauranteNome: 'Blocked', telefone: '+55 11 91234-5678', acceptedTerms: true, termsVersion: '2026-12-13-draft-1', privacyVersion: '2026-12-13-draft-1' });
    expect(blocked.status).toBe(400);
    expect(blocked.body.message).toBe('Muitas tentativas. Tente novamente mais tarde');
    expect(await db.restaurante.count()).toBe(before);
  });

  it('serializes invited registration against profile username changes', async () => {
    const identifier = email('invited-race');
    const profileEmail = email('existing-profile');
    const profile = await db.usuario.create({ data: {
      nome: 'Existing profile', email: profileEmail, senha: await bcrypt.hash('SyntheticPassword#91', 10), aprovado: true,
    } });
    const invitation = await db.conviteToken.create({ data: { token: randomUUID(), email: identifier, expiresAt: new Date(Date.now() + 3600000) } });
    const jwt = app.get(JwtService).sign({ sub: profile.id, email: profile.email, role: profile.role,
      restauranteId: profile.restauranteId, credentialVersion: profile.credentialVersion });
    const [registration, update] = await Promise.all([
      request(app.getHttpServer()).post('/api/v1/auth/register').send({ nome: 'Invited', email: identifier, senha: 'SyntheticPassword#91', conviteToken: invitation.token }),
      request(app.getHttpServer()).put('/api/v1/auth/profile').set('Authorization', `Bearer ${jwt}`)
        .send({ nome: profile.nome, email: profileEmail, username: identifier }),
    ]);
    const matches = await db.usuario.findMany({ where: { OR: [{ email: identifier }, { username: identifier }] } });
    expect(matches).toHaveLength(1);
    expect([registration.status, update.status]).toEqual(registration.status === 201 ? [201, 409] : [400, 200]);
    const currentInvitation = await db.conviteToken.findUniqueOrThrow({ where: { id: invitation.id } });
    expect(currentInvitation.usado).toBe(registration.status === 201);
    if (registration.status === 201) {
      expect(matches[0].email).toBe(identifier);
      await login(identifier).expect(401); // Email confirmation remains mandatory.
    } else {
      expect(matches[0].username).toBe(identifier);
      expect(await db.usuario.findUnique({ where: { email: identifier } })).toBeNull();
    }
  });

  it('does not create an unusable account when its email matches an existing username', async () => {
    const address = email('username-collision');
    await db.usuario.create({ data: {
      nome: 'Existing account', email: email('existing'), username: address.toUpperCase(),
      senha: await bcrypt.hash('SyntheticPassword#91', 10), role: 'COLLABORATOR', aprovado: true,
    } });
    const response = await register(address, 'Username collision').expect(200);
    expect(response.body).not.toHaveProperty('user');
    expect(await db.usuario.findUnique({ where: { email: address } })).toBeNull();
    expect(await db.restaurante.count({ where: { nome: 'Username collision' } })).toBe(0);
  });

  it('rejects privileged input; duplicate does not create another restaurant', async () => {
    const address = email('duplicate');
    await register(address, 'Original').expect(200);
    const response = await register(address.toUpperCase(), 'Duplicate').expect(200);
    expect(response.body).not.toHaveProperty('user');
    expect(await db.restaurante.count({ where: { nome: 'Duplicate' } })).toBe(0);
    await register(email('privileged'), 'Forbidden').send({ role: 'SUPER_ADMIN' }).expect(400);
    expect(await db.restaurante.count({ where: { nome: 'Forbidden' } })).toBe(0);
  });
});
