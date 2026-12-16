import { isDisposableTestDatabaseUrl } from '../../../test/disposable-test-db';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import { randomUUID, randomBytes } from 'crypto';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../prisma/prisma.service';

// Integração HTTP + PostgreSQL real descartável (host local, banco _test/_testN). Pulada sem TEST_DATABASE_URL.
const url = process.env.TEST_DATABASE_URL;
const d = isDisposableTestDatabaseUrl(url) ? describe : describe.skip;
jest.setTimeout(120000);

const H = 'Nome,Contato,Meio de Envio,Responsável,Observação\r\n';

d('fornecedores #88 (HTTP + PostgreSQL real)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  const ids: Record<string, number> = {};
  let A: number, B: number, lA: number, lB: number, lDel: number;
  const tok = (k: string, role: string, rid: number | null) => jwt.sign({ sub: ids[k], email: `${k}@t.io`, role, restauranteId: rid });
  let tA: string, tA2: string, tB: string, tColab: string, tContador: string, tSupplier: string;
  const base = '/api/v1/admin/fornecedores';
  const auth = (t: string) => ({ Authorization: `Bearer ${t}` });
  const http = () => request(app.getHttpServer());
  const count = (restauranteId: number) => prisma.fornecedor.count({ where: { restauranteId } });
  const preview = (t: string, conteudo: string) => http().post(`${base}/importacao/preview`).set(auth(t)).send({ conteudo });
  const confirmar = (t: string, token: string) => http().post(`${base}/importacao/confirmar`).set(auth(t)).send({ token });

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    process.env.JWT_SECRET = randomBytes(32).toString('hex');
    const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = mod.createNestApplication();
    app.setGlobalPrefix('api');
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.init();
    await app.listen(0, '127.0.0.1');
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
    const sfx = Date.now();
    A = (await prisma.restaurante.create({ data: { nome: `FA${sfx}` } })).id;
    B = (await prisma.restaurante.create({ data: { nome: `FB${sfx}` } })).id;
    lA = (await prisma.lista.create({ data: { nome: 'LA', restauranteId: A } })).id;
    lB = (await prisma.lista.create({ data: { nome: 'LB', restauranteId: B } })).id;
    lDel = (await prisma.lista.create({ data: { nome: 'LDel', restauranteId: A, deletado: true } })).id;
    const mk = async (k: string, role: any, rid: number | null) => {
      ids[k] = (await prisma.usuario.create({ data: { nome: k, email: `${k}${sfx}@t.io`, senha: 'x', role, aprovado: true, restauranteId: rid } })).id;
    };
    await mk('adminA', 'ADMIN', A); await mk('adminA2', 'ADMIN', A); await mk('adminB', 'ADMIN', B);
    await mk('colab', 'COLLABORATOR', A); await mk('contador', 'CONTADOR', null); await mk('supplier', 'SUPPLIER', B);
    await mk('supplierSemAcesso', 'SUPPLIER', A);
    const fornecedor = await prisma.fornecedor.create({ data: { nome: 'Supplier role fixture', nomeNormalizado: 'supplier role fixture', restauranteId: B } });
    const convite = await prisma.fornecedorConvite.create({ data: { token: randomUUID(), email: `supplier${sfx}@t.io`, fornecedorId: fornecedor.id, restauranteId: B, criadoPorId: ids.adminB, expiraEm: new Date(Date.now() + 86400000), usadoEm: new Date() } });
    await prisma.fornecedorAcesso.create({ data: { usuarioId: ids.supplier, fornecedorId: fornecedor.id, restauranteId: B, conviteId: convite.id, status: 'APROVADO' } });
    tA = tok('adminA', 'ADMIN', A); tA2 = tok('adminA2', 'ADMIN', A); tB = tok('adminB', 'ADMIN', B);
    tColab = tok('colab', 'COLLABORATOR', A); tContador = tok('contador', 'CONTADOR', null); tSupplier = tok('supplier', 'SUPPLIER', B);
  });
  afterAll(async () => { await app?.close(); });

  it('fornecedor aprovado sem vínculo de acesso recebe 401', async () => {
    await http().get(base).set(auth(tok('supplierSemAcesso', 'SUPPLIER', A))).expect(401);
  });

  it('somente administradores: sem token 401; colaborador/contador/fornecedor 403', async () => {
    await http().get(base).expect(401);
    for (const t of [tColab, tContador, tSupplier]) {
      await http().get(base).set(auth(t)).expect(403);
      await preview(t, `${H}A,b,c,d,e\r\n`).expect(403);
      await confirmar(t, '3f2b8f0e-1c4d-4a5b-9c6d-7e8f9a0b1c2d').expect(403);
    }
  });

  describe('importação', () => {
    it('preview valida o arquivo todo e não grava fornecedores; confirmar grava só NOVO; repetir é idempotente', async () => {
      const csv = `${H}Alpha,11 1,WhatsApp,Maria,"l1\r\nl2"\r\nBeta,,Email,,\r\n,sem nome,x,,\r\nalpha,dup,x,,\r\n`;
      const p = await preview(tA, csv).expect(200);
      expect(p.body.resumo).toEqual({ total: 4, novos: 2, ignorados: 1, invalidos: 1 });
      expect(await count(A)).toBe(0);
      const row = await prisma.fornecedorImportacao.findUniqueOrThrow({ where: { token: p.body.token } });
      expect(row).toMatchObject({ restauranteId: A, criadoPorId: ids.adminA, status: 'PENDENTE' });
      expect(row.hash).toMatch(/^[0-9a-f]{64}$/);

      const c1 = await confirmar(tA, p.body.token).expect(200);
      expect(c1.body).toEqual({ aceitos: 2, invalidos: 1, ignorados: 1, repetida: false });
      expect(await count(A)).toBe(2);
      const alpha = await prisma.fornecedor.findFirstOrThrow({ where: { restauranteId: A, nomeNormalizado: 'alpha' } });
      expect(alpha).toMatchObject({ nome: 'Alpha', contato: '11 1', meioEnvio: 'WhatsApp', responsavel: 'Maria', observacao: 'l1\nl2' });
      const c2 = await confirmar(tA, p.body.token).expect(200);
      expect(c2.body).toEqual({ aceitos: 2, invalidos: 1, ignorados: 1, repetida: true });
      expect(await count(A)).toBe(2);
    });

    it('reimportação nunca duplica nem sobrescreve', async () => {
      const p = await preview(tA, `${H}ALPHA,OUTRO CONTATO,Telegram,Zé,x\r\nGamma,g,Email,,\r\n`).expect(200);
      expect(p.body.resumo).toMatchObject({ novos: 1, ignorados: 1 });
      const c = await confirmar(tA, p.body.token).expect(200);
      expect(c.body).toMatchObject({ aceitos: 1, ignorados: 1 });
      const alpha = await prisma.fornecedor.findFirstOrThrow({ where: { restauranteId: A, nomeNormalizado: 'alpha' } });
      expect(alpha.contato).toBe('11 1');
      expect(alpha.meioEnvio).toBe('WhatsApp');
      expect(await prisma.fornecedor.count({ where: { restauranteId: A, nomeNormalizado: 'alpha' } })).toBe(1);
    });

    it('CSV malformado / cabeçalho inexato => 400 sem persistir preview', async () => {
      const antes = await prisma.fornecedorImportacao.count({ where: { restauranteId: A } });
      await preview(tA, `${H}A,"b,c,d,e\r\n`).expect(400);
      await preview(tA, 'nome,contato,meio de envio\r\nA,b,c\r\n').expect(400);
      await preview(tA, `${H}A,b,c\r\n`).expect(400); // colunas a menos
      await http().post(`${base}/importacao/preview`).set(auth(tA)).send({ conteudo: 'x', formato: 'texto' }).expect(400);
      expect(await prisma.fornecedorImportacao.count({ where: { restauranteId: A } })).toBe(antes);
    });

    it('token só vale para o mesmo ator e tenant', async () => {
      const p = await preview(tA, `${H}Escopo,,,,\r\n`).expect(200);
      await confirmar(tA2, p.body.token).expect(404); // outro admin do mesmo tenant
      await confirmar(tB, p.body.token).expect(404); // outro tenant
      expect(await prisma.fornecedor.count({ where: { restauranteId: { in: [A, B] }, nomeNormalizado: 'escopo' } })).toBe(0);
      await confirmar(tA, p.body.token).expect(200);
    });

    it('confirmações concorrentes do mesmo token: uma grava, as outras repetem', async () => {
      const p = await preview(tA, `${H}Conc1,,,,\r\nConc2,,,,\r\n`).expect(200);
      const rs = await Promise.all([1, 2, 3].map(() => confirmar(tA, p.body.token)));
      for (const r of rs) expect([200, 409]).toContain(r.status);
      expect(rs.some((r) => r.status === 200 && r.body.repetida === false && r.body.aceitos === 2)).toBe(true);
      expect(await prisma.fornecedor.count({ where: { restauranteId: A, nomeNormalizado: { in: ['conc1', 'conc2'] } } })).toBe(2);
    });

    it('previews distintos com os mesmos nomes confirmados em paralelo: sem 500 e sem duplicata (P2002 seguro)', async () => {
      const [p1, p2] = await Promise.all([preview(tA, `${H}Par1,,,,\r\nPar2,,,,\r\n`), preview(tA2, `${H}Par1,,,,\r\nPar2,,,,\r\n`)]);
      const rs = await Promise.all([confirmar(tA, p1.body.token), confirmar(tA2, p2.body.token)]);
      for (const r of rs) expect(r.status).toBeLessThan(500);
      expect(await prisma.fornecedor.count({ where: { restauranteId: A, nomeNormalizado: { in: ['par1', 'par2'] } } })).toBe(2);
      expect(rs.reduce((s, r) => s + (r.body.aceitos ?? 0), 0)).toBe(2);
    });

    it('preview expirado => 400 na confirmação, nada gravado', async () => {
      const p = await preview(tA, `${H}Expira,,,,\r\n`).expect(200);
      await prisma.fornecedorImportacao.update({ where: { token: p.body.token }, data: { expiraEm: new Date(Date.now() - 1000) } });
      await confirmar(tA, p.body.token).expect(400);
      expect(await prisma.fornecedor.count({ where: { restauranteId: { in: [A, B] }, nomeNormalizado: 'expira' } })).toBe(0);
    });

    it('tenants distintos podem ter o mesmo nome', async () => {
      const p = await preview(tB, `${H}Alpha,b,,,\r\n`).expect(200);
      await confirmar(tB, p.body.token).expect(200);
      expect(await prisma.fornecedor.count({ where: { restauranteId: { in: [A, B] }, nomeNormalizado: 'alpha' } })).toBe(2);
    });
  });

  describe('CRUD com associações', () => {
    let fid: number;

    it('cria com campos novos e listas do tenant; lista de outro tenant/deletada/inexistente => 400', async () => {
      const r = await http().post(base).set(auth(tA)).send({ nome: 'Crud Ação', contato: 'c', meioEnvio: 'Email', responsavel: 'R', observacao: 'o', listaIds: [lA] }).expect(201);
      fid = r.body.id;
      expect(r.body).toMatchObject({ nomeNormalizado: 'crud acao', contato: 'c', meioEnvio: 'Email', responsavel: 'R', observacao: 'o', restauranteId: A });
      expect(r.body.listas).toEqual([{ id: lA, nome: 'LA' }]);
      for (const bad of [lB, lDel, 999999]) {
        await http().post(base).set(auth(tA)).send({ nome: `X${bad}`, listaIds: [bad] }).expect(400);
      }
      expect(await prisma.fornecedor.count({ where: { restauranteId: A, nome: { startsWith: 'X' } } })).toBe(0);
    });

    it('nome duplicado (acento/caixa) => 409', async () => {
      await http().post(base).set(auth(tA)).send({ nome: 'CRUD  acao' }).expect(409);
    });

    it('GET detalhe e lista mostram associações; outro tenant => 404', async () => {
      const d1 = await http().get(`${base}/${fid}`).set(auth(tA)).expect(200);
      expect(d1.body.listas).toEqual([{ id: lA, nome: 'LA' }]);
      const all = await http().get(base).set(auth(tA)).expect(200);
      expect(all.body.find((f: any) => f.id === fid).listas).toEqual([{ id: lA, nome: 'LA' }]);
      await http().get(`${base}/${fid}`).set(auth(tB)).expect(404);
    });

    it('update sem listaIds preserva associações e campos ausentes; null limpa', async () => {
      const r = await http().put(`${base}/${fid}`).set(auth(tA)).send({ contato: null, responsavel: 'Novo' }).expect(200);
      expect(r.body).toMatchObject({ contato: null, responsavel: 'Novo', meioEnvio: 'Email', observacao: 'o' });
      expect(r.body.listas).toEqual([{ id: lA, nome: 'LA' }]);
    });

    it('update com listaIds de outro tenant => 400 e nada muda; [] remove todas', async () => {
      await http().put(`${base}/${fid}`).set(auth(tA)).send({ contato: 'não', listaIds: [lB] }).expect(400);
      expect((await prisma.fornecedor.findUniqueOrThrow({ where: { id: fid } })).contato).toBeNull();
      const r = await http().put(`${base}/${fid}`).set(auth(tA)).send({ listaIds: [] }).expect(200);
      expect(r.body.listas).toEqual([]);
      expect(await prisma.fornecedorLista.count({ where: { fornecedorId: fid } })).toBe(0);
    });

    it('update de nome recalcula chave e colisão => 409; update por outro tenant => 404', async () => {
      await http().put(`${base}/${fid}`).set(auth(tA)).send({ nome: 'ALPHA' }).expect(409);
      await http().put(`${base}/${fid}`).set(auth(tB)).send({ nome: 'Qualquer' }).expect(404);
      const ok = await http().put(`${base}/${fid}`).set(auth(tA)).send({ nome: 'Crud Renomeado' }).expect(200);
      expect(ok.body.nomeNormalizado).toBe('crud renomeado');
    });

    it('listas-disponiveis traz só listas não deletadas do tenant', async () => {
      const r = await http().get(`${base}/listas-disponiveis`).set(auth(tA)).expect(200);
      expect(r.body.map((l: any) => l.id)).toEqual([lA]);
    });

    it('constraints do banco impedem duplicata e associação entre tenants', async () => {
      await prisma.fornecedorLista.create({ data: { fornecedorId: fid, listaId: lA } });
      await expect(prisma.fornecedorLista.create({ data: { fornecedorId: fid, listaId: lA } })).rejects.toMatchObject({ code: 'P2002' });
      await expect(prisma.fornecedorLista.create({ data: { fornecedorId: fid, listaId: lB } })).rejects.toThrow(/mesmo restaurante/);
      await expect(prisma.fornecedor.create({ data: { nome: 'x', nomeNormalizado: 'crud renomeado', restauranteId: A } })).rejects.toMatchObject({ code: 'P2002' });
    });
  });

  it('exportação em CSV RFC 4180 (CRLF) é reimportável', async () => {
    await prisma.fornecedor.create({ data: { nome: 'Exp, "Q"', nomeNormalizado: 'exp, "q"', restauranteId: A, observacao: 'a\nb' } });
    const r = await http().get(`${base}/exportar-csv`).set(auth(tA)).buffer(true).parse((res, cb) => {
      let s = ''; res.setEncoding('utf8'); res.on('data', (c) => (s += c)); res.on('end', () => cb(null, s));
    }).expect(200);
    const csv = r.body as string;
    expect(r.headers['content-type']).toMatch(/text\/csv/);
    expect(csv.startsWith(H)).toBe(true);
    expect(csv).toContain('"Exp, ""Q""",,,,"a\r\nb"\r\n');
    expect(csv.replace(/\r\n/g, '').includes('\n')).toBe(false);
    const p = await preview(tA, csv).expect(200);
    expect(p.body.resumo.novos).toBe(0); // tudo já existe
    expect(p.body.resumo.invalidos).toBe(0);
  });
});
