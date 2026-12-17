import type { INestApplication } from '@nestjs/common';
import type { PrismaClient, Usuario } from '@prisma/client';
import { api, bearer, bootApp, describeDb, mkTenant, mkUser, mover, relogio, SENHA } from './helpers/e2e-app';
import { verificarNavegador } from './helpers/sessao-web';

const root = '/api/v1/auth';
const path = root + '/sessao';
const web = process.env.SESSAO_WEB === '1';
const start = Date.parse('2026-12-01T12:00:00Z');
const at = (ms: number) => mover(new Date(start + ms).toISOString());

describeDb('Sessões por aparelho #7', () => {
  let app: INestApplication, db: PrismaClient;
  let admin: Usuario, op: Usuario, col: Usuario, outro: Usuario, vizinho: Usuario;
  const login = (u: Usuario, options = {}) => api(app).post(root + '/login').send({ email: u.email, senha: SENHA, ...options }).expect(201);
  const get = (t: string, status = 200) => api(app).get(path).set(bearer(t)).expect(status);
  const out = (t: string) => api(app).post(root + '/logout').set(bearer(t)).expect(204);
  const set = (t: string, escopo: string, minutos: number | null, status = 200) =>
    api(app).put(path).set(bearer(t)).send({ escopo, minutos }).expect(status);
  beforeAll(async () => {
    const env = await bootApp(web ? Number(process.env.SESSAO_TEST_API_PORT || 3011) : 0, '7d');
    app = env.app;
    db = env.prisma;
    const a = (await mkTenant(db, 'Sessão A')).id;
    const b = (await mkTenant(db, 'Sessão B')).id;
    admin = await mkUser(db, 'Sessão Gestor', 'ADMIN', a);
    op = await mkUser(db, 'Sessão Operador', 'SUPER_ADMIN', null);
    col = await mkUser(db, 'Sessão Colaborador', 'COLLABORATOR', a);
    outro = await mkUser(db, 'Sessão Outro', 'COLLABORATOR', a);
    vizinho = await mkUser(db, 'Sessão Vizinho', 'COLLABORATOR', b);
  });
  beforeEach(() => relogio(new Date(start).toISOString()));
  afterEach(async () => {
    jest.useRealTimers();
    await db.sessaoAcesso.deleteMany({ where: { usuarioId: { in: [admin.id, op.id, col.id, outro.id, vizinho.id] } } });
    await db.politicaSessao.deleteMany({ where: { chave: { in: ['global', 'restaurante:' + admin.restauranteId] } } });
  });
  afterAll(async () => { await app?.close(); await db?.$disconnect(); });

  it('herda global e restaurante sem override pessoal; valida até 120 dias', async () => {
    const a = (await login(admin)).body.accessToken;
    const o = (await login(op)).body.accessToken;
    const c = (await login(col)).body.accessToken;
    const b = (await login(vizinho)).body.accessToken;
    expect((await get(c)).body).toMatchObject({ minutos: 0, origem: 'global' });
    await set(c, 'global', 30, 403);
    await set(c, 'restaurante', 30, 403);
    await set(a, 'global', 30, 403);
    await set(o, 'global', 43200);
    await set(a, 'restaurante', 35);
    const primeiraAlteracao = await db.appLog.findFirstOrThrow({ where: { acao: 'POLITICA_SESSAO_ALTERADA', usuarioId: admin.id }, orderBy: { id: 'desc' } });
    expect(primeiraAlteracao.detalhes).toMatchObject({ escopo: 'restaurante', anterior: 43200, minutos: 35 });
    expect((await get(c)).body).toMatchObject({ minutos: 35, origem: 'restaurante' });
    expect((await get(b)).body).toMatchObject({ minutos: 43200, origem: 'global' });
    for (const bad of [-1, 14, 15.5, 172801]) await set(a, 'restaurante', bad, 400);
    await set(c, 'pessoal', 0, 403);
    await set(c, 'restaurante', 0, 403);
    for (const minutos of [15, 60, 480, 43200, 172800]) {
      await set(a, 'restaurante', minutos);
      expect((await get(c)).body).toMatchObject({ minutos, origem: 'restaurante' });
    }
    expect(await db.appLog.count({ where: { acao: 'POLITICA_SESSAO_ALTERADA', restauranteId: admin.restauranteId, usuarioId: admin.id } })).toBeGreaterThanOrEqual(5);
    expect((await get(b)).body.minutos).toBe(43200);
    await set(a, 'restaurante', null);
    expect((await get(c)).body.minutos).toBe(43200);
  });

  it('trocar o padrão para Nunca não reabre uma sessão que expirou com o app fechado', async () => {
    const o = (await login(op)).body.accessToken;
    await set(o, 'global', 15);
    const anterior = (await login(col)).body.accessToken;
    const c = (await login(col)).body.accessToken;
    // Sem consultas intermediárias, a única transação que vê a troca é a do gestor.
    at(1200000);
    await get(o, 401);
    const novoOperador = (await login(op)).body.accessToken;
    await set(novoOperador, 'global', 0);
    await get(c, 401);
    await get(anterior, 401);
  });

  it('ignora overrides antigos do dispositivo e rejeita override no login', async () => {
    const first = await login(col);
    const device = (first.headers['set-cookie'] as unknown as string[]).find(v => v.startsWith('kaizen-aparelho='))!.split(';')[0];
    await db.sessaoAcesso.update({ where: { id: first.body.sessao.id }, data: { minutos: 95 } });
    await set((await login(admin)).body.accessToken, 'restaurante', 15);
    expect((await get(first.body.accessToken)).body).toMatchObject({ minutos: 15, origem: 'restaurante' });
    await out(first.body.accessToken);
    const enter = () => api(app).post(root + '/login').set('Cookie', device).send({ email: col.email, senha: SENHA }).expect(201);
    expect((await enter()).body.sessao).toMatchObject({ minutos: 15, origem: 'restaurante' });
    await api(app).post(root + '/login').send({ email: col.email, senha: SENHA, inatividade: 15 }).expect(400);
    await api(app).post(root + '/login').send({ email: col.email, senha: SENHA, manterConectado: true }).expect(400);
  });

  it('avisa os dois aparelhos, cancela se o novo sair, bloqueia o antigo no segundo 60 e não o ressuscita', async () => {
    const a = (await login(col)).body;
    at(1000);
    const b = (await login(col)).body;
    expect(b.sessao).toMatchObject({ minutos: 0, aviso: { tipo: 'novo', ate: start + 61000 } });
    at(60999);
    expect((await get(a.accessToken)).body).toMatchObject({ minutos: 0, aviso: { tipo: 'anterior', ate: start + 61000 } });
    await out(b.accessToken);
    expect((await get(a.accessToken)).body.aviso).toBeNull();
    const c = (await login(col)).body;
    at(120999);
    await get(a.accessToken, 401);
    await out(c.accessToken);
    await get(a.accessToken, 401);
    await get(c.accessToken, 401);
  });

  it('se o antigo sair primeiro o novo permanece, revogação remota é exclusiva do titular', async () => {
    const a = (await login(col)).body;
    const b = (await login(col)).body;
    const foreign = (await login(vizinho)).body;
    const revoke = (token: string, id: string, code: number) => api(app).delete(path + '/dispositivos/' + id).set(bearer(token)).expect(code);
    await revoke(foreign.accessToken, b.sessao.id, 403);
    await out(a.accessToken);
    expect((await get(b.accessToken)).body.aviso).toBeNull();
    const c = (await login(col)).body;
    const devices = await api(app).get(path + '/dispositivos').set(bearer(c.accessToken)).expect(200);
    expect(devices.body).toHaveLength(2);
    expect(devices.text).not.toContain('renovacaoHash');
    await revoke(c.accessToken, b.sessao.id, 204);
    await get(b.accessToken, 401);
    await get(c.accessToken);
  });

  it('consultas não contam como atividade, digitação renova, atingir o limite encerra', async () => {
    const adminToken = (await login(admin)).body.accessToken;
    await set(adminToken, 'restaurante', 15);
    const c = (await login(col)).body.accessToken;
    at(840000);
    expect((await get(c)).body.ultimaAtividade).toBe(start);
    await api(app).post(path + '/atividade').set(bearer(c)).expect(201);
    at(1739999);
    await get(c);
    at(1740000);
    await get(c, 401);
    await api(app).post(path + '/atividade').set(bearer(c)).expect(401);
  });

  it('renova após expiração só com cookie correto, gira o segredo e respeita bloqueio e troca de senha', async () => {
    const initial = await login(col);
    const token = initial.body.accessToken;
    const cookie = (initial.headers['set-cookie'] as unknown as string[]).find(v => v.startsWith('kaizen-renovar-'))!;
    expect(cookie).toMatch(/HttpOnly/);
    expect(initial.text).not.toContain('renovacaoHash');
    const renew = (key: string, code: number) => api(app).post(path + '/renovar').set(bearer(token)).set('Cookie', key.split(';')[0]).expect(code);
    at(8 * 86400000);
    await get(token, 401);
    await renew('none=1', 401);
    const rotated = await renew(cookie, 201);
    expect(rotated.body.sessao.ultimaAtividade).toBe(start);
    await renew(cookie, 401);
    await get(rotated.body.accessToken);
    await db.usuario.update({ where: { id: col.id }, data: { ativo: false } });
    await get(rotated.body.accessToken, 401);
    await renew(rotated.headers['set-cookie'][0], 401);
    await db.usuario.update({ where: { id: col.id }, data: { ativo: true, credentialVersion: { increment: 1 } } });
    await renew(rotated.headers['set-cookie'][0], 401);
    await get(rotated.body.accessToken, 401);
  });

  it('personificação não autoriza preferências, renovação nem acesso após 15 minutos', async () => {
    const o = await login(op);
    const startImpersonation = await api(app).post(root + '/impersonation/start').set(bearer(o.body.accessToken))
      .send({ targetUserId: col.id, restauranteId: col.restauranteId }).expect(201);
    const imp = startImpersonation.body.accessToken;
    await set(imp, 'pessoal', 0, 403);
    await api(app).post(path + '/renovar').set(bearer(imp)).set('Cookie', (o.headers['set-cookie'] as unknown as string[]).find(v => v.startsWith('kaizen-renovar-'))!.split(';')[0]).expect(401);
    at(900000);
    await api(app).get(root + '/profile').set(bearer(imp)).expect(401);
  });

  (web ? it : it.skip)('Chrome desktop, celular, abas, PWA, edição ativa, queda de rede e troca de conta', async () => {
    jest.useRealTimers();
    await verificarNavegador(db, col, outro);
  });
});
