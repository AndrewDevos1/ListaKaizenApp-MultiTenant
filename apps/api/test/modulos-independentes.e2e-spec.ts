import { INestApplication } from '@nestjs/common';
import { PrismaClient, UserRole } from '@prisma/client';
import { api, bearer, bootApp, describeDb, login, mkTenant, mkUser } from './helpers/e2e-app';

describeDb('Matriz de módulos independentes (API + PostgreSQL descartável)', () => {
  let app: INestApplication;
  let prisma: PrismaClient;
  let a: number, b: number;
  let admin: string, collaborator: string, superAdmin: string;
  let adminId: number, collaboratorId: number, listaId: number, grupoId: number, itemRefId: number;
  const get = (token: string, path: string) => api(app).get(`/api/v1${path}`).set(bearer(token));
  const post = (token: string, path: string, data: object) => api(app).post(`/api/v1${path}`).set(bearer(token)).send(data);

  beforeAll(async () => {
    ({ app, prisma } = await bootApp());
    a = (await mkTenant(prisma, 'MOD220-A')).id;
    b = (await mkTenant(prisma, 'MOD220-B')).id;
    const [owner, worker, operator] = await Promise.all([
      mkUser(prisma, 'MOD220 admin', UserRole.ADMIN, a),
      mkUser(prisma, 'MOD220 collaborator', UserRole.COLLABORATOR, a),
      mkUser(prisma, 'MOD220 operator', UserRole.SUPER_ADMIN, null),
    ]);
    adminId = owner.id;
    collaboratorId = worker.id;
    [admin, collaborator, superAdmin] = await Promise.all([owner, worker, operator].map((u) => login(app, u.email)));
    const item = await post(admin, '/items', { nome: 'MOD220 item', unidadeMedida: 'un' }).expect(201);
    const area = await post(admin, '/areas', { nome: 'MOD220 área' }).expect(201);
    const list = await post(admin, '/listas', { nome: 'MOD220 lista', areaId: area.body.id, colaboradorIds: [collaboratorId] }).expect(201);
    listaId = list.body.id;
    const ref = await post(admin, `/listas/${listaId}/itens`, { itemId: item.body.id, quantidadeMinima: 2 }).expect(201);
    itemRefId = ref.body.id;
    grupoId = (await post(admin, '/admin/grupos-listas', { nomeGrupo: 'MOD220 grupo', listaIds: [listaId] }).expect(201)).body.id;
  });

  afterAll(async () => {
    await app?.close();
    await prisma?.$disconnect();
  });

  it.each([
    [false, false, false], [false, false, true], [false, true, false], [false, true, true],
    [true, false, false], [true, false, true], [true, true, false], [true, true, true],
  ])('Ponto=%s Funcionários=%s Catálogo=%s: operação independente, RH bloqueado quando off', async (ponto, funcionarios, catalogo) => {
    await prisma.restaurante.update({ where: { id: a }, data: { moduloPonto: ponto, moduloFuncionarios: funcionarios, moduloCatalogoFornecedor: catalogo } });
    const [listas, areas, grupos, minhas, usuarios, convites, submissoes, rh, pontoResult, catalogoResult, outro] = await Promise.all([
      get(admin, '/listas'), get(admin, '/areas'), get(admin, '/admin/grupos-listas'),
      get(collaborator, '/collaborator/minhas-listas'), get(admin, '/admin/usuarios'), get(admin, '/admin/convites'),
      get(admin, '/admin/submissoes'), get(admin, '/admin/atestados'), get(collaborator, '/collaborator/ponto/status'),
      get(admin, '/admin/fornecedores/999999/itens'), get(superAdmin, `/listas?restauranteId=${b}`),
    ]);
    expect([listas.status, areas.status, grupos.status, minhas.status, usuarios.status, convites.status, submissoes.status]).toEqual([200, 200, 200, 200, 200, 200, 200]);
    expect(listas.body.map((row: { id: number }) => row.id)).toContain(listaId);
    expect(grupos.body.map((row: { id: number }) => row.id)).toContain(grupoId);
    expect(minhas.body.map((row: { id: number }) => row.id)).toContain(listaId);
    expect(usuarios.body.map((row: { id: number }) => row.id)).toContain(collaboratorId);
    expect(rh.status).toBe(funcionarios ? 200 : 403);
    expect(pontoResult.status).toBe(ponto ? 200 : 403);
    expect(catalogoResult.status).toBe(catalogo ? 404 : 403);
    expect(outro.status).toBe(200);
    expect(outro.body.map((row: { id: number }) => row.id)).not.toContain(listaId);
    expect((await get(admin, `/listas/${listaId}`)).status).toBe(200);
  });

  it('Funcionários OFF permite atribuir e submeter, mas não dá privilégio administrativo ao colaborador', async () => {
    await prisma.restaurante.update({ where: { id: a }, data: { moduloFuncionarios: false } });
    await post(admin, `/listas/${listaId}/assign`, { colaboradorIds: [collaboratorId] }).expect(201);
    const area = (await get(admin, '/areas')).body.find((row: { nome: string }) => row.nome === 'MOD220 área');
    expect(area).toBeDefined();
    expect((await get(admin, `/areas/${area.id}/colaboradores`)).status).toBe(200);
    expect((await get(collaborator, '/admin/usuarios')).status).toBe(403);
    expect((await get(collaborator, '/admin/convites')).status).toBe(403);
    expect((await get(collaborator, '/listas')).status).toBe(403);
    await api(app).put(`/api/v1/collaborator/listas/${listaId}/estoque`).set(bearer(collaborator))
      .send({ itens: [{ itemRefId, quantidadeAtual: 0 }] }).expect(200);
    const submitted = await post(collaborator, `/collaborator/listas/${listaId}/submeter`, {}).expect(201);
    expect((await prisma.submissao.findUniqueOrThrow({ where: { id: submitted.body.id } })).restauranteId).toBe(a);
    expect((await get(admin, '/admin/submissoes')).body.map((row: { id: number }) => row.id)).toContain(submitted.body.id);
  });

  it('Funcionários OFF permite conta e convite sintéticos apenas no próprio restaurante', async () => {
    await prisma.restaurante.update({ where: { id: a }, data: { moduloFuncionarios: false } });
    const created = await post(admin, '/admin/usuarios', {
      nome: 'MOD220 conta operacional', email: `mod220-${Date.now()}@example.invalid`,
      senha: 'Synthetic#220', role: 'COLLABORATOR',
    }).expect(201);
    expect((await prisma.usuario.findUniqueOrThrow({ where: { id: created.body.id } })).restauranteId).toBe(a);
    const invitation = await post(admin, '/admin/convites', { role: 'COLLABORATOR' }).expect(201);
    const rows = await get(admin, '/admin/convites').expect(200);
    const own = rows.body.find((row: { token: string }) => row.token === invitation.body.token);
    expect(own.restauranteId).toBe(a);
    expect((await get(collaborator, '/admin/convites')).status).toBe(403);
    expect((await get(superAdmin, '/admin/convites')).status).toBe(400);
    await api(app).put(`/api/v1/admin/convites/${own.id}/revogar`).set(bearer(admin)).expect(200);
    expect((await prisma.conviteToken.findUniqueOrThrow({ where: { id: own.id } })).usado).toBe(true);
    expect((await get(superAdmin, `/admin/convites?restauranteId=${b}`)).body
      .map((row: { id: number }) => row.id)).not.toContain(own.id);
  });

  it('ADMIN assistido usa tenant A, token encerrado é recusado e SUPER_ADMIN exige contexto', async () => {
    const started = await post(superAdmin, '/auth/impersonation/start', { targetUserId: adminId, restauranteId: a }).expect(201);
    const assisted = started.body.accessToken as string;
    expect((await get(assisted, '/listas')).body.map((row: { id: number }) => row.id)).toContain(listaId);
    expect((await get(assisted, `/listas?restauranteId=${b}`)).body.map((row: { id: number }) => row.id)).toContain(listaId);
    expect((await get(superAdmin, '/listas')).status).toBe(400);
    expect((await get(superAdmin, `/listas?restauranteId=${a}`)).status).toBe(200);
    expect((await get(assisted, '/admin/atestados')).status).toBe(403);
    await post(assisted, '/auth/impersonation/end', {}).expect(201);
    expect((await get(assisted, '/listas')).status).toBe(401);
  });
});
