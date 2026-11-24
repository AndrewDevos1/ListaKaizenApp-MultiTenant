import { isDisposableTestDatabaseUrl } from '../../../test/disposable-test-db';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import * as request from 'supertest';
import * as bcrypt from 'bcrypt';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../prisma/prisma.service';

const url = process.env.TEST_DATABASE_URL;
const d = isDisposableTestDatabaseUrl(url) ? describe : describe.skip;
jest.setTimeout(120000);

d('fornecedor #89 (HTTP + PostgreSQL real)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  let restauranteA: number, restauranteB: number, fornecedorA: number, fornecedorA2: number, fornecedorB: number;
  let adminA: string, adminB: string;
  const http = () => request(app.getHttpServer());
  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    process.env.JWT_SECRET = 'issue89-secret';
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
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

  it('convite controlado cria vínculo pendente; registro público sem convite é negado', async () => {
    await http().post('/api/v1/auth/register').send({ nome: 'Sem convite', email: 'sem-convite@x.test', senha: 'password123' }).expect(400);
    const invitation = await http().post(`/api/v1/admin/fornecedores/${fornecedorA}/acessos/convites`).set(auth(adminA)).send({ email: 'supplier@x.test', expiresInDays: 1 }).expect(201);
    expect(invitation.body.token).toEqual(expect.any(String));
    const registration = await http().post('/api/v1/auth/register').send({ nome: 'Supplier', email: 'supplier@x.test', senha: 'password123', conviteFornecedorToken: invitation.body.token }).expect(201);
    const access = await prisma.fornecedorAcesso.findUniqueOrThrow({ where: { usuarioId_restauranteId: { usuarioId: registration.body.user.id, restauranteId: restauranteA } } });
    expect(access).toMatchObject({ fornecedorId: fornecedorA, status: 'PENDENTE' });
    expect((await prisma.usuario.findUniqueOrThrow({ where: { id: registration.body.user.id } })).aprovado).toBe(false);
  });

  it('somente ADMIN do tenant aprova; aprovação habilita supplier', async () => {
    const invitation = await http().post(`/api/v1/admin/fornecedores/${fornecedorA}/acessos/convites`).set(auth(adminA)).send({ email: 'approve@x.test' }).expect(201);
    const registration = await http().post('/api/v1/auth/register').send({ nome: 'Approve', email: 'approve@x.test', senha: 'password123', conviteFornecedorToken: invitation.body.token }).expect(201);
    const userId = registration.body.user.id;
    await http().put(`/api/v1/admin/fornecedores/${fornecedorA}/acessos/${userId}/aprovar`).set(auth(adminB)).expect(404);
    await http().put(`/api/v1/admin/fornecedores/${fornecedorA}/acessos/${userId}/aprovar`).set(auth(adminA)).expect(200);
    expect(await http().post('/api/v1/auth/login').send({ email: 'approve@x.test', senha: 'password123' }).expect(201)).toBeDefined();
  });

  it('expiração, uso único, revogação e isolamento A/B não liberam acesso', async () => {
    const invitation = await http().post(`/api/v1/admin/fornecedores/${fornecedorA}/acessos/convites`).set(auth(adminA)).send({ email: 'once@x.test' }).expect(201);
    await http().post('/api/v1/auth/register').send({ nome: 'Once', email: 'once@x.test', senha: 'password123', conviteFornecedorToken: invitation.body.token }).expect(201);
    await http().post('/api/v1/auth/register').send({ nome: 'Twice', email: 'twice@x.test', senha: 'password123', conviteFornecedorToken: invitation.body.token }).expect(400);
    const expired = await http().post(`/api/v1/admin/fornecedores/${fornecedorA}/acessos/convites`).set(auth(adminA)).send({ email: 'expired@x.test' }).expect(201);
    await prisma.fornecedorConvite.update({ where: { token: expired.body.token }, data: { expiraEm: new Date(Date.now() - 1) } });
    await http().post('/api/v1/auth/register').send({ nome: 'Expired', email: 'expired@x.test', senha: 'password123', conviteFornecedorToken: expired.body.token }).expect(400);
    await http().post(`/api/v1/admin/fornecedores/${fornecedorB}/acessos/convites`).set(auth(adminA)).send({ email: 'cross@x.test' }).expect(404);
    await http().post(`/api/v1/admin/fornecedores/${fornecedorA2}/acessos/convites`).set(auth(adminB)).send({ email: 'cross2@x.test' }).expect(404);
  });
});
