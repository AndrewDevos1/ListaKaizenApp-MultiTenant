import { randomBytes } from 'node:crypto';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { PrismaClient, UserRole } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import * as request from 'supertest';
import { AppModule } from '../src/app.module';
import { AuthService } from '../src/modules/auth/auth.service';
import { EmailService } from '../src/modules/email/email.service';
import { AuthEmailOutboxService } from '../src/modules/email/auth-email-outbox.service';
import { createSchemaName, prepareIsolatedDatabase, truncateAllTables } from './helpers/e2e-db';

jest.setTimeout(120000);

describe('Auth and password reset (e2e)', () => {
  let app: INestApplication;
  let authService: AuthService;
  let prisma: PrismaClient;
  const schema = process.env.E2E_DB_SCHEMA || createSchemaName('e2e_auth');
  const originalOrigin = process.env.AUTH_PUBLIC_ORIGIN;
  const originalKey = process.env.AUTH_EMAIL_ENCRYPTION_KEY;
  const senha = 'SenhaInicial#84';
  const inbox: { to: string; html: string }[] = [];
  let restauranteA: number;
  let restauranteB: number;
  let adminAToken: string;
  let superAdminToken: string;
  let superAdminId: number;
  let adminAId: number;
  let alvoA: { id: number; email: string; username: string };
  let alvoB: { id: number };

  const login = (email: string, password = senha) => request(app.getHttpServer())
    .post('/api/v1/auth/login').send({ email, senha: password });
  const verifyRegisteredEmail = async (email: string) => {
    const outbox = app.get(AuthEmailOutboxService);
    for (let attempt = 0; attempt < 50 && !inbox.some(mail => mail.to === email); attempt++) {
      await outbox.drain();
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    const html = [...inbox].reverse().find(mail => mail.to === email)?.html;
    expect(html).toBeDefined();
    const token = html!.match(/[?&]token=([a-f0-9]{64})/)?.[1];
    expect(token).toBeDefined();
    await request(app.getHttpServer()).post('/api/v1/auth/email/verify').send({ token }).expect(201);
  };

  beforeAll(async () => {
    if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL não configurada para testes E2E');
    // A entrega vai exclusivamente para a caixa simulada deste teste.
    process.env.AUTH_PUBLIC_ORIGIN = 'https://synthetic.example.invalid';
    process.env.AUTH_EMAIL_ENCRYPTION_KEY = randomBytes(32).toString('hex');
    prepareIsolatedDatabase(process.env.DATABASE_URL, schema);
    prisma = new PrismaClient();
    await prisma.$connect();
    await truncateAllTables(prisma);
    const moduleFixture: TestingModule = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(EmailService)
      .useValue({ send: jest.fn(async (to: string, _subject: string, html: string) => { inbox.push({ to, html }); }) })
      .compile();
    authService = moduleFixture.get(AuthService);
    app = moduleFixture.createNestApplication();
    app.setGlobalPrefix('api');
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    await app.listen(0, '127.0.0.1');

    const [a, b] = await Promise.all([
      prisma.restaurante.create({ data: { nome: 'Tenant A', moduloFuncionarios: true, moduloPonto: true } }),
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
    adminAId = users[0].id;
    superAdminId = users[1].id;
    alvoA = { id: users[2].id, email: users[2].email, username: users[2].username! };
    alvoB = { id: users[3].id };
    adminAToken = (await login('admin.a@e2e.local')).body.accessToken;
    superAdminToken = (await login('super@e2e.local')).body.accessToken;
  });

  afterAll(async () => {
    if (app) await app.close();
    if (originalOrigin === undefined) delete process.env.AUTH_PUBLIC_ORIGIN; else process.env.AUTH_PUBLIC_ORIGIN = originalOrigin;
    if (originalKey === undefined) delete process.env.AUTH_EMAIL_ENCRYPTION_KEY; else process.env.AUTH_EMAIL_ENCRYPTION_KEY = originalKey;
    if (prisma) { await truncateAllTables(prisma); await prisma.$disconnect(); }
  });

  it('autoaprova registro por convite e ignora tenant enviado pelo cliente', async () => {
    const convite = await prisma.conviteToken.create({
      data: {
        token: 'convite-autoaprova-e2e',
        email: 'convidado@e2e.local',
        restauranteId: restauranteA,
        role: UserRole.ADMIN,
        expiresAt: new Date(Date.now() + 60_000),
      },
    });

    await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        nome: 'Convidado',
        email: convite.email,
        username: 'convidado_auto',
        senha,
        conviteToken: convite.token,
        restauranteId: restauranteB,
        role: UserRole.SUPER_ADMIN,
      })
      .expect(201);

    const user = await prisma.usuario.findUniqueOrThrow({ where: { email: convite.email! } });
    expect(user).toMatchObject({
      aprovado: true,
      role: UserRole.ADMIN,
      restauranteId: restauranteA,
    });
    await expect(prisma.conviteToken.findUniqueOrThrow({ where: { id: convite.id } })).resolves.toMatchObject({ usado: true });
    await login(convite.email!).expect(401);
    await verifyRegisteredEmail(convite.email!);
    await login(convite.email!).expect(201);
  });

  it('rejeita registro sem convite sem criar conta ou privilégios do payload', async () => {
    const email = 'sem.convite@e2e.local';
    await request(app.getHttpServer()).post('/api/v1/auth/register').send({
      nome: 'Pendente novo', email, username: 'sem_convite', senha,
      restauranteId: restauranteB, role: UserRole.SUPER_ADMIN,
    }).expect(400);
    await expect(prisma.usuario.findUnique({ where: { email } })).resolves.toBeNull();
    await login(email).expect(401);
  });

  it('impede ADMIN de emitir SUPER_ADMIN sem criar token e permite SUPER_ADMIN selecionar tenant', async () => {
    const antes = await prisma.conviteToken.count();
    await request(app.getHttpServer()).post('/api/v1/admin/convites')
      .set('Authorization', `Bearer ${adminAToken}`)
      .send({ role: UserRole.SUPER_ADMIN, expiresInDays: 1 }).expect(400);
    await expect(prisma.conviteToken.count()).resolves.toBe(antes);

    const issued = await request(app.getHttpServer()).post(`/api/v1/admin/convites?restauranteId=${restauranteB}`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ role: UserRole.SUPER_ADMIN, expiresInDays: 1 }).expect(201);
    await expect(prisma.conviteToken.findUniqueOrThrow({ where: { token: issued.body.token } }))
      .resolves.toMatchObject({ role: UserRole.SUPER_ADMIN, restauranteId: restauranteB });
  });

  it('rejeita convite vencido, revogado, usado e email diferente sem criar conta', async () => {
    const expirado = await prisma.conviteToken.create({
      data: { token: 'expirado-e2e', restauranteId: restauranteA, expiresAt: new Date(Date.now() - 1) },
    });
    const revogado = await prisma.conviteToken.create({
      data: { token: 'revogado-e2e', restauranteId: restauranteA, usado: true, expiresAt: new Date(Date.now() + 60_000) },
    });
    const vinculado = await prisma.conviteToken.create({
      data: { token: 'email-vinculado-e2e', email: 'destino@e2e.local', restauranteId: restauranteA, expiresAt: new Date(Date.now() + 60_000) },
    });

    for (const [token, email] of [[expirado.token, 'expirado@e2e.local'], [revogado.token, 'revogado@e2e.local'], [vinculado.token, 'outro@e2e.local']]) {
      await request(app.getHttpServer()).post('/api/v1/auth/register').send({
        nome: 'Rejeitado', email, username: `u_${email.split('@')[0]}`, senha, conviteToken: token,
      }).expect(400);
      await expect(prisma.usuario.findUnique({ where: { email } })).resolves.toBeNull();
    }
  });

  it('consome convite uma única vez em corrida e cria no máximo uma conta', async () => {
    const convite = await prisma.conviteToken.create({
      data: { token: 'corrida-e2e', restauranteId: restauranteA, role: UserRole.COLLABORATOR, expiresAt: new Date(Date.now() + 60_000) },
    });
    const register = (email: string, username: string) => request(app.getHttpServer()).post('/api/v1/auth/register').send({
      nome: username, email, username, senha, conviteToken: convite.token,
    });
    const responses = await Promise.all([
      register('corrida-1@e2e.local', 'corrida_1'),
      register('corrida-2@e2e.local', 'corrida_2'),
    ]);
    expect(responses.filter((response) => response.status === 201)).toHaveLength(1);
    expect(responses.filter((response) => [400, 409].includes(response.status))).toHaveLength(1);
    const vencedor = responses[0].status === 201 ? 'corrida-1@e2e.local' : 'corrida-2@e2e.local';
    const perdedor = responses[0].status === 201 ? 'corrida-2@e2e.local' : 'corrida-1@e2e.local';
    await expect(prisma.usuario.count({ where: { email: { in: ['corrida-1@e2e.local', 'corrida-2@e2e.local'] } } })).resolves.toBe(1);
    await expect(prisma.usuario.findUnique({ where: { email: perdedor } })).resolves.toBeNull();
    await expect(prisma.usuario.findUniqueOrThrow({ where: { email: vencedor } })).resolves.toMatchObject({ role: UserRole.COLLABORATOR, restauranteId: restauranteA });
    await expect(prisma.conviteToken.findUniqueOrThrow({ where: { id: convite.id } })).resolves.toMatchObject({ usado: true });
    await login(vencedor).expect(401);
    await verifyRegisteredEmail(vencedor);
    await login(vencedor).expect(201);
  });

  it('isola emissão e revogação de convites entre tenants', async () => {
    const issued = await request(app.getHttpServer()).post('/api/v1/admin/convites')
      .set('Authorization', `Bearer ${adminAToken}`)
      .send({ role: UserRole.ADMIN, expiresInDays: 1 }).expect(201);
    const conviteA = await prisma.conviteToken.findUniqueOrThrow({ where: { token: issued.body.token } });
    expect(conviteA.restauranteId).toBe(restauranteA);

    const conviteB = await prisma.conviteToken.create({
      data: { token: 'tenant-b-e2e', restauranteId: restauranteB, expiresAt: new Date(Date.now() + 60_000) },
    });
    await request(app.getHttpServer()).put(`/api/v1/admin/convites/${conviteB.id}/revogar`)
      .set('Authorization', `Bearer ${adminAToken}`).expect(404);
    await expect(prisma.conviteToken.findUniqueOrThrow({ where: { id: conviteB.id } }))
      .resolves.toMatchObject({ usado: false });
  });

  it('allows only SUPER_ADMIN to impersonate an active target in the explicit tenant, revokes the short session, and audits start/end', async () => {
    const denied = await request(app.getHttpServer())
      .post('/api/v1/auth/impersonation/start')
      .set('Authorization', `Bearer ${adminAToken}`)
      .send({ targetUserId: alvoA.id, restauranteId: restauranteA });
    expect(denied.status).toBe(403);

    const missingTenant = await request(app.getHttpServer())
      .post('/api/v1/auth/impersonation/start')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ targetUserId: alvoA.id });
    expect(missingTenant.status).toBe(400);

    const started = await request(app.getHttpServer())
      .post('/api/v1/auth/impersonation/start')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ targetUserId: alvoA.id, restauranteId: restauranteA });
    expect(started.status).toBe(201);
    expect(started.body.user).toMatchObject({ id: alvoA.id, restauranteId: restauranteA, impersonating: true });
    expect(started.body.accessToken).toEqual(expect.any(String));
    expect(started.text).not.toContain(senha);

    await request(app.getHttpServer()).get('/api/v1/auth/profile')
      .set('Authorization', `Bearer ${started.body.accessToken}`)
      .expect(200)
      .expect(({ body }) => expect(body).toMatchObject({ id: alvoA.id, restauranteId: restauranteA, impersonating: true }));

    const activeSession = await prisma.impersonationSession.findFirstOrThrow({ where: { targetUserId: alvoA.id, endedAt: null } });
    expect(activeSession).toMatchObject({ operatorId: expect.any(Number), restauranteId: restauranteA });
    await expect(prisma.appLog.findFirst({ where: { acao: 'IMPERSONATION_STARTED', entidadeId: activeSession.id } })).resolves.not.toBeNull();

    const chained = await request(app.getHttpServer())
      .post('/api/v1/auth/impersonation/start')
      .set('Authorization', `Bearer ${started.body.accessToken}`)
      .send({ targetUserId: alvoB.id, restauranteId: restauranteB });
    expect(chained.status).toBe(403);

    const ended = await request(app.getHttpServer())
      .post('/api/v1/auth/impersonation/end')
      .set('Authorization', `Bearer ${started.body.accessToken}`)
      .expect(201);
    expect(ended.body.user).toMatchObject({ role: UserRole.SUPER_ADMIN, impersonating: false });
    expect(ended.body.accessToken).toEqual(expect.any(String));

    await request(app.getHttpServer()).get('/api/v1/auth/profile')
      .set('Authorization', `Bearer ${started.body.accessToken}`)
      .expect(401);
    await expect(prisma.impersonationSession.findUniqueOrThrow({ where: { id: activeSession.id } })).resolves.toMatchObject({ endedAt: expect.any(Date), revokedAt: expect.any(Date) });
    await expect(prisma.appLog.findFirst({ where: { acao: 'IMPERSONATION_ENDED', entidadeId: activeSession.id } })).resolves.not.toBeNull();

    await prisma.usuario.update({ where: { id: alvoA.id }, data: { ativo: false } });
    await request(app.getHttpServer())
      .post('/api/v1/auth/impersonation/start')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ targetUserId: alvoA.id, restauranteId: restauranteA })
      .expect(404);
    await prisma.usuario.update({ where: { id: alvoA.id }, data: { ativo: true } });
  });

  it('persists effective target and actual SUPER_ADMIN for an impersonated audited mutation', async () => {
    const started = await request(app.getHttpServer())
      .post('/api/v1/auth/impersonation/start')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ targetUserId: adminAId, restauranteId: restauranteA })
      .expect(201);
    const session = await prisma.impersonationSession.findFirstOrThrow({
      where: { targetUserId: adminAId, endedAt: null }, orderBy: { id: 'desc' },
    });
    const futureDate = new Date();
    futureDate.setUTCDate(futureDate.getUTCDate() + 2);
    const response = await request(app.getHttpServer())
      .post('/api/v1/admin/escalas-trabalho')
      .set('Authorization', `Bearer ${started.body.accessToken}`)
      .send({
        usuarioId: alvoA.id,
        nome: 'Escala auditada',
        vigenciaInicio: futureDate.toISOString().slice(0, 10),
        dias: [{ diaSemana: 1, trabalha: true, entradaPrevista: '09:00', saidaPrevista: '18:00', toleranciaMinutos: 0 }],
      })
      .expect(201);
    await expect(prisma.appLog.findFirstOrThrow({
      where: { acao: 'CRIAR_ESCALA_TRABALHO', entidadeId: response.body.id },
    })).resolves.toMatchObject({
      usuarioId: adminAId,
      operatorId: superAdminId,
      impersonationSessionId: session.id,
    });
  });

  it('keeps operator and impersonation session null for a normal audited mutation', async () => {
    const futureDate = new Date();
    futureDate.setUTCDate(futureDate.getUTCDate() + 3);
    const response = await request(app.getHttpServer())
      .post('/api/v1/admin/escalas-trabalho')
      .set('Authorization', `Bearer ${adminAToken}`)
      .send({
        usuarioId: alvoA.id,
        nome: 'Escala normal auditada',
        vigenciaInicio: futureDate.toISOString().slice(0, 10),
        dias: [{ diaSemana: 2, trabalha: true, entradaPrevista: '09:00', saidaPrevista: '18:00', toleranciaMinutos: 0 }],
      })
      .expect(201);
    await expect(prisma.appLog.findFirstOrThrow({
      where: { acao: 'CRIAR_ESCALA_TRABALHO', entidadeId: response.body.id },
    })).resolves.toMatchObject({
      usuarioId: adminAId,
      operatorId: null,
      impersonationSessionId: null,
    });
  });

  it('revokes both normal and impersonated access on logout and rejects replay', async () => {
    const started = await request(app.getHttpServer())
      .post('/api/v1/auth/impersonation/start')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ targetUserId: alvoA.id, restauranteId: restauranteA })
      .expect(201);
    const impersonationToken = started.body.accessToken;
    const session = await prisma.impersonationSession.findFirstOrThrow({
      where: { targetUserId: alvoA.id, endedAt: null },
    });

    await request(app.getHttpServer()).post('/api/v1/auth/logout')
      .set('Authorization', `Bearer ${impersonationToken}`)
      .expect(204);
    await request(app.getHttpServer()).get('/api/v1/auth/profile')
      .set('Authorization', `Bearer ${impersonationToken}`)
      .expect(401);
    await expect(prisma.impersonationSession.findUniqueOrThrow({ where: { id: session.id } }))
      .resolves.toMatchObject({ endedAt: expect.any(Date), revokedAt: expect.any(Date) });
    await expect(prisma.appLog.count({ where: { acao: 'IMPERSONATION_ENDED', entidadeId: session.id } })).resolves.toBe(1);

    await request(app.getHttpServer()).post('/api/v1/auth/logout')
      .set('Authorization', `Bearer ${adminAToken}`)
      .expect(204);
    await authService.logout(session.id, session.operatorId);
    await expect(prisma.appLog.count({ where: { acao: 'IMPERSONATION_ENDED', entidadeId: session.id } })).resolves.toBe(1);
    await request(app.getHttpServer()).get('/api/v1/auth/profile')
      .set('Authorization', `Bearer ${adminAToken}`)
      .expect(401);
    adminAToken = (await login('admin.a@e2e.local')).body.accessToken;
    superAdminToken = (await login('super@e2e.local')).body.accessToken;
  });

  it('rejects an impersonation token after its persisted session expires', async () => {
    const started = await request(app.getHttpServer())
      .post('/api/v1/auth/impersonation/start')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ targetUserId: alvoA.id, restauranteId: restauranteA })
      .expect(201);
    const session = await prisma.impersonationSession.findFirstOrThrow({
      where: { targetUserId: alvoA.id, endedAt: null }, orderBy: { id: 'desc' },
    });
    await prisma.impersonationSession.update({ where: { id: session.id }, data: { expiresAt: new Date(Date.now() - 1) } });
    await request(app.getHttpServer()).get('/api/v1/auth/profile')
      .set('Authorization', `Bearer ${started.body.accessToken}`)
      .expect(401);
  });

  it('authenticates case-insensitive email and case-sensitive username identifiers', async () => {
    await login(alvoA.email).expect(201);
    await login(alvoA.username).expect(201);
    const upper = await login(alvoA.email.toUpperCase()).expect(201);
    expect(upper.body.user.id).toBe(alvoA.id);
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
      .set('Authorization', `Bearer ${superAdminToken}`).expect(400).expect(({ body }) => expect(body.message).toBe('Restaurante inválido'));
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
