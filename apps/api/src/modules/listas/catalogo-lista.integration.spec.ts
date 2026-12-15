import { isDisposableTestDatabaseUrl } from '../../../test/disposable-test-db';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import { randomBytes, randomUUID } from 'crypto';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../prisma/prisma.service';

const url = process.env.TEST_DATABASE_URL;
const d = isDisposableTestDatabaseUrl(url) ? describe : describe.skip;
jest.setTimeout(120000);

d('Catálogo unificado em listas — HTTP + PostgreSQL descartável', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let restaurante: number, outro: number, fornecedorA: number, fornecedorB: number;
  let token: string, tokenColaborador: string, itemA: number, itemB: number, itemOutro: number, itemInativo: number;
  const auth = () => ({ Authorization: 'Bearer ' + token });
  const base = '/api/v1/items/catalogo-listas';
  const criar = (nome: string, itens: { itemId: number; quantidadeMinima: number }[], chaveIdempotencia = randomUUID()) =>
    request(app.getHttpServer()).post('/api/v1/listas/com-catalogo').set(auth()).send({ nome, itens, chaveIdempotencia });

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    process.env.JWT_SECRET = randomBytes(32).toString('hex');
    process.env.INTERVALO_LEMBRETE_ENABLED = 'false';
    const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = mod.createNestApplication();
    app.setGlobalPrefix('api');
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.init();
    await app.listen(0, '127.0.0.1');
    prisma = app.get(PrismaService);
    const jwt = app.get(JwtService);
    const uid = randomUUID();
    restaurante = (await prisma.restaurante.create({ data: { nome: 'Catálogo A ' + uid, moduloFuncionarios: false, moduloCatalogoFornecedor: true } })).id;
    outro = (await prisma.restaurante.create({ data: { nome: 'Catálogo B ' + uid, moduloCatalogoFornecedor: true } })).id;
    const admin = await prisma.usuario.create({ data: { nome: 'Admin', email: uid + '@example.test', senha: 'x', role: 'ADMIN', aprovado: true, restauranteId: restaurante } });
    const colab = await prisma.usuario.create({ data: { nome: 'Colab', email: uid + '-colab@example.test', senha: 'x', role: 'COLLABORATOR', aprovado: true, restauranteId: restaurante } });
    token = jwt.sign({ sub: admin.id, email: admin.email, role: 'ADMIN', restauranteId: restaurante });
    tokenColaborador = jwt.sign({ sub: colab.id, email: colab.email, role: 'COLLABORATOR', restauranteId: restaurante });
    fornecedorA = (await prisma.fornecedor.create({ data: { nome: 'Fornecedor A', nomeNormalizado: 'fornecedor a', restauranteId: restaurante } })).id;
    fornecedorB = (await prisma.fornecedor.create({ data: { nome: 'Fornecedor B', nomeNormalizado: 'fornecedor b', restauranteId: restaurante } })).id;
    const inativo = await prisma.fornecedor.create({ data: { nome: 'Inativo', nomeNormalizado: 'inativo', restauranteId: restaurante, ativo: false } });
    itemA = (await prisma.item.create({ data: { nome: 'LIMAO TAITI', unidadeMedida: 'kg', codigoFornecedor: 'L1', precoAtual: 5, restauranteId: restaurante, fornecedorId: fornecedorA } })).id;
    itemB = (await prisma.item.create({ data: { nome: 'LIMAO TAITI', unidadeMedida: 'KG', codigoFornecedor: 'L1', precoAtual: 0, restauranteId: restaurante, fornecedorId: fornecedorB } })).id;
    itemOutro = (await prisma.item.create({ data: { nome: 'Limão Outro Tenant', unidadeMedida: 'kg', restauranteId: outro } })).id;
    itemInativo = (await prisma.item.create({ data: { nome: 'Limão inativo', unidadeMedida: 'kg', restauranteId: restaurante, ativo: false } })).id;
    await prisma.item.createMany({ data: [
      { nome: 'Limão Siciliano', unidadeMedida: 'un', restauranteId: restaurante },
      { nome: 'Abacaxi', unidadeMedida: 'un', restauranteId: restaurante },
      { nome: 'Limão fornecedor inativo', unidadeMedida: 'un', restauranteId: restaurante, fornecedorId: inativo.id },
    ] });
  });
  afterAll(async () => { await app?.close(); });

  it('retorna os mesmos IDs sem/com acento, sem vazamento ou itens irrelevantes', async () => {
    const a = await request(app.getHttpServer()).get(base).query({ q: 'limao' }).set(auth()).expect(200);
    const b = await request(app.getHttpServer()).get(base).query({ q: 'LIMÃO' }).set(auth()).expect(200);
    expect(a.body.items.map((x: any) => x.id)).toEqual(b.body.items.map((x: any) => x.id));
    expect(a.body.total).toBe(3);
    expect(a.body.items.find((x: any) => x.id === itemB)).toMatchObject({ fornecedor: { id: fornecedorB }, precoAtual: 0 });
    const ordenado = await request(app.getHttpServer()).get(base).query({ q: 'limão', unidade: 'kg', ordenar: 'preco-asc' }).set(auth()).expect(200);
    expect(ordenado.body.items.map((x: any) => x.id)).toEqual([itemB, itemA]);
    const filtro = await request(app.getHttpServer()).get(base).query({ q: 'limão', fornecedorId: fornecedorA }).set(auth()).expect(200);
    expect(filtro.body.items.map((x: any) => x.id)).toEqual([itemA]);
    await request(app.getHttpServer()).get(base).set('Authorization', 'Bearer ' + tokenColaborador).expect(403);
  });

  it('encontra produto logo após importação oficial confirmada', async () => {
    const caminho = '/api/v1/admin/fornecedores/' + fornecedorA + '/itens/importacao';
    const preview = await request(app.getHttpServer()).post(caminho + '/preview').set(auth()).send({
      formato: 'csv', conteudo: 'codigo;nome;unidade;preco\nNOVO;Pera importada;kg;7,50\n',
    }).expect(200);
    await request(app.getHttpServer()).post(caminho + '/confirmar').set(auth()).send({ token: preview.body.token }).expect(200);
    const busca = await request(app.getHttpServer()).get(base).query({ q: 'pera importada', fornecedorId: fornecedorA }).set(auth()).expect(200);
    expect(busca.body.items).toHaveLength(1);
    expect(busca.body.items[0]).toMatchObject({ codigoFornecedor: 'NOVO', precoAtual: 7.5, fornecedor: { id: fornecedorA } });
  });

  it('cria lista por ID exato, reenvio idempotente e inclusão sem duplicata', async () => {
    const chave = randomUUID();
    const itens = [{ itemId: itemB, quantidadeMinima: 2.5 }];
    const [a, b] = await Promise.all([
      criar('Lista teste', itens, chave).expect(201),
      criar('Lista teste', itens, chave).expect(201),
    ]);
    expect(b.body.id).toBe(a.body.id);
    const listaId = a.body.id;
    const refs = await prisma.listaItemRef.findMany({ where: { listaId }, include: { item: true } });
    expect(refs).toHaveLength(1);
    expect(refs[0]).toMatchObject({ itemId: itemB, quantidadeMinima: 2.5, item: { fornecedorId: fornecedorB } });
    const adicionar = (items: typeof itens) => request(app.getHttpServer()).post('/api/v1/listas/' + listaId + '/itens-catalogo').set(auth()).send({ itens: items });
    const c = await adicionar([{ itemId: itemA, quantidadeMinima: 1 }, { itemId: itemB, quantidadeMinima: 99 }]).expect(201);
    expect(c.body).toEqual({ adicionados: 1, duplicados: 1 });
    expect((await prisma.listaItemRef.findUnique({ where: { listaId_itemId: { listaId, itemId: itemB } } }))?.quantidadeMinima).toBe(2.5);
    await criar('Mudou', itens, chave).expect(409);
    await adicionar([{ itemId: itemOutro, quantidadeMinima: 0 }]).expect(404);
    await adicionar([{ itemId: itemInativo, quantidadeMinima: 0 }]).expect(404);
    expect(await prisma.listaItemRef.count({ where: { listaId } })).toBe(2);
    const view = await request(app.getHttpServer()).get('/api/v1/listas/' + listaId + '/lista-mae').set(auth()).expect(200);
    expect(view.body.itensRef.find((x: any) => x.itemId === itemB).item.fornecedor.id).toBe(fornecedorB);
  });

  it('rejeita criação inválida sem deixar lista e permite criação vazia', async () => {
    await criar('Invalida', [{ itemId: itemOutro, quantidadeMinima: 0 }]).expect(404);
    expect(await prisma.lista.count({ where: { restauranteId: restaurante, nome: 'Invalida' } })).toBe(0);
    const result = await criar('Vazia', []).expect(201);
    expect(await prisma.listaItemRef.count({ where: { listaId: result.body.id } })).toBe(0);
  });

  it('sem módulos, mantém itens próprios e listas, sem liberar fornecedores por ID', async () => {
    const selecao = [{ itemId: itemA, quantidadeMinima: 3 }];
    const lista = await criar('Anterior', selecao).expect(201);
    await prisma.restaurante.update({ where: { id: restaurante }, data: { moduloCatalogoFornecedor: false } });
    try {
      const busca = await request(app.getHttpServer()).get(base).query({ q: 'limão' }).set(auth()).expect(200);
      expect(busca.body.fornecedores).toEqual([]);
      expect(busca.body.items).toMatchObject([{ nome: 'Limão Siciliano', fornecedor: null }]);
      const itemId = busca.body.items[0].id;
      const nova = await criar('Próprios', [{ itemId, quantidadeMinima: 1 }]).expect(201);
      const ref = await prisma.listaItemRef.findFirstOrThrow({ where: { listaId: nova.body.id } });
      const editado = await request(app.getHttpServer()).put('/api/v1/listas/' + nova.body.id + '/mae-itens/' + ref.id)
        .set(auth()).send({ nome: 'LIMAO TAITI' }).expect(200);
      expect(editado.body.item).toMatchObject({ fornecedorId: null, unidadeMedida: 'un', nome: 'LIMAO TAITI' });
      await criar('Fornecedor indisponível', selecao).expect(404);
      await request(app.getHttpServer()).post('/api/v1/listas/' + nova.body.id + '/itens-catalogo')
        .set(auth()).send({ itens: selecao }).expect(404);
      const mae = await request(app.getHttpServer()).get('/api/v1/listas/' + lista.body.id + '/lista-mae').set(auth()).expect(200);
      expect(mae.body.itensRef).toMatchObject([{ itemId: itemA, quantidadeMinima: 3,
        item: { fornecedor: null, fornecedorId: null, codigoFornecedor: null, precoAtual: null, vinculadoFornecedor: true },
      }]);
    } finally {
      await prisma.restaurante.update({ where: { id: restaurante }, data: { moduloCatalogoFornecedor: true } });
    }
  });
});
