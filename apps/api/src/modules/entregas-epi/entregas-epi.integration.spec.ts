import { isDisposableTestDatabaseUrl } from '../../../test/disposable-test-db';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { mkdtemp, readdir, rm } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';
import { createHash, randomBytes } from 'crypto';
import { TermoPdfService } from './termo-pdf.service';
import { badCrcPngDataUrl, badDeflatePngDataUrl, validPngDataUrl } from './png-fixtures';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../prisma/prisma.service';

// PostgreSQL real descartável (host local, banco _test/_testN). Pulada sem TEST_DATABASE_URL.
const url = process.env.TEST_DATABASE_URL;
const d = isDisposableTestDatabaseUrl(url) ? describe : describe.skip;
jest.setTimeout(120000);

d('entrega física + custódia + aceite eletrônico (HTTP + PostgreSQL real)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  let A: number, B: number;
  const ids: Record<string, number> = {};
  const tk: Record<string, string> = {};
  let seq = 0;
  let storage: string;
  const key = () => `k-${Date.now()}-${++seq}`;
  const auth = (t: string) => ({ Authorization: `Bearer ${t}` });
  const http = () => request(app.getHttpServer());

  async function posicao(restauranteId: number, saldo: number, retornavel = false) {
    const m = await prisma.materialAlmoxarifado.create({ data: { restauranteId, nome: `Mat-${Date.now()}-${++seq}`, categoria: 'EPI', retornavel, valorReferencia: 1 } });
    return prisma.posicaoMaterialAlmoxarifado.create({ data: { restauranteId, materialId: m.id, saldo } });
  }
  async function entrega(posicoes: { id: number; q: number }[], token = tk.adminA) {
    const res = await http().post('/api/v1/admin/entregas-epi').set(auth(token)).send({ funcionarioId: ids.colabA, chaveIdempotencia: key(), itens: posicoes.map((p) => ({ posicaoId: p.id, quantidade: p.q })) }).expect(201);
    return res.body.id as number;
  }
  const fisica = (id: number, k = key(), token = tk.adminA) => http().post(`/api/v1/admin/entregas-epi/${id}/confirmar-entrega-fisica`).set(auth(token)).set('Idempotency-Key', k);
  const criarTermo = async () => {
    const texto = `Termo ${Date.now()}-${++seq}`;
    const res = await http().post('/api/v1/admin/termos-responsabilidade').set(auth(tk.adminA)).send({ versao: `v-${seq}`, texto }).expect(201);
    return { ...res.body, texto };
  };
  const assinaturaPng = validPngDataUrl;
  const aceitarTermo = (id: number, termo: { id: number; hashTermo: string }, body: Record<string, unknown> = {}) => http().post(`/api/v1/collaborator/entregas-epi/${id}/aceitar-termo`).set(auth(tk.colabA)).send({ termoId: termo.id, hashTermo: termo.hashTermo, lido: true, assinatura: assinaturaPng, ...body });
  const recusar = (id: number) => http().post(`/api/v1/collaborator/entregas-epi/${id}/recusar`).set(auth(tk.colabA)).send({ chaveIdempotencia: key(), justificativa: 'não recebi' });
  const cancelar = (id: number) => http().post(`/api/v1/admin/entregas-epi/${id}/cancelar`).set(auth(tk.adminA)).send({ chaveIdempotencia: key() });
  const devolver = (id: number, body: any, token = tk.adminA) => http().post(`/api/v1/admin/custodias-epi/${id}/devolucoes`).set(auth(token)).send(body);
  const ocorrencia = (id: number, body: any, token = tk.adminA) => http().post(`/api/v1/admin/custodias-epi/${id}/ocorrencias`).set(auth(token)).send(body);
  const saldo = async (id: number) => Number((await prisma.posicaoMaterialAlmoxarifado.findUniqueOrThrow({ where: { id } })).saldo);
  const movs = (posicaoId: number) => prisma.movimentoMaterialAlmoxarifado.count({ where: { posicaoId } });
  const tipos = async (id: number) => (await prisma.entregaEpiEvento.findMany({ where: { entregaId: id }, orderBy: { id: 'asc' } })).map((e) => e.tipo);

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    process.env.JWT_SECRET = randomBytes(32).toString('hex');
    storage = await mkdtemp(join(tmpdir(), 'kaizen-termos-'));
    process.env.PRIVATE_DOCUMENT_STORAGE = storage;
    const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = mod.createNestApplication();
    app.setGlobalPrefix('api');
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.init();
    await app.listen(0);
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
    const sfx = Date.now();
    A = (await prisma.restaurante.create({ data: { nome: `EA${sfx}` } })).id;
    B = (await prisma.restaurante.create({ data: { nome: `EB${sfx}` } })).id;
    const mk = async (k: string, role: any, rid: number) => {
      ids[k] = (await prisma.usuario.create({ data: { nome: k, email: `${k}${sfx}@t.io`, senha: 'x', role, aprovado: true, restauranteId: rid } })).id;
      tk[k] = jwt.sign({ sub: ids[k], email: `${k}@t.io`, role, restauranteId: rid });
    };
    await mk('adminA', 'ADMIN', A); await mk('adminB', 'ADMIN', B); await mk('colabA', 'COLLABORATOR', A); await mk('outroColabA', 'COLLABORATOR', A); await mk('superAdmin', 'SUPER_ADMIN' as any, A); await mk('contador', 'CONTADOR' as any, A);
    await prisma.contadorRestaurante.create({ data: { contadorId: ids.contador, restauranteId: A } });
  });
  afterAll(async () => { await app?.close(); await rm(storage, { recursive: true, force: true }); });
  const arquivos = async (dir: string) => readdir(join(storage, dir)).catch(() => [] as string[]);

  it('rota legada aceitar não cria ACEITO sem termo ou PDF', async () => {
    const p = await posicao(A, 4); const id = await entrega([{ id: p.id, q: 1 }]); await fisica(id).expect(201);
    await http().post(`/api/v1/collaborator/entregas-epi/${id}/aceitar`).set(auth(tk.colabA)).send({ chaveIdempotencia: key() }).expect(404);
    expect(await prisma.entregaEpi.findUniqueOrThrow({ where: { id } })).toMatchObject({ statusAceite: 'PENDENTE', status: 'PENDENTE' });
    expect(await prisma.aceiteTermoEpi.count({ where: { entregaId: id } })).toBe(0);
  });

  it('admin EPI lista somente posições EPI ativas do tenant, inclusive SUPER_ADMIN selecionado', async () => {
    const epi = await posicao(A, 3); const other = await posicao(B, 4);
    const categorias = await Promise.all((['UNIFORME', 'FERRAMENTA', 'OUTRO'] as const).map(async (categoria) => {
      const p = await posicao(A, 2);
      await prisma.materialAlmoxarifado.update({ where: { id: p.materialId }, data: { categoria } });
      return p;
    }));
    const idsNaoEpi = categorias.map((p) => p.id);
    const response = await http().get('/api/v1/admin/entregas-epi/materiais').set(auth(tk.adminA)).expect(200);
    expect(response.body.map((x: { id: number }) => x.id)).toContain(epi.id);
    expect(response.body.map((x: { id: number }) => x.id)).not.toEqual(expect.arrayContaining(idsNaoEpi));
    expect(response.body.every((x: { material: { categoria: string } }) => x.material.categoria === 'EPI')).toBe(true);
    expect(response.body.map((x: { id: number }) => x.id)).not.toContain(other.id);
    await http().get('/api/v1/admin/entregas-epi/materiais').set(auth(tk.adminB)).expect(200).expect((r) => expect(r.body.map((x: { id: number }) => x.id)).toContain(other.id));
    await prisma.restaurante.update({ where: { id: A }, data: { moduloAlmoxarifadoEpi: false } });
    try { await http().get('/api/v1/admin/entregas-epi/materiais').set(auth(tk.adminA)).expect(403); } finally { await prisma.restaurante.update({ where: { id: A }, data: { moduloAlmoxarifadoEpi: true } }); }
    await http().get('/api/v1/admin/entregas-epi/materiais').set(auth(tk.superAdmin)).expect(400);
    const selected = await http().get(`/api/v1/admin/entregas-epi/materiais?restauranteId=${A}`).set(auth(tk.superAdmin)).expect(200);
    expect(selected.body.map((x: { id: number }) => x.id)).toContain(epi.id);
    expect(selected.body.map((x: { id: number }) => x.id)).not.toEqual(expect.arrayContaining(idsNaoEpi));
  });

  it('criação rejeita posição cujo material não é EPI', async () => {
    const p = await posicao(A, 3);
    await prisma.materialAlmoxarifado.update({ where: { id: p.materialId }, data: { categoria: 'UNIFORME' } });
    await criarRaw({ funcionarioId: ids.colabA, chaveIdempotencia: key(), itens: [{ posicaoId: p.id, quantidade: 1 }] }).expect(400);
    expect(await prisma.entregaEpi.count({ where: { restauranteId: A, itens: { some: { posicaoId: p.id } } } })).toBe(0);
  });

  it.each([0, -0.01])('constraint SQL rejeita insert direto de material com valor de referência %s', async (valorReferencia: number) => {
    await expect(prisma.$executeRawUnsafe(
      'INSERT INTO materiais_almoxarifado (restaurante_id, nome, categoria, retornavel, valor_referencia, ativo, criado_em, atualizado_em) VALUES ($1, $2, \'EPI\', false, $3, true, NOW(), NOW())',
      A,
      `Valor inválido ${Date.now()}-${++seq}`,
      valorReferencia,
    )).rejects.toThrow();
  });

  it.each([0, -0.01])('criação rejeita material EPI com valor de referência %s sem efeitos', async (valorReferencia: number) => {
    const p = await posicao(A, 3);
    await prisma.$executeRawUnsafe('ALTER TABLE materiais_almoxarifado DROP CONSTRAINT materiais_almoxarifado_valor_referencia_positivo');
    await prisma.$executeRawUnsafe('ALTER TABLE materiais_almoxarifado DROP CONSTRAINT materiais_almoxarifado_valor_referencia_check');
    try {
      await prisma.materialAlmoxarifado.update({ where: { id: p.materialId }, data: { valorReferencia } });
      await criarRaw({ funcionarioId: ids.colabA, chaveIdempotencia: key(), itens: [{ posicaoId: p.id, quantidade: 1 }] }).expect(400);
      expect(await prisma.entregaEpi.count({ where: { restauranteId: A, itens: { some: { posicaoId: p.id } } } })).toBe(0);
      expect(await movs(p.id)).toBe(0);
      expect(await prisma.custodiaEpiItem.count({ where: { materialId: p.materialId } })).toBe(0);
    } finally {
      await prisma.materialAlmoxarifado.update({ where: { id: p.materialId }, data: { valorReferencia: 1 } });
      await prisma.$executeRawUnsafe('ALTER TABLE materiais_almoxarifado ADD CONSTRAINT materiais_almoxarifado_valor_referencia_check CHECK (valor_referencia >= 0)');
      await prisma.$executeRawUnsafe('ALTER TABLE materiais_almoxarifado ADD CONSTRAINT materiais_almoxarifado_valor_referencia_positivo CHECK (valor_referencia > 0)');
    }
  });

  it('entrega física baixa saldo, cria movimento SAIDA, custódia e evento; criação não baixa saldo', async () => {
    const p = await posicao(A, 10, true);
    const id = await entrega([{ id: p.id, q: 3 }]);
    expect(await saldo(p.id)).toBe(10);
    expect(await tipos(id)).toEqual(['CRIADA']);
    const res = await fisica(id).expect(201);
    expect(res.body).toMatchObject({ statusFisico: 'ENTREGUE', entreguePorId: ids.adminA });
    expect(res.body.entregueFisicamenteEm).toBeTruthy();
    expect(await saldo(p.id)).toBe(7);
    const mv = await prisma.movimentoMaterialAlmoxarifado.findFirstOrThrow({ where: { posicaoId: p.id } });
    expect(mv).toMatchObject({ tipo: 'SAIDA', responsavelId: ids.adminA });
    expect(Number(mv.saldoAnterior)).toBe(10); expect(Number(mv.saldoNovo)).toBe(7);
    const [c] = await prisma.custodiaEpiItem.findMany({ where: { entregaId: id } });
    expect(c).toMatchObject({ funcionarioId: ids.colabA, restauranteId: A, retornavel: true });
    expect(Number(c.quantidadeEmPosse)).toBe(3); expect(c.iniciadaEm).toBeInstanceOf(Date);
    expect(await tipos(id)).toEqual(['CRIADA', 'ENTREGA_FISICA_CONFIRMADA']);
  });

  it('saldo insuficiente: 400 sem escrita alguma (rollback entre itens)', async () => {
    const ok = await posicao(A, 5); const curto = await posicao(A, 1);
    const id = await entrega([{ id: ok.id, q: 2 }, { id: curto.id, q: 2 }]);
    await fisica(id).expect(400);
    expect(await saldo(ok.id)).toBe(5); expect(await saldo(curto.id)).toBe(1);
    expect(await movs(ok.id)).toBe(0);
    expect(await prisma.custodiaEpiItem.count({ where: { entregaId: id } })).toBe(0);
    expect(await tipos(id)).toEqual(['CRIADA']);
    expect((await prisma.entregaEpi.findUniqueOrThrow({ where: { id } })).statusFisico).toBe('PREPARADA');
  });

  it('corrida de duas entregas sobre o mesmo saldo: só uma vence, saldo nunca negativo', async () => {
    const p = await posicao(A, 5);
    const e1 = await entrega([{ id: p.id, q: 4 }]); const e2 = await entrega([{ id: p.id, q: 4 }]);
    const r = await Promise.all([fisica(e1), fisica(e2)]);
    expect(r.map((x) => x.status).sort()).toEqual([201, 400]);
    expect(await saldo(p.id)).toBe(1);
    expect(await movs(p.id)).toBe(1);
  });

  it('idempotência: mesma chave repete; chave diferente retorna 409 sem duplicar efeitos', async () => {
    const p = await posicao(A, 10);
    const id = await entrega([{ id: p.id, q: 2 }]);
    const k = key();
    await fisica(id, k).expect(201);
    await fisica(id, k).expect(201);
    await fisica(id, key()).expect(409);
    expect(await saldo(p.id)).toBe(8);
    expect(await movs(p.id)).toBe(1);
    expect(await prisma.custodiaEpiItem.count({ where: { entregaId: id } })).toBe(1);
    expect((await tipos(id)).filter((t) => t === 'ENTREGA_FISICA_CONFIRMADA')).toHaveLength(1);
  });

  it('corrida da mesma chave: uma confirmação efetiva, demais respostas idempotentes', async () => {
    const p = await posicao(A, 10);
    const id = await entrega([{ id: p.id, q: 2 }]);
    const k = key();
    const r = await Promise.all([fisica(id, k), fisica(id, k), fisica(id, k)]);
    expect(r.map((x) => x.status)).toEqual([201, 201, 201]);
    expect(await saldo(p.id)).toBe(8);
    expect(await movs(p.id)).toBe(1);
    expect(await prisma.custodiaEpiItem.count({ where: { entregaId: id } })).toBe(1);
    expect((await tipos(id)).filter((t) => t === 'ENTREGA_FISICA_CONFIRMADA')).toHaveLength(1);
  });

  it('exige Idempotency-Key', async () => {
    const p = await posicao(A, 1); const id = await entrega([{ id: p.id, q: 1 }]);
    await http().post(`/api/v1/admin/entregas-epi/${id}/confirmar-entrega-fisica`).set(auth(tk.adminA)).expect(400);
  });

  it('termo é rota distinta e exige payload completo', async () => {
    const p = await posicao(A, 4);
    const id = await entrega([{ id: p.id, q: 1 }]);
    const termo = await criarTermo();
    await http().post(`/api/v1/collaborator/entregas-epi/${id}/aceitar-termo`).set(auth(tk.colabA)).send({ chaveIdempotencia: key() }).expect(400);
    await aceitarTermo(id, termo).expect(409);
    await fisica(id).expect(201);
    const aceite = await aceitarTermo(id, termo).expect(201);
    expect(aceite.body).toMatchObject({ entregaId: id, termoId: termo.id });
  });

  it('falha entre staging e commit: rollback sem PDF final órfão e staging removido', async () => {
    const p = await posicao(A, 4); const id = await entrega([{ id: p.id, q: 1 }]); await fisica(id).expect(201);
    const termo = await criarTermo();
    const finaisAntes = await arquivos('termos');
    const spy = jest.spyOn(app.get(TermoPdfService), 'promote').mockRejectedValueOnce(new Error('falha antes do commit'));
    try { await aceitarTermo(id, termo).expect(500); } finally { spy.mockRestore(); }
    expect(await prisma.aceiteTermoEpi.count({ where: { entregaId: id } })).toBe(0);
    expect(await prisma.entregaEpi.findUniqueOrThrow({ where: { id } })).toMatchObject({ status: 'PENDENTE', statusAceite: 'PENDENTE' });
    expect(await tipos(id)).toEqual(['CRIADA', 'ENTREGA_FISICA_CONFIRMADA']);
    expect(await arquivos('termos')).toEqual(finaisAntes);
    expect(await arquivos('.staging')).toEqual([]);
  });

  it('corrida P2002 com assinaturas diferentes: um aceite, um PDF final, staging vazio, perdedor 409', async () => {
    const p = await posicao(A, 4); const id = await entrega([{ id: p.id, q: 1 }]); await fisica(id).expect(201);
    const termo = await criarTermo();
    const outraAssinatura = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==';
    const finaisAntes = (await arquivos('termos')).length;
    const rs = await Promise.all([aceitarTermo(id, termo), aceitarTermo(id, termo, { assinatura: outraAssinatura })]);
    expect(rs.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(await prisma.aceiteTermoEpi.count({ where: { entregaId: id } })).toBe(1);
    expect((await arquivos('termos')).length).toBe(finaisAntes + 1);
    expect(await arquivos('.staging')).toEqual([]);
  });

  it('assinatura PNG malformada ou acima de 64 KiB => 400 sem aceite nem arquivos', async () => {
    const p = await posicao(A, 4); const id = await entrega([{ id: p.id, q: 1 }]); await fisica(id).expect(201);
    const termo = await criarTermo();
    const png = Buffer.from('\x89PNG\r\n\x1a\n', 'binary');
    const grande = `data:image/png;base64,${Buffer.concat([png, Buffer.alloc(64 * 1024)]).toString('base64')}`;
    const corrompido = `data:image/png;base64,${Buffer.concat([png, Buffer.from('corrompido')]).toString('base64')}`;
    for (const assinatura of ['data:image/png;base64,@@@', 'data:image/png;base64,AAAA', 'data:image/jpeg;base64,/9j/', 'data:image/svg+xml;base64,PHN2Zy8+', grande, corrompido, badDeflatePngDataUrl, badCrcPngDataUrl]) await aceitarTermo(id, termo, { assinatura }).expect(400);
    expect(await prisma.aceiteTermoEpi.count({ where: { entregaId: id } })).toBe(0);
    expect(await arquivos('.staging')).toEqual([]);
    await http().get('/api/v1/collaborator/entregas-epi').set(auth(tk.colabA)).expect((r) => expect(r.status).toBeLessThan(500)); // processo segue vivo
  });

  it('GET do PDF após reload da aplicação: dono e admin autorizados; outro colaborador e outro tenant negados', async () => {
    const p = await posicao(A, 4); const id = await entrega([{ id: p.id, q: 1 }]); await fisica(id).expect(201);
    const termo = await criarTermo();
    const aceite = (await aceitarTermo(id, termo).expect(201)).body;
    const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
    const novo = mod.createNestApplication(); novo.setGlobalPrefix('api'); await novo.init();
    try {
      const get = (rota: string, token: string) => request(novo.getHttpServer()).get(`/api/v1/${rota}/termos-responsabilidade/aceites/${aceite.id}/pdf`).set(auth(token));
      const dono = await get('collaborator', tk.colabA).buffer().expect(200);
      expect(dono.headers['content-type']).toMatch(/application\/pdf/);
      expect(createHash('sha256').update(dono.body).digest('hex')).toBe(aceite.hashPdf);
      expect(dono.headers['x-document-hash']).toBe(aceite.hashPdf);
      expect(dono.headers['cache-control']).toBe('no-store');
      expect(dono.headers['x-content-type-options']).toBe('nosniff');
      const adm = await get('admin', tk.adminA).expect(200);
      expect(adm.headers['cache-control']).toBe('no-store');
      expect(adm.headers['x-content-type-options']).toBe('nosniff');
      await get('collaborator', tk.outroColabA).expect(404);
      await get('admin', tk.adminB).expect(404);
    } finally { await novo.close(); }
  });

  it('recusa eletrônica exige entrega física', async () => {
    const p = await posicao(A, 4);
    const id = await entrega([{ id: p.id, q: 1 }]);
    await recusar(id).expect(409);
    expect(await saldo(p.id)).toBe(4); expect(await movs(p.id)).toBe(0);
    expect(await tipos(id)).toEqual(['CRIADA']);
  });

  it('recusa DEPOIS da física: DIVERGENCIA registrada, custódia e saldo intactos, sem devolução fictícia', async () => {
    const p = await posicao(A, 4);
    const id = await entrega([{ id: p.id, q: 2 }]);
    await fisica(id).expect(201);
    await recusar(id).expect(201);
    expect(await saldo(p.id)).toBe(2); expect(await movs(p.id)).toBe(1);
    expect(await prisma.custodiaEpiItem.count({ where: { entregaId: id } })).toBe(1);
    expect(await tipos(id)).toEqual(['CRIADA', 'ENTREGA_FISICA_CONFIRMADA', 'RECUSA', 'DIVERGENCIA']);
  });

  it('cancelamento antes da física: NAO_ENTREGUE, sem movimento, e física posterior => 409', async () => {
    const p = await posicao(A, 4);
    const id = await entrega([{ id: p.id, q: 1 }]);
    const c = await cancelar(id).expect(201);
    expect(c.body).toMatchObject({ status: 'CANCELADO', statusFisico: 'NAO_ENTREGUE' });
    expect(await movs(p.id)).toBe(0);
    expect(await tipos(id)).toEqual(['CRIADA', 'CANCELADA']);
    await fisica(id).expect(409);
    expect(await saldo(p.id)).toBe(4);
  });

  it('cancelamento depois da física => 409 e nada muda', async () => {
    const p = await posicao(A, 4);
    const id = await entrega([{ id: p.id, q: 1 }]);
    await fisica(id).expect(201);
    await cancelar(id).expect(409);
    expect((await prisma.entregaEpi.findUniqueOrThrow({ where: { id } })).statusFisico).toBe('ENTREGUE');
    expect(await tipos(id)).toEqual(['CRIADA', 'ENTREGA_FISICA_CONFIRMADA']);
  });

  it('RBAC e tenant: colaborador 403; admin B 404 sem efeito; outro colaborador não aceita', async () => {
    const p = await posicao(A, 4);
    const id = await entrega([{ id: p.id, q: 1 }]);
    await fisica(id, key(), tk.colabA).expect(403);
    await fisica(id, key(), tk.adminB).expect(404);
    await http().post(`/api/v1/collaborator/entregas-epi/${id}/aceitar`).set(auth(tk.outroColabA)).send({ chaveIdempotencia: key() }).expect(404);
    expect(await saldo(p.id)).toBe(4);
    await http().get(`/api/v1/admin/entregas-epi/${id}`).set(auth(tk.adminB)).expect(404);
  });

  it('flag desligada => 403 na confirmação', async () => {
    const p = await posicao(A, 4);
    const id = await entrega([{ id: p.id, q: 1 }]);
    await prisma.restaurante.update({ where: { id: A }, data: { moduloAlmoxarifadoEpi: false } });
    try { await fisica(id).expect(403); } finally { await prisma.restaurante.update({ where: { id: A }, data: { moduloAlmoxarifadoEpi: true } }); }
    expect(await saldo(p.id)).toBe(4);
  });

  it('trilha é append-only no banco: UPDATE e DELETE bloqueados', async () => {
    const p = await posicao(A, 4);
    const id = await entrega([{ id: p.id, q: 1 }]);
    await expect(prisma.entregaEpiEvento.updateMany({ where: { entregaId: id }, data: { tipo: 'CANCELADA' } })).rejects.toThrow(/append-only/);
    await expect(prisma.entregaEpiEvento.deleteMany({ where: { entregaId: id } })).rejects.toThrow(/append-only/);
    expect(await tipos(id)).toEqual(['CRIADA']);
  });

  it('rollback: falha ao gravar custódia desfaz saldo, movimento e evento', async () => {
    const p = await posicao(A, 4);
    const id = await entrega([{ id: p.id, q: 1 }]);
    const item = await prisma.entregaEpiItem.findFirstOrThrow({ where: { entregaId: id } });
    // pré-existência de custódia viola UNIQUE(entrega_item_id) dentro da transação
    await prisma.custodiaEpiItem.create({ data: { restauranteId: A, entregaId: id, entregaItemId: item.id, funcionarioId: ids.colabA, materialId: item.materialId, quantidadeEmPosse: 1, retornavel: false, valorReferenciaSnapshot: item.valorReferenciaSnapshot, iniciadaEm: new Date() } });
    await fisica(id).expect((r) => expect(r.status).toBeGreaterThanOrEqual(500));
    expect(await saldo(p.id)).toBe(4); expect(await movs(p.id)).toBe(0);
    expect(await tipos(id)).toEqual(['CRIADA']);
    expect((await prisma.entregaEpi.findUniqueOrThrow({ where: { id } })).statusFisico).toBe('PREPARADA');
  });

  const payload = (p: number, extra: any = {}) => ({ funcionarioId: ids.colabA, itens: [{ posicaoId: p, quantidade: 1 }], ...extra });
  const criarRaw = (body: any, token = tk.adminA, qs = '') => http().post(`/api/v1/admin/entregas-epi${qs}`).set(auth(token)).send(body);

  it('criação: mesma chave e payload canônico (itens em outra ordem, observação com espaços) retorna original; payload diferente => 409', async () => {
    const p1 = await posicao(A, 5); const p2 = await posicao(A, 5); const k = key();
    const body = { funcionarioId: ids.colabA, chaveIdempotencia: k, observacoes: ' uso   imediato ', itens: [{ posicaoId: p1.id, quantidade: 1 }, { posicaoId: p2.id, quantidade: 2 }] };
    const a = await criarRaw(body).expect(201);
    const b = await criarRaw({ ...body, observacoes: 'uso imediato', itens: [...body.itens].reverse() }).expect((r) => expect([200, 201]).toContain(r.status));
    expect(b.body.id).toBe(a.body.id);
    await criarRaw({ ...body, itens: [{ posicaoId: p1.id, quantidade: 3 }, { posicaoId: p2.id, quantidade: 2 }] }).expect(409);
    await criarRaw({ ...body, observacoes: 'outra' }).expect(409);
    expect(await prisma.entregaEpi.count({ where: { restauranteId: A, chaveIdempotencia: k } })).toBe(1);
    expect(await tipos(a.body.id)).toEqual(['CRIADA']);
  });

  it('criação: posicaoId duplicada => 400', async () => {
    const p = await posicao(A, 5);
    await criarRaw({ funcionarioId: ids.colabA, chaveIdempotencia: key(), itens: [{ posicaoId: p.id, quantidade: 1 }, { posicaoId: p.id, quantidade: 2 }] }).expect(400);
  });

  it('cancelamento: chave obrigatória; retry idêntico ok; chave diferente 409', async () => {
    const p = await posicao(A, 5); const id = await entrega([{ id: p.id, q: 1 }]); const k = key();
    const go = (body: any) => http().post(`/api/v1/admin/entregas-epi/${id}/cancelar`).set(auth(tk.adminA)).send(body);
    await go({}).expect(400);
    await go({ chaveIdempotencia: k }).expect(201);
    await go({ chaveIdempotencia: k }).expect((r) => expect([200, 201]).toContain(r.status));
    await go({ chaveIdempotencia: key() }).expect(409);
    expect(await tipos(id)).toEqual(['CRIADA', 'CANCELADA']);
  });

  it('devolução preserva snapshot 120 após catálogo mudar para 150', async () => {
    const p = await posicao(A, 10, true);
    const material = await prisma.materialAlmoxarifado.findUniqueOrThrow({ where: { id: p.materialId } });
    await prisma.materialAlmoxarifado.update({ where: { id: material.id }, data: { valorReferencia: 120 } });
    const id = await entrega([{ id: p.id, q: 3 }]); await fisica(id).expect(201);
    const termo = await criarTermo(); const aceite = (await aceitarTermo(id, termo).expect(201)).body;
    const custodia = await prisma.custodiaEpiItem.findFirstOrThrow({ where: { entregaId: id } });
    await prisma.materialAlmoxarifado.update({ where: { id: material.id }, data: { valorReferencia: 150 } });
    expect(Number(custodia.valorReferenciaSnapshot)).toBe(120);
    expect((aceite.snapshot.itens[0].valorReferencia)).toBe('120');
    await devolver(custodia.id, { quantidade: 1, condicao: 'REUTILIZAVEL', chaveIdempotencia: key() }).expect(201);
    await devolver(custodia.id, { quantidade: 2, condicao: 'DANIFICADO', chaveIdempotencia: key() }).expect(201);
    expect(await saldo(p.id)).toBe(8);
    expect(Number((await prisma.custodiaEpiItem.findUniqueOrThrow({ where: { id: custodia.id } })).quantidadeEmPosse)).toBe(0);
    const p2 = await posicao(A, 5, true); const id2 = await entrega([{ id: p2.id, q: 2 }]); await fisica(id2).expect(201);
    const c2 = await prisma.custodiaEpiItem.findFirstOrThrow({ where: { entregaId: id2 } });
    await ocorrencia(c2.id, { quantidade: 2, tipo: 'PERDA', descricao: 'extravio', chaveIdempotencia: key() }).expect(201);
    const o = await prisma.ocorrenciaEpi.findFirstOrThrow({ where: { custodiaId: c2.id } });
    expect(Number(o.custoReferencia)).toBe(2);
    expect(await saldo(p2.id)).toBe(3);
  });

  it('devolução concorrente: mesma chave retorna resultado original; chaves distintas não excedem posse', async () => {
    const p = await posicao(A, 10, true); const id = await entrega([{ id: p.id, q: 2 }]); await fisica(id).expect(201);
    const c = await prisma.custodiaEpiItem.findFirstOrThrow({ where: { entregaId: id } }); const k = key();
    const body = { quantidade: 1, condicao: 'DANIFICADO', chaveIdempotencia: k };
    const same = await Promise.all([devolver(c.id, body), devolver(c.id, body)]);
    expect(same.map((r) => r.status).sort()).toEqual([201, 201]);
    expect(await prisma.devolucaoEpi.count({ where: { restauranteId: A, chaveIdempotencia: k } })).toBe(1);
    const different = await Promise.all([devolver(c.id, { ...body, chaveIdempotencia: key() }), devolver(c.id, { ...body, chaveIdempotencia: key() })]);
    expect(different.map((r) => r.status).sort()).toEqual([201, 400]);
    expect(Number((await prisma.custodiaEpiItem.findUniqueOrThrow({ where: { id: c.id } })).quantidadeEmPosse)).toBe(0);
  });

  it('devoluções e ocorrências são append-only no banco', async () => {
    const p = await posicao(A, 5, true); const id = await entrega([{ id: p.id, q: 2 }]); await fisica(id).expect(201);
    const c = await prisma.custodiaEpiItem.findFirstOrThrow({ where: { entregaId: id } });
    await devolver(c.id, { quantidade: 1, condicao: 'DANIFICADO', chaveIdempotencia: key() }).expect(201);
    await ocorrencia(c.id, { quantidade: 1, tipo: 'DANO', descricao: 'rasgo', chaveIdempotencia: key() }).expect(201);
    const d = await prisma.devolucaoEpi.findFirstOrThrow({ where: { custodiaId: c.id } }); const o = await prisma.ocorrenciaEpi.findFirstOrThrow({ where: { custodiaId: c.id } });
    await expect(prisma.devolucaoEpi.update({ where: { id: d.id }, data: { observacao: 'x' } })).rejects.toThrow(/append-only/);
    await expect(prisma.devolucaoEpi.delete({ where: { id: d.id } })).rejects.toThrow(/append-only/);
    await expect(prisma.ocorrenciaEpi.update({ where: { id: o.id }, data: { descricao: 'x' } })).rejects.toThrow(/append-only/);
    await expect(prisma.ocorrenciaEpi.delete({ where: { id: o.id } })).rejects.toThrow(/append-only/);
  });

  it('módulo/tenant: SUPER_ADMIN exige restauranteId e respeita flag; CONTADOR e ADMIN preservados', async () => {
    const p = await posicao(A, 5);
    const body = (k = key()) => ({ ...payload(p.id), chaveIdempotencia: k });
    await criarRaw(body(), tk.superAdmin).expect(400);
    await criarRaw(body(), tk.superAdmin, `?restauranteId=${A}`).expect(201);
    await prisma.restaurante.update({ where: { id: A }, data: { moduloAlmoxarifadoEpi: false } });
    try {
      await criarRaw(body(), tk.superAdmin, `?restauranteId=${A}`).expect(403);
      await criarRaw(body(), tk.adminA).expect(403);
    } finally { await prisma.restaurante.update({ where: { id: A }, data: { moduloAlmoxarifadoEpi: true } }); }
    await http().get(`/api/v1/admin/entregas-epi?restauranteId=${A}`).set(auth(tk.contador)).expect(403); // role não permitida na rota
    await http().get('/api/v1/admin/entregas-epi').set(auth(tk.adminA)).expect(200);
  });

  it('#44 entregas EPI: SUPER_ADMIN listagem flag off=403, on=200, sem restauranteId=400', async () => {
    const lista = (q = '') => http().get(`/api/v1/admin/entregas-epi${q}`).set(auth(tk.superAdmin));
    await lista().expect(400);
    await lista(`?restauranteId=${A}`).expect(200);
    await prisma.restaurante.update({ where: { id: A }, data: { moduloAlmoxarifadoEpi: false } });
    try { await lista(`?restauranteId=${A}`).expect(403); await lista().expect(400); }
    finally { await prisma.restaurante.update({ where: { id: A }, data: { moduloAlmoxarifadoEpi: true } }); }
  });
});
