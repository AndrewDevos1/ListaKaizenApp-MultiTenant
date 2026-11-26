import { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { api, bearer, bootApp, describeDb, login, mkTenant, mkUser } from './helpers/e2e-app';

describeDb('Dashboard global: escopo autorizado', () => {
  let app: INestApplication;
  let prisma: PrismaClient;
  let a: number;
  let b: number;
  let admin: string;
  let global: string;
  let orphan: string;
  let collaborator: string;
  beforeAll(async () => {
    ({ app, prisma } = await bootApp());
    a = (await mkTenant(prisma, 'Dashboard A')).id;
    b = (await mkTenant(prisma, 'Dashboard B')).id;
    admin = await login(app, (await mkUser(prisma, 'dashboard admin', 'ADMIN', a)).email);
    global = await login(app, (await mkUser(prisma, 'dashboard global', 'SUPER_ADMIN', null)).email);
    orphan = await login(app, (await mkUser(prisma, 'dashboard orphan', 'ADMIN', null)).email);
    collaborator = await login(app, (await mkUser(prisma, 'dashboard collaborator', 'COLLABORATOR', a)).email);
  });
  afterAll(async () => { await app?.close(); await prisma?.$disconnect(); });
  it('métricas reais assimétricas e listas deletadas são consistentes ALL/A/B', async () => {
    for (const [restauranteId, n] of [[a, 1], [b, 2]]) {
      const actor = await mkUser(prisma, `metrics actor ${restauranteId}`, 'COLLABORATOR', restauranteId);
      for (let i = 0; i < n; i++) {
        const lista = await prisma.lista.create({ data: { nome: `Ativa ${restauranteId}/${i}`, restauranteId } });
        const item = await prisma.item.create({ data: { nome: `Item ${restauranteId}/${i}`, unidadeMedida: 'un', restauranteId } });
        await prisma.listaItemRef.create({ data: { listaId: lista.id, itemId: item.id } });
        const submissao = await prisma.submissao.create({ data: { listaId: lista.id, restauranteId, usuarioId: actor.id } });
        await prisma.checklist.create({ data: { submissaoId: submissao.id, restauranteId, status: restauranteId === a ? 'ABERTO' : 'FINALIZADO' } });
      }
    }
    const deleted = await prisma.lista.create({ data: { nome: 'Deletada A', restauranteId: a, deletado: true } });
    for (const [tenant, expected] of [[a, 1], [b, 2], [0, 3]]) {
      const res = await api(app).get(`/api/restaurantes/stats/global${tenant ? `?restauranteId=${tenant}` : ''}`).set(bearer(global)).expect(200);
      expect(res.body.summary.totalListas).toBe(expected);
      expect(res.body.summary.totalItens).toBe(expected);
      expect(res.body.summary.submissoesHoje).toBe(expected);
      expect(res.body.checklists.total).toBe(expected);
      expect(res.body.restaurantes.reduce((sum: number, r: { listas: number }) => sum + r.listas, 0)).toBe(expected);
      expect(res.body.listas.top.map((l: { id: number }) => l.id)).not.toContain(deleted.id);
      expect(res.body.temporal.submissoesPorDia.reduce((sum: number, p: { total: number }) => sum + p.total, 0)).toBe(expected);
    }
  });
  it('sem autenticação rejeita global e endpoints tenant', async () => {
    for (const path of ['/restaurantes/stats/global', '/v1/items', '/v1/areas', '/v1/listas', '/v1/notificacoes/count']) await api(app).get(`/api${path}`).expect(401);
  });
  it('ADMIN A/B e COLLABORATOR A/B permanecem isolados', async () => {
    for (const tenant of [a, b]) {
      const other = tenant === a ? b : a;
      const adminUser = await mkUser(prisma, `matrix admin ${tenant}`, 'ADMIN', tenant);
      const collab = await mkUser(prisma, `matrix collab ${tenant}`, 'COLLABORATOR', tenant);
      const adminToken = await login(app, adminUser.email);
      const token = await login(app, collab.email);
      const lista = await prisma.lista.findFirstOrThrow({ where: { restauranteId: tenant, deletado: false } });
      await prisma.listaColaborador.create({ data: { listaId: lista.id, usuarioId: collab.id } });
      const personal = await api(app).get(`/api/v1/collaborator/minhas-listas?restauranteId=${other}`).set(bearer(token)).expect(200);
      expect(personal.body.map((l: { id: number }) => l.id)).toEqual([lista.id]);
      const scoped = await api(app).get(`/api/restaurantes/stats/global?restauranteId=${other}`).set(bearer(adminToken)).expect(200);
      expect(scoped.body.summary.totalListas).toBe(tenant === a ? 1 : 2);
      for (const path of ['/v1/items', '/v1/areas', '/v1/listas', '/v1/admin/listas-rapidas', '/v1/admin/usuarios', '/v1/admin/submissoes', '/v1/admin/checklists']) {
        const res = await api(app).get(`/api${path}?restauranteId=${other}`).set(bearer(adminToken)).expect(200);
        expect(res.body.every((row: { restauranteId?: number }) => row.restauranteId === undefined || row.restauranteId === tenant)).toBe(true);
      }
      await api(app).get('/api/restaurantes/stats/global').set(bearer(token)).expect(403);
    }
  });
  it('SUPER_ADMIN exige contexto em sete consultas e notificações isolam usuário e tenant', async () => {
    const actor = await prisma.usuario.findFirstOrThrow({ where: { role: 'SUPER_ADMIN' } });
    const stranger = await prisma.usuario.findFirstOrThrow({ where: { restauranteId: a } });
    for (const [restauranteId, usuarioId, mensagem] of [[a, actor.id, 'A'], [b, actor.id, 'B'], [a, stranger.id, 'Outro']] as const) {
      await prisma.notificacao.create({ data: { restauranteId, usuarioId, mensagem, tipo: 'SUBMISSAO_PENDENTE' } });
    }
    for (const path of ['/v1/items', '/v1/areas', '/v1/listas', '/v1/admin/listas-rapidas', '/v1/admin/usuarios', '/v1/admin/submissoes', '/v1/admin/checklists', '/v1/notificacoes/count']) {
      const denied = await api(app).get(`/api${path}`).set(bearer(global));
      expect({ path, status: [400, 403].includes(denied.status) }).toEqual({ path, status: true });
      for (const tenant of [a, b]) await api(app).get(`/api${path}?restauranteId=${tenant}`).set(bearer(global)).expect(200);
    }
    for (const [tenant, label] of [[a, 'A'], [b, 'B']] as const) {
      const count = await api(app).get(`/api/v1/notificacoes/count?restauranteId=${tenant}`).set(bearer(global)).expect(200);
      expect(count.body.count).toBe(1);
      const list = await api(app).get(`/api/v1/notificacoes?restauranteId=${tenant}`).set(bearer(global)).expect(200);
      expect(list.body.data.map((n: { mensagem: string }) => n.mensagem)).toEqual([label]);
    }
  });
  it('módulo OFF nega backend sem esconder erro como lista vazia', async () => {
    const off = await mkTenant(prisma, 'Dashboard OFF', { moduloFuncionarios: false });
    for (const role of ['ADMIN', 'COLLABORATOR'] as const) {
      const u = await mkUser(prisma, `off ${role}`, role, off.id);
      const token = await login(app, u.email);
      const path = role === 'ADMIN' ? '/v1/admin/usuarios' : '/v1/collaborator/minhas-listas';
      await api(app).get(`/api${path}`).set(bearer(token)).expect(403);
    }
    await api(app).get(`/api/v1/admin/usuarios?restauranteId=${off.id}`).set(bearer(global)).expect(403);
  });
  it('ADMIN recebe somente catálogo e resultados do próprio tenant, mesmo pedindo B', async () => {
    const res = await api(app).get(`/api/restaurantes/stats/global?restauranteId=${b}`).set(bearer(admin)).expect(200);
    expect(res.body.restaurantesDisponiveis.map((r: { id: number }) => r.id)).toEqual([a]);
    expect(res.body.restaurantes.map((r: { id: number }) => r.id)).toEqual([a]);
    expect(res.body.filtros.restauranteId).toBe(a);
  });
  it('ADMIN sem tenant falha fechado', async () => {
    await api(app).get('/api/restaurantes/stats/global').set(bearer(orphan)).expect(403);
  });
  it('COLLABORATOR não acessa estatísticas administrativas', async () => {
    await api(app).get('/api/restaurantes/stats/global').set(bearer(collaborator)).expect(403);
  });
  it('SUPER_ADMIN mantém catálogo global inclusive ao filtrar resultados', async () => {
    const res = await api(app).get(`/api/restaurantes/stats/global?restauranteId=${b}`).set(bearer(global)).expect(200);
    expect(res.body.restaurantesDisponiveis.map((r: { id: number }) => r.id)).toEqual(expect.arrayContaining([a, b]));
    expect(res.body.restaurantes.map((r: { id: number }) => r.id)).toEqual([b]);
  });
});
