import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import { randomBytes, randomUUID } from 'crypto';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../prisma/prisma.service';
import { isDisposableTestDatabaseUrl } from '../../../test/disposable-test-db';

const url = process.env.TEST_DATABASE_URL;
const d = isDisposableTestDatabaseUrl(url) ? describe : describe.skip;
jest.setTimeout(120000);
d('delegação de leitura de fornecedores #248', () => {
  let app: INestApplication, db: PrismaService, jwt: JwtService;
  let a: number, b: number, fA: number, fB: number, actor: number, cargo: number;
  let collaborator: string, admin: string;
  const base = '/api/v1/admin/fornecedores';
  const get = (token: string, path = '') => request(app.getHttpServer()).get(base + path).set('Authorization', `Bearer ${token}`);
  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    process.env.JWT_SECRET = randomBytes(32).toString('hex');
    const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = mod.createNestApplication();
    app.setGlobalPrefix('api');
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.init();
    db = app.get(PrismaService);
    jwt = app.get(JwtService);
    const suffix = randomUUID();
    a = (await db.restaurante.create({ data: { nome: `fornecedor-248-a-${suffix}` } })).id;
    b = (await db.restaurante.create({ data: { nome: `fornecedor-248-b-${suffix}` } })).id;
    actor = (await db.usuario.create({ data: { nome: 'gerente', email: `gerente-${suffix}@test.invalid`, senha: 'x', role: 'COLLABORATOR', ativo: true, aprovado: true, restauranteId: a } })).id;
    const aid = (await db.usuario.create({ data: { nome: 'admin', email: `admin-${suffix}@test.invalid`, senha: 'x', role: 'ADMIN', ativo: true, aprovado: true, restauranteId: a } })).id;
    collaborator = jwt.sign({ sub: actor, role: 'COLLABORATOR', restauranteId: a });
    admin = jwt.sign({ sub: aid, role: 'ADMIN', restauranteId: a });
    fA = (await db.fornecedor.create({ data: { nome: `A-${suffix}`, nomeNormalizado: `a-${suffix}`, restauranteId: a } })).id;
    fB = (await db.fornecedor.create({ data: { nome: `B-${suffix}`, nomeNormalizado: `b-${suffix}`, restauranteId: b } })).id;
    cargo = (await db.cargo.create({ data: { nome: `compras-${suffix}`, restauranteId: a } })).id;
  });
  afterAll(async () => { await app?.close(); });

  it('sem concessão colaborador não consulta fornecedores', async () => {
    await get(collaborator).expect(403);
    await get(collaborator, `/${fA}`).expect(403);
  });
  it('concessão explícita libera leitura apenas no próprio tenant; outras operações fechadas', async () => {
    await db.cargoConcessao.create({ data: { cargoId: cargo, restauranteId: a, acao: 'FORNECEDOR_LER', escopo: 'TODOS' } });
    await db.usuario.update({ where: { id: actor }, data: { cargoId: cargo } });
    expect((await get(collaborator).expect(200)).body.map((f: { id: number }) => f.id)).toContain(fA);
    expect((await get(collaborator, `/${fA}`).expect(200)).body.id).toBe(fA);
    await get(collaborator, `/${fB}`).expect(404);
    await get(collaborator, `?restauranteId=${b}`).expect(403);
    await get(collaborator, '/exportar-csv').expect(403);
    await get(collaborator, '/listas-disponiveis').expect(403);
    for (const [method, path, body] of [
      ['post', base, { nome: 'negado' }],
      ['put', `${base}/${fA}`, { nome: 'negado' }],
      ['delete', `${base}/${fA}`, {}],
      ['post', `${base}/importacao/preview`, { conteudo: 'x' }],
      ['post', `${base}/importacao/confirmar`, { token: randomUUID() }],
      ['post', `${base}/${fA}/acessos/convites`, { email: 'x@test.invalid' }],
      ['put', `${base}/${fA}/acessos/1/aprovar`, {}],
      ['put', `${base}/${fA}/acessos/1/revogar`, {}],
      ['put', `${base}/${fA}/acessos/convites/1/revogar`, {}],
    ] as const) {
      await request(app.getHttpServer())[method](path).set('Authorization', `Bearer ${collaborator}`).send(body).expect(403);
    }
    expect((await db.fornecedor.findUniqueOrThrow({ where: { id: fA } })).ativo).toBe(true);
    expect(await db.fornecedor.count({ where: { restauranteId: a, nome: 'negado' } })).toBe(0);
  });
  it('escopo SETOR não libera consulta global de fornecedores', async () => {
    await db.cargoConcessao.deleteMany({ where: { cargoId: cargo } });
    await db.cargoConcessao.create({ data: { cargoId: cargo, restauranteId: a, acao: 'FORNECEDOR_LER', escopo: 'SETOR', alvoId: 1 } });
    await get(collaborator).expect(403);
    await get(collaborator, `/${fA}`).expect(403);
    await db.cargoConcessao.deleteMany({ where: { cargoId: cargo } });
    await db.cargoConcessao.create({ data: { cargoId: cargo, restauranteId: a, acao: 'FORNECEDOR_LER', escopo: 'TODOS' } });
  });
  it('revogação concorrente não conclui entre autorização e leitura de detalhes', async () => {
    await db.usuario.update({ where: { id: actor }, data: { cargoId: cargo } });
    await db.cargoConcessao.deleteMany({ where: { cargoId: cargo } });
    await db.cargoConcessao.create({ data: { cargoId: cargo, restauranteId: a, acao: 'FORNECEDOR_LER', escopo: 'TODOS' } });
    let release!: () => void, deleted!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const ready = new Promise<void>((resolve) => { deleted = resolve; });
    const revoke = db.$transaction(async (tx) => {
      await tx.cargoConcessao.deleteMany({ where: { cargoId: cargo } });
      deleted();
      await gate;
    }, { timeout: 10000 });
    try {
      await ready;
      let settled = false;
      const read = new Promise<request.Response>((resolve, reject) => {
        get(collaborator, `/${fA}`).end((err, res) => err ? reject(err) : resolve(res));
      }).then((res) => { settled = true; return res; });
      await db.$executeRaw`SELECT pg_sleep(0.2)`;
      expect(settled).toBe(false);
      release();
      await revoke;
      expect((await read).status).toBe(403);
      await db.cargoConcessao.create({ data: { cargoId: cargo, restauranteId: a, acao: 'FORNECEDOR_LER', escopo: 'TODOS' } });
    } finally {
      release();
      await revoke;
    }
  });
  it('revogação de cargo e concessão invalidam sessão existente', async () => {
    await db.cargo.update({ where: { id: cargo }, data: { ativo: false } });
    await get(collaborator).expect(403);
    await db.cargo.update({ where: { id: cargo }, data: { ativo: true } });
    await get(collaborator).expect(200);
    await db.cargoConcessao.deleteMany({ where: { cargoId: cargo } });
    await get(collaborator).expect(403);
    await get(admin).expect(200);
  });
});
