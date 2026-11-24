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

d('supplier portal #120 (HTTP + PostgreSQL real)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  let tokenA: string, supplierA: number, fornecedorA: number, restaurantA: number, restaurantB: number, itemA: number, itemA2: number, itemB: number;
  const http = () => request(app.getHttpServer());
  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    process.env.JWT_SECRET = 'issue120-secret';
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestApplication();
    app.setGlobalPrefix('api');
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.init();
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
    const n = Date.now();
    const [restaurantARecord, restaurantBRecord] = await Promise.all([prisma.restaurante.create({ data: { nome: `A${n}` } }), prisma.restaurante.create({ data: { nome: `B${n}` } })]);
    restaurantA = restaurantARecord.id;
    restaurantB = restaurantBRecord.id;
    const [fornecedorARecord, fornecedorA2, fornecedorB] = await Promise.all([
      prisma.fornecedor.create({ data: { nome: 'Fornecedor A', nomeNormalizado: `a${n}`, restauranteId: restaurantA } }),
      prisma.fornecedor.create({ data: { nome: 'Fornecedor A2', nomeNormalizado: `a2${n}`, restauranteId: restaurantA } }),
      prisma.fornecedor.create({ data: { nome: 'Fornecedor B', nomeNormalizado: `b${n}`, restauranteId: restaurantBRecord.id } }),
    ]);
    fornecedorA = fornecedorARecord.id;
    const senha = await bcrypt.hash('password123', 4);
    const supplier = await prisma.usuario.create({ data: { nome: 'Supplier A', email: `supplier${n}@x.test`, senha, role: 'SUPPLIER', aprovado: true, restauranteId: restaurantA } });
    supplierA = supplier.id;
    const convite = await prisma.fornecedorConvite.create({ data: { token: crypto.randomUUID(), email: supplier.email, fornecedorId: fornecedorA, restauranteId: restaurantA, criadoPorId: supplier.id, expiraEm: new Date(Date.now() + 86_400_000) } });
    await prisma.fornecedorAcesso.create({ data: { usuarioId: supplier.id, fornecedorId: fornecedorA, restauranteId: restaurantA, conviteId: convite.id, status: 'APROVADO', aprovadoPorId: supplier.id, aprovadoEm: new Date() } });
    [itemA, itemA2, itemB] = (await Promise.all([
      prisma.item.create({ data: { nome: 'Item A', unidadeMedida: 'kg', restauranteId: restaurantA, fornecedorId: fornecedorA, precoAtual: 10 } }),
      prisma.item.create({ data: { nome: 'Item A2', unidadeMedida: 'kg', restauranteId: restaurantA, fornecedorId: fornecedorA2.id, precoAtual: 20 } }),
      prisma.item.create({ data: { nome: 'Item B', unidadeMedida: 'kg', restauranteId: restaurantB, fornecedorId: fornecedorB.id, precoAtual: 30 } }),
    ])).map((item) => item.id);
    tokenA = jwt.sign({ sub: supplier.id, email: supplier.email, role: 'SUPPLIER', restauranteId: restaurantA });
  });

  afterAll(async () => {
    if (prisma) await prisma.$executeRaw`TRUNCATE TABLE "historico_precos_item", "itens", "fornecedor_acessos", "fornecedor_convites", "fornecedores", "usuarios", "restaurantes" RESTART IDENTITY CASCADE`;
    await app?.close();
  });

  it('limits profile, catalog, history and mutations to linked supplier A', async () => {
    await http().get('/api/v1/supplier/profile').set(auth(tokenA)).expect(200).expect(({ body }) => expect(body.fornecedor.nome).toBe('Fornecedor A'));
    await http().get('/api/v1/supplier/catalog').set(auth(tokenA)).expect(200).expect(({ body }) => expect(body.map((item: { id: number }) => item.id)).toEqual([itemA]));
    await http().put(`/api/v1/supplier/catalog/${itemA}`).set(auth(tokenA)).send({ precoAtual: 12 }).expect(200);
    await http().get(`/api/v1/supplier/catalog/${itemA}/price-history`).set(auth(tokenA)).expect(200).expect(({ body }) => expect(body).toHaveLength(1));
    await http().get(`/api/v1/supplier/catalog/${itemA2}/price-history`).set(auth(tokenA)).expect(404);
    await http().put(`/api/v1/supplier/catalog/${itemB}`).set(auth(tokenA)).send({ precoAtual: 31 }).expect(404);
  });

  it('blocks a supplier whose fornecedor is linked to another tenant', async () => {
    await prisma.fornecedor.update({ where: { id: fornecedorA }, data: { restauranteId: restaurantB } });
    await http().get('/api/v1/supplier/catalog').set(auth(tokenA)).expect(401);
    await prisma.fornecedor.update({ where: { id: fornecedorA }, data: { restauranteId: restaurantA } });
  });

  it('blocks pending and revoked supplier sessions with 401', async () => {
    await prisma.fornecedorAcesso.updateMany({ where: { usuarioId: supplierA }, data: { status: 'PENDENTE' } });
    const pending = await http().get('/api/v1/supplier/catalog').set(auth(tokenA));
    expect(pending.status).toBe(401);
    await prisma.fornecedorAcesso.updateMany({ where: { usuarioId: supplierA }, data: { status: 'REVOGADO' } });
    const revoked = await http().get('/api/v1/supplier/catalog').set(auth(tokenA));
    expect(revoked.status).toBe(401);
  });
});
