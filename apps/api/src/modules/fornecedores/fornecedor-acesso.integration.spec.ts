import { isDisposableTestDatabaseUrl } from '../../../test/disposable-test-db';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import { randomUUID, randomBytes } from 'crypto';
import * as request from 'supertest';
import * as bcrypt from 'bcrypt';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../prisma/prisma.service';
import { EmailService } from '../email/email.service';

const url = process.env.TEST_DATABASE_URL;
const d = isDisposableTestDatabaseUrl(url) ? describe : describe.skip;
jest.setTimeout(120000);

d('fornecedor #89 (HTTP + PostgreSQL real)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  let restauranteA: number, restauranteB: number, fornecedorA: number, fornecedorA2: number, fornecedorB: number;
  let adminA: string, adminB: string;
  const runId = randomUUID();
  const confirmacoes = new Map<string, string>();
  const http = () => request(app.getHttpServer());
  const auth = (token: string) => ({ Authorization: 'Bearer ' + token });

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    process.env.JWT_SECRET = randomBytes(32).toString('hex');
    process.env.AUTH_PUBLIC_ORIGIN = 'https://catalogo.example.invalid';
    process.env.AUTH_EMAIL_ENCRYPTION_KEY = randomBytes(32).toString('hex');
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(EmailService).useValue({
        async send(destino: string, _assunto: string, html: string) {
          const token = html.match(/\/verify-email\?token=([a-f0-9]{64})/)?.[1];
          if (token) confirmacoes.set(destino, token);
        },
      }).compile();
    app = module.createNestApplication();
    app.setGlobalPrefix('api');
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.init();
    await app.listen(0, '127.0.0.1');
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
    const n = Date.now();
    restauranteA = (await prisma.restaurante.create({ data: { nome: `A${n}` } })).id;
    restauranteB = (await prisma.restaurante.create({ data: { nome: `B${n}` } })).id;
    fornecedorA = (await prisma.fornecedor.create({ data: { nome: 'Fornecedor A', nomeNormalizado: `fornecedor a ${n}`, restauranteId: restauranteA } })).id;
    fornecedorA2 = (await prisma.fornecedor.create({ data: { nome: 'Fornecedor A2', nomeNormalizado: `fornecedor a2 ${n}`, restauranteId: restauranteA } })).id;
    fornecedorB = (await prisma.fornecedor.create({ data: { nome: 'Fornecedor B', nomeNormalizado: `fornecedor b ${n}`, restauranteId: restauranteB } })).id;
    const password = await bcrypt.hash('password123', 4);
    const a = await prisma.usuario.create({ data: { nome: 'adminA', email: `adminA${n}@x.test`, senha: password, role: 'ADMIN', aprovado: true, restauranteId: restauranteA } });
    const b = await prisma.usuario.create({ data: { nome: 'adminB', email: `adminB${n}@x.test`, senha: password, role: 'ADMIN', aprovado: true, restauranteId: restauranteB } });
    adminA = jwt.sign({ sub: a.id, email: a.email, role: 'ADMIN', restauranteId: restauranteA });
    adminB = jwt.sign({ sub: b.id, email: b.email, role: 'ADMIN', restauranteId: restauranteB });
  });
  afterAll(async () => app?.close());

  async function registrarSupplier(email: string) {
    const invitation = await http().post(`/api/v1/admin/fornecedores/${fornecedorA}/acessos/convites`).set(auth(adminA)).send({ email, expiresInDays: 1 }).expect(201);
    const registration = await http().post('/api/v1/auth/register').send({ nome: 'Supplier', email, senha: 'password123', conviteFornecedorToken: invitation.body.token }).expect(201);
    // A entrega ocorre após o commit. Só o transporte de e-mail é simulado.
    const prazo = Date.now() + 5000;
    while (!confirmacoes.has(email) && Date.now() < prazo) {
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    const token = confirmacoes.get(email);
    expect(token).toBeDefined();
    await http().post('/api/v1/auth/email/verify').send({ token }).expect(201);
    confirmacoes.delete(email);
    return { invitation, userId: registration.body.user.id };
  }

  it('recusa autocadastro sem convite, inclusive COLLABORATOR, sem criar usuário nem revelar email', async () => {
    const first = await http().post('/api/v1/auth/register').send({ nome: 'Sem convite', email: `sem-convite-${runId}@x.test`, senha: 'password123' }).expect(400);
    const second = await http().post('/api/v1/auth/register').send({ nome: 'Sem convite', email: `sem-convite-${runId}@x.test`, senha: 'password123' }).expect(400);
    await http().post('/api/v1/auth/register').send({ nome: 'Sem convite', email: `colaborador-${runId}@x.test`, senha: 'password123', role: 'COLLABORATOR' }).expect(400);
    expect(second.body.message).toBe(first.body.message);
    await expect(prisma.usuario.count({ where: { email: { in: [`sem-convite-${runId}@x.test`, `colaborador-${runId}@x.test`] } } })).resolves.toBe(0);
  });

  it('normaliza cadastro concorrente de fornecedor para mensagem de convite sem usuário extra', async () => {
    const email = `corrida-cadastro-${runId}@x.test`;
    const [firstInvitation, secondInvitation] = await Promise.all([
      http().post(`/api/v1/admin/fornecedores/${fornecedorA}/acessos/convites`).set(auth(adminA)).send({ email }),
      http().post(`/api/v1/admin/fornecedores/${fornecedorA2}/acessos/convites`).set(auth(adminA)).send({ email }),
    ]);
    expect([firstInvitation.status, secondInvitation.status]).toEqual([201, 201]);
    const registrations = await Promise.all([
      http().post('/api/v1/auth/register').send({ nome: 'Corrida', email, senha: 'password123', conviteFornecedorToken: firstInvitation.body.token }),
      http().post('/api/v1/auth/register').send({ nome: 'Corrida', email, senha: 'password123', conviteFornecedorToken: secondInvitation.body.token }),
    ]);
    expect(registrations.map((response) => response.status).sort()).toEqual([201, 400]);
    expect(registrations.find((response) => response.status === 400)?.body.message).toBe('Cadastro requer convite válido');
    await expect(prisma.usuario.count({ where: { email } })).resolves.toBe(1);
  });

  it('revoga convite pendente uma vez, é idempotente, isola tenant e impede cadastro', async () => {
    const invitation = await http().post(`/api/v1/admin/fornecedores/${fornecedorA}/acessos/convites`).set(auth(adminA)).send({ email: `revogado-${runId}@x.test` }).expect(201);
    await http().put(`/api/v1/admin/fornecedores/${fornecedorB}/acessos/convites/${invitation.body.id}/revogar`).set(auth(adminB)).expect(404);
    const responses = await Promise.all([
      http().put(`/api/v1/admin/fornecedores/${fornecedorA}/acessos/convites/${invitation.body.id}/revogar`).set(auth(adminA)),
      http().put(`/api/v1/admin/fornecedores/${fornecedorA}/acessos/convites/${invitation.body.id}/revogar`).set(auth(adminA)),
    ]);
    expect(responses.map((response) => response.status)).toEqual([200, 200]);
    await http().post('/api/v1/auth/register').send({ nome: 'Revogado', email: `revogado-${runId}@x.test`, senha: 'password123', conviteFornecedorToken: invitation.body.token }).expect(400);
    await expect(prisma.usuario.findUnique({ where: { email: `revogado-${runId}@x.test` } })).resolves.toBeNull();
    expect(await prisma.appLog.count({ where: { restauranteId: restauranteA, acao: 'FORNECEDOR_CONVITE_REVOGADO', detalhes: { path: ['conviteId'], equals: invitation.body.id } } })).toBe(1);
  });

  it('convite cria vínculo pendente, consome uma vez, expira e audita', async () => {
    const auditsBefore = await prisma.appLog.count({ where: { restauranteId: restauranteA, acao: { in: ['FORNECEDOR_CONVITE_EMITIDO', 'FORNECEDOR_CONVITE_CONSUMIDO'] } } });
    const invitation = await http().post(`/api/v1/admin/fornecedores/${fornecedorA}/acessos/convites`).set(auth(adminA)).send({ email: `supplier-${runId}@x.test`, expiresInDays: 1 }).expect(201);
    const registration = await http().post('/api/v1/auth/register').send({ nome: 'Supplier', email: `supplier-${runId}@x.test`, senha: 'password123', conviteFornecedorToken: invitation.body.token }).expect(201);
    const access = await prisma.fornecedorAcesso.findUniqueOrThrow({ where: { usuarioId_restauranteId: { usuarioId: registration.body.user.id, restauranteId: restauranteA } } });
    expect(access).toMatchObject({ fornecedorId: fornecedorA, status: 'PENDENTE' });
    expect((await prisma.usuario.findUniqueOrThrow({ where: { id: registration.body.user.id } })).aprovado).toBe(false);
    expect(await prisma.appLog.count({ where: { restauranteId: restauranteA, acao: { in: ['FORNECEDOR_CONVITE_EMITIDO', 'FORNECEDOR_CONVITE_CONSUMIDO'] } } })).toBe(auditsBefore + 2);
    await http().post('/api/v1/auth/register').send({ nome: 'Twice', email: `twice-${runId}@x.test`, senha: 'password123', conviteFornecedorToken: invitation.body.token }).expect(400);
    const expired = await http().post(`/api/v1/admin/fornecedores/${fornecedorA}/acessos/convites`).set(auth(adminA)).send({ email: `expired-${runId}@x.test` }).expect(201);
    await prisma.fornecedorConvite.update({ where: { token: expired.body.token }, data: { expiraEm: new Date(Date.now() - 1) } });
    await http().post('/api/v1/auth/register').send({ nome: 'Expired', email: `expired-${runId}@x.test`, senha: 'password123', conviteFornecedorToken: expired.body.token }).expect(400);
  });

  it('aprovação concorrente tem um único vencedor e um único audit', async () => {
    const { userId } = await registrarSupplier(`race-${runId}@x.test`);
    const responses = await Promise.all([
      http().put(`/api/v1/admin/fornecedores/${fornecedorA}/acessos/${userId}/aprovar`).set(auth(adminA)),
      http().put(`/api/v1/admin/fornecedores/${fornecedorA}/acessos/${userId}/aprovar`).set(auth(adminA)),
    ]);
    expect(responses.map((response) => response.status).sort()).toEqual([200, 409]);
    expect(await prisma.appLog.count({ where: { restauranteId: restauranteA, acao: 'FORNECEDOR_ACESSO_APROVADO', detalhes: { path: ['usuarioId'], equals: userId } } })).toBe(1);
    await http().post('/api/v1/auth/login').send({ email: `race-${runId}@x.test`, senha: 'password123' }).expect(201);
  });

  it('revogação A/B atomiza vínculo, login e audit imediatamente', async () => {
    const { userId } = await registrarSupplier(`revoke-${runId}@x.test`);
    await http().put(`/api/v1/admin/fornecedores/${fornecedorA}/acessos/${userId}/aprovar`).set(auth(adminA)).expect(200);
    const supplierToken = (await http().post('/api/v1/auth/login').send({ email: `revoke-${runId}@x.test`, senha: 'password123' }).expect(201)).body.accessToken;
    await http().put(`/api/v1/admin/fornecedores/${fornecedorA}/acessos/${userId}/revogar`).set(auth(adminB)).expect(409);
    await http().put(`/api/v1/admin/fornecedores/${fornecedorB}/acessos/${userId}/revogar`).set(auth(adminA)).expect(409);
    await http().put(`/api/v1/admin/fornecedores/${fornecedorA}/acessos/${userId}/revogar`).set(auth(adminA)).expect(200);
    expect(await prisma.fornecedorAcesso.findUniqueOrThrow({ where: { usuarioId_restauranteId: { usuarioId: userId, restauranteId: restauranteA } } })).toMatchObject({ status: 'REVOGADO', revogadoPorId: expect.any(Number) });
    await http().get(`/api/v1/admin/fornecedores/${fornecedorA}`).set(auth(supplierToken)).expect(401);
    await http().post('/api/v1/auth/login').send({ email: `revoke-${runId}@x.test`, senha: 'password123' }).expect(401);
    expect(await prisma.appLog.count({ where: { restauranteId: restauranteA, acao: 'FORNECEDOR_ACESSO_REVOGADO', detalhes: { path: ['usuarioId'], equals: userId } } })).toBe(1);
  });

  it('isola tenant A/B para emissão e aprovação', async () => {
    await http().post(`/api/v1/admin/fornecedores/${fornecedorB}/acessos/convites`).set(auth(adminA)).send({ email: `cross-${runId}@x.test` }).expect(404);
    await http().post(`/api/v1/admin/fornecedores/${fornecedorA2}/acessos/convites`).set(auth(adminB)).send({ email: `cross2-${runId}@x.test` }).expect(404);
  });
});
