import { INestApplication, ValidationPipe } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';
import { isDisposableTestDatabaseUrl } from './disposable-test-db';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';

const url = process.env.TEST_DATABASE_URL;
const d = isDisposableTestDatabaseUrl(url) ? describe : describe.skip;
jest.setTimeout(120000);

d('POPs #91 and legacy contracts (HTTP + PostgreSQL)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  let restauranteId: number;
  let otherRestauranteId: number;
  let adminToken: string;
  let otherAdminToken: string;
  let superAdminToken: string;
  let collaboratorToken: string;
  let collaborator2Token: string;
  let collaboratorId: number;

  const api = () => request(app.getHttpServer());
  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    process.env.JWT_SECRET = 'test-secret';
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    app.setGlobalPrefix('api');
    await app.init();
    await app.listen(0, '127.0.0.1');
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
    const suffix = Date.now();
    restauranteId = (await prisma.restaurante.create({ data: { nome: `POP ${suffix}` } })).id;
    otherRestauranteId = (await prisma.restaurante.create({ data: { nome: `POP B ${suffix}` } })).id;
    const [admin, otherAdmin, superAdmin, collaborator, collaborator2] = await Promise.all([
      prisma.usuario.create({ data: { nome: 'Admin', email: `pop-admin-${suffix}@test.local`, senha: 'x', role: 'ADMIN', aprovado: true, restauranteId } }),
      prisma.usuario.create({ data: { nome: 'Admin B', email: `pop-admin-b-${suffix}@test.local`, senha: 'x', role: 'ADMIN', aprovado: true, restauranteId: otherRestauranteId } }),
      prisma.usuario.create({ data: { nome: 'Super', email: `pop-super-${suffix}@test.local`, senha: 'x', role: 'SUPER_ADMIN', aprovado: true, restauranteId } }),
      prisma.usuario.create({ data: { nome: 'Colaborador', email: `pop-col-${suffix}@test.local`, senha: 'x', role: 'COLLABORATOR', aprovado: true, restauranteId } }),
      prisma.usuario.create({ data: { nome: 'Outro', email: `pop-col-b-${suffix}@test.local`, senha: 'x', role: 'COLLABORATOR', aprovado: true, restauranteId } }),
    ]);
    collaboratorId = collaborator.id;
    adminToken = jwt.sign({ sub: admin.id, role: 'ADMIN', restauranteId });
    otherAdminToken = jwt.sign({ sub: otherAdmin.id, role: 'ADMIN', restauranteId: otherRestauranteId });
    superAdminToken = jwt.sign({ sub: superAdmin.id, role: 'SUPER_ADMIN', restauranteId });
    collaboratorToken = jwt.sign({ sub: collaborator.id, role: 'COLLABORATOR', restauranteId });
    collaborator2Token = jwt.sign({ sub: collaborator2.id, role: 'COLLABORATOR', restauranteId });
  });

  afterAll(async () => { await app?.close(); });

  it('requires explicit tenant selection from SUPER_ADMIN on every POP surface', async () => {
    const routes = [
      '/api/v1/admin/pop/templates', '/api/v1/admin/pop/categorias', '/api/v1/admin/pop/listas',
      '/api/v1/admin/pop/listas/excluidas', '/api/v1/admin/pop/execucoes',
      '/api/v1/collaborator/pop/templates', '/api/v1/collaborator/pop/listas', '/api/v1/collaborator/pop/execucoes',
    ];
    for (const route of routes) await api().get(route).set(auth(superAdminToken)).expect(400);
    await api().get(`/api/v1/admin/pop/templates?restauranteId=${restauranteId}`).set(auth(superAdminToken)).expect(200);
    await api().get(`/api/v1/collaborator/pop/listas?restauranteId=${restauranteId}`).set(auth(superAdminToken)).expect(200);
  });

  it('preserves legacy template and execution lifecycle with tenant and owner boundaries', async () => {
    const template = await api().post('/api/v1/admin/pop/templates').set(auth(adminToken)).send({ nome: 'Legado', tipo: 'OPERACIONAL', descricao: 'original', passos: [{ descricao: 'Medir', ordem: 1 }] }).expect(201);
    await api().get(`/api/v1/admin/pop/templates/${template.body.id}`).set(auth(adminToken)).expect(200);
    await api().put(`/api/v1/admin/pop/templates/${template.body.id}`).set(auth(adminToken)).send({ descricao: 'atualizada' }).expect(200);
    await api().post(`/api/v1/admin/pop/templates/${template.body.id}/passos`).set(auth(adminToken)).send({ descricao: 'Extra', ordem: 2 }).expect(201);
    const detail = await api().get(`/api/v1/admin/pop/templates/${template.body.id}`).set(auth(adminToken)).expect(200);
    await api().delete(`/api/v1/admin/pop/passos/${detail.body.passos.find((p: { ordem: number }) => p.ordem === 2).id}`).set(auth(adminToken)).expect(200);
    const execution = await api().post('/api/v1/collaborator/pop/execucoes').set(auth(collaboratorToken)).send({ templateId: template.body.id }).expect(201);
    await api().get(`/api/v1/collaborator/pop/execucoes/${execution.body.id}`).set(auth(collaborator2Token)).expect(403);
    await api().get(`/api/v1/collaborator/pop/execucoes/${execution.body.id}`).set(auth(collaboratorToken)).expect(200);
    await api().get(`/api/v1/collaborator/pop/execucoes/${execution.body.id}`).set(auth(adminToken)).expect(200);
    await api().get(`/api/v1/collaborator/pop/execucoes/${execution.body.id}?restauranteId=${restauranteId}`).set(auth(superAdminToken)).expect(200);
    const passoId = execution.body.itens[0].passoId;
    const marcar = `/api/v1/collaborator/pop/execucoes/${execution.body.id}/passos/${passoId}/marcar`;
    await api().put(marcar).set(auth(collaborator2Token)).send({ marcado: true }).expect(403);
    await api().get(`/api/v1/collaborator/pop/execucoes/${execution.body.id}`).set(auth(collaboratorToken)).expect(({ body }) => expect(body.itens[0].marcado).toBe(false));
    await api().put(marcar).set(auth(adminToken)).send({ marcado: true }).expect(403);
    await api().put(`${marcar}?restauranteId=${restauranteId}`).set(auth(superAdminToken)).send({ marcado: true }).expect(403);
    await api().put(marcar).set(auth(superAdminToken)).send({ marcado: true }).expect(400);
    const concurrent = await Promise.all([
      api().put(marcar).set(auth(collaboratorToken)).send({ marcado: true }),
      api().put(marcar).set(auth(collaborator2Token)).send({ marcado: true }),
    ]);
    expect(concurrent.map(({ status }) => status).sort()).toEqual([200, 403]);
    await api().get(`/api/v1/collaborator/pop/execucoes/${execution.body.id}`).set(auth(collaboratorToken)).expect(({ body }) => expect(body.itens[0].marcado).toBe(true));
    await api().put(`/api/v1/collaborator/pop/execucoes/${execution.body.id}/concluir`).set(auth(collaboratorToken)).expect(200).expect(({ body }) => expect(body.status).toBe('CONCLUIDO'));
    await api().put(`/api/v1/collaborator/pop/execucoes/${execution.body.id}/cancelar`).set(auth(collaboratorToken)).expect(400);
    const cancelled = await api().post('/api/v1/collaborator/pop/execucoes').set(auth(collaboratorToken)).send({ templateId: template.body.id }).expect(201);
    await api().put(`/api/v1/collaborator/pop/execucoes/${cancelled.body.id}/cancelar`).set(auth(collaboratorToken)).expect(200).expect(({ body }) => expect(body.status).toBe('CANCELADO'));
    await api().get('/api/v1/admin/pop/execucoes').set(auth(otherAdminToken)).expect(200).expect(({ body }) => expect(body.some((row: { id: number }) => row.id === execution.body.id)).toBe(false));
  });

  it('rejects ADMIN and SUPER_ADMIN from every collaborator mutation without writes', async () => {
    const template = await api().post('/api/v1/admin/pop/templates').set(auth(adminToken)).send({ nome: 'Somente colaborador', tipo: 'OPERACIONAL', passos: [{ descricao: 'Conferir', ordem: 1 }] }).expect(201);
    const beforeStarts = await prisma.pOPExecucao.count({ where: { restauranteId } });
    for (const [token, suffix] of [[adminToken, ''], [superAdminToken, `?restauranteId=${restauranteId}`]] as const) {
      await api().post(`/api/v1/collaborator/pop/execucoes${suffix}`).set(auth(token)).send({ templateId: template.body.id }).expect(403);
      expect(await prisma.pOPExecucao.count({ where: { restauranteId } })).toBe(beforeStarts);
    }
    await api().post('/api/v1/collaborator/pop/execucoes').set(auth(superAdminToken)).send({ templateId: template.body.id }).expect(400);

    const makeExecution = () => api().post('/api/v1/collaborator/pop/execucoes').set(auth(collaboratorToken)).send({ templateId: template.body.id }).expect(201);
    const marking = await makeExecution();
    const marcar = `/api/v1/collaborator/pop/execucoes/${marking.body.id}/passos/${marking.body.itens[0].passoId}/marcar`;
    const concluding = await makeExecution();
    const cancelling = await makeExecution();
    for (const [token, suffix] of [[adminToken, ''], [superAdminToken, `?restauranteId=${restauranteId}`]] as const) {
      await api().put(`${marcar}${suffix}`).set(auth(token)).send({ marcado: true }).expect(403);
      expect((await prisma.pOPExecucaoItem.findUniqueOrThrow({ where: { execucaoId_passoId: { execucaoId: marking.body.id, passoId: marking.body.itens[0].passoId } } })).marcado).toBe(false);
      await api().put(`/api/v1/collaborator/pop/execucoes/${concluding.body.id}/concluir${suffix}`).set(auth(token)).expect(403);
      expect((await prisma.pOPExecucao.findUniqueOrThrow({ where: { id: concluding.body.id } })).status).toBe('EM_ANDAMENTO');
      await api().put(`/api/v1/collaborator/pop/execucoes/${cancelling.body.id}/cancelar${suffix}`).set(auth(token)).expect(403);
      expect((await prisma.pOPExecucao.findUniqueOrThrow({ where: { id: cancelling.body.id } })).status).toBe('EM_ANDAMENTO');
    }
    await api().put(`/api/v1/collaborator/pop/execucoes/${marking.body.id}/passos/${marking.body.itens[0].passoId}/marcar`).set(auth(superAdminToken)).send({ marcado: true }).expect(400);
    await api().put(`/api/v1/collaborator/pop/execucoes/${concluding.body.id}/concluir`).set(auth(superAdminToken)).expect(400);
    await api().put(`/api/v1/collaborator/pop/execucoes/${cancelling.body.id}/cancelar`).set(auth(superAdminToken)).expect(400);
  });

  it('limits collaborator list responses to list, category and task data', async () => {
    const template = await api().post('/api/v1/admin/pop/templates').set(auth(adminToken)).send({ nome: 'Privada', tipo: 'ABERTURA', passos: [] }).expect(201);
    const list = await api().post('/api/v1/admin/pop/listas').set(auth(adminToken)).send({ nome: 'Abertura diária', descricao: 'secreta', recorrencia: 'DIARIA', templateIds: [template.body.id], colaboradorIds: [collaboratorId] }).expect(201);
    const assigned = await api().get('/api/v1/collaborator/pop/listas').set(auth(collaboratorToken)).expect(200);
    expect(assigned.body.find((row: { id: number }) => row.id === list.body.id)).toEqual(expect.objectContaining({ id: list.body.id, categoria: null, tarefas: expect.any(Array) }));
    expect(JSON.stringify(assigned.body)).not.toMatch(/email|colaboradores/i);
    await api().get(`/api/v1/collaborator/pop/listas/${list.body.id}`).set(auth(collaboratorToken)).expect(200).expect(({ body }) => expect(JSON.stringify(body)).not.toMatch(/email|colaboradores/i));
    await api().get(`/api/v1/collaborator/pop/listas/${list.body.id}`).set(auth(collaborator2Token)).expect(403);
    await api().get(`/api/v1/admin/pop/listas/${list.body.id}`).set(auth(otherAdminToken)).expect(404);
  });

  it('clears descriptions with null, rejects blank descriptions and serializes assignments', async () => {
    const [a, b] = await Promise.all(['A', 'B'].map(nome => api().post('/api/v1/admin/pop/templates').set(auth(adminToken)).send({ nome: `Tarefa ${nome}`, tipo: 'LIMPEZA', passos: [] }).expect(201)));
    await api().post('/api/v1/admin/pop/listas').set(auth(adminToken)).send({ nome: 'Duplicada', templateIds: [a.body.id, a.body.id] }).expect(400);
    const list = await api().post('/api/v1/admin/pop/listas').set(auth(adminToken)).send({ nome: 'Editar POP', descricao: 'descrição', templateIds: [a.body.id, b.body.id] }).expect(201);
    await api().put(`/api/v1/admin/pop/listas/${list.body.id}`).set(auth(adminToken)).send({ descricao: null }).expect(200).expect(({ body }) => expect(body.descricao).toBeNull());
    await api().put(`/api/v1/admin/pop/listas/${list.body.id}`).set(auth(adminToken)).send({ descricao: '   ' }).expect(400);
    await Promise.all([1, 2].map(() => api().post(`/api/v1/admin/pop/listas/${list.body.id}/colaboradores`).set(auth(adminToken)).send({ usuarioId: collaboratorId }).expect(201)));
    const assigned = await api().get(`/api/v1/admin/pop/listas/${list.body.id}`).set(auth(adminToken)).expect(200);
    expect(assigned.body.colaboradores.filter((c: { usuarioId: number }) => c.usuarioId === collaboratorId)).toHaveLength(1);
    const removes = await Promise.all([1, 2].map(() => api().delete(`/api/v1/admin/pop/listas/${list.body.id}/colaboradores/${collaboratorId}`).set(auth(adminToken))));
    expect(removes.map(result => result.status).sort()).toEqual([200, 404]);
    await api().post(`/api/v1/admin/pop/listas/${list.body.id}/colaboradores`).set(auth(adminToken)).send({ usuarioId: collaboratorId }).expect(201);
    await api().delete(`/api/v1/admin/pop/listas/${list.body.id}`).set(auth(adminToken)).expect(200);
    await Promise.all([1, 2].map(() => api().post(`/api/v1/admin/pop/listas/${list.body.id}/restore`).set(auth(adminToken)).expect(200)));
    await api().get(`/api/v1/admin/pop/listas/${list.body.id}`).set(auth(adminToken)).expect(200);
  });
});

d('#116 list operational execution', () => {
  let app: INestApplication; let prisma: PrismaService; let jwt: JwtService; let tenant: number; let otherTenant: number; let admin: string; let col: string; let other: string;
  const api = () => request(app.getHttpServer()); const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
  beforeAll(async () => { process.env.DATABASE_URL = url; process.env.JWT_SECRET = 'test-secret'; const module = await Test.createTestingModule({ imports: [AppModule] }).compile(); app = module.createNestApplication(); app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true })); app.setGlobalPrefix('api'); await app.init(); await app.listen(0, '127.0.0.1'); prisma = app.get(PrismaService); jwt = app.get(JwtService); const n=Date.now(); tenant=(await prisma.restaurante.create({data:{nome:`POP116 ${n}`}})).id; otherTenant=(await prisma.restaurante.create({data:{nome:`POP116B ${n}`}})).id; const [a,c,o]=await Promise.all([prisma.usuario.create({data:{nome:'A',email:`116a${n}@t`,senha:'x',role:'ADMIN',aprovado:true,restauranteId:tenant}}),prisma.usuario.create({data:{nome:'C',email:`116c${n}@t`,senha:'x',role:'COLLABORATOR',aprovado:true,restauranteId:tenant}}),prisma.usuario.create({data:{nome:'O',email:`116o${n}@t`,senha:'x',role:'COLLABORATOR',aprovado:true,restauranteId:otherTenant}})]); admin=jwt.sign({sub:a.id,role:'ADMIN',restauranteId:tenant}); col=jwt.sign({sub:c.id,role:'COLLABORATOR',restauranteId:tenant}); other=jwt.sign({sub:o.id,role:'COLLABORATOR',restauranteId:otherTenant}); }); afterAll(async()=>app?.close());
  it('requires all required tasks, preserves measurement/deviation/action history and tenant ownership', async () => {
    const [t, t2] = await Promise.all(['temperatura', 'limpar'].map(nome => api().post('/api/v1/admin/pop/templates').set(auth(admin)).send({ nome: `116 ${nome}`, tipo: 'OPERACIONAL', passos: [{ descricao: nome, ordem: 1 }] }).expect(201)));
    const list=await api().post('/api/v1/admin/pop/listas').set(auth(admin)).send({nome:'116 lista',templateIds:[t.body.id, t2.body.id],publico:true}).expect(201);
    const run=await api().post(`/api/v1/collaborator/pop/listas/${list.body.id}/execucoes`).set(auth(col)).expect(201);
    await api().put(`/api/v1/collaborator/pop/listas/execucoes/${run.body.id}/concluir`).set(auth(col)).expect(400);
    const item=run.body.itens[0]; await api().put(`/api/v1/collaborator/pop/listas/execucoes/${run.body.id}/itens/${item.id}`).set(auth(col)).send({concluido:true,medicao:4.2,unidade:'C',desvio:'fora',acaoCorretiva:'ajustado'}).expect(200);
    await api().put(`/api/v1/collaborator/pop/listas/execucoes/${run.body.id}/itens/${run.body.itens[1].id}`).set(auth(col)).send({concluido:true}).expect(200);
    await api().put(`/api/v1/collaborator/pop/listas/execucoes/${run.body.id}/concluir`).set(auth(col)).expect(200);
    const detail=await api().get(`/api/v1/collaborator/pop/listas/execucoes/${run.body.id}`).set(auth(col)).expect(200); expect(detail.body.status).toBe('CONCLUIDO'); expect(detail.body.itens[0].historico).toHaveLength(1);
    await api().put(`/api/v1/collaborator/pop/listas/execucoes/${run.body.id}/itens/${item.id}`).set(auth(col)).send({concluido:false}).expect(400);
    await api().get(`/api/v1/collaborator/pop/listas/execucoes/${run.body.id}`).set(auth(other)).expect(404);
  });

  it('serializes concurrent starts, preserves snapshots and accepts serialized numeric measurement only', async () => {
    const template = await api().post('/api/v1/admin/pop/templates').set(auth(admin)).send({ nome: '116 concorrente', tipo: 'OPERACIONAL', descricao: 'original', passos: [] }).expect(201);
    const list = await api().post('/api/v1/admin/pop/listas').set(auth(admin)).send({ nome: '116 snapshot', templateIds: [template.body.id], publico: true }).expect(201);
    const starts = await Promise.all([1, 2].map(() => api().post(`/api/v1/collaborator/pop/listas/${list.body.id}/execucoes`).set(auth(col))));
    expect(starts.map(result => result.status)).toEqual([201, 201]);
    expect(new Set(starts.map(result => result.body.id)).size).toBe(1);
    const execution = starts[0].body;
    expect(await prisma.pOPListaExecucao.count({ where: { listaId: list.body.id, status: 'EM_ANDAMENTO' } })).toBe(1);
    await api().put(`/api/v1/admin/pop/templates/${template.body.id}`).set(auth(admin)).send({ nome: 'alterado', descricao: 'alterada' }).expect(200);
    const item = execution.itens[0];
    await api().put(`/api/v1/collaborator/pop/listas/execucoes/${execution.id}/itens/${item.id}`).set(auth(col)).send({ concluido: false, medicao: '4.2' }).expect(200).expect(({ body }) => expect(Number(body.medicao)).toBe(4.2));
    await api().put(`/api/v1/collaborator/pop/listas/execucoes/${execution.id}/itens/${item.id}`).set(auth(col)).send({ concluido: false, desvio: 'texto' }).expect(200).expect(({ body }) => expect(Number(body.medicao)).toBe(4.2));
    await api().put(`/api/v1/collaborator/pop/listas/execucoes/${execution.id}/itens/${item.id}`).set(auth(col)).send({ concluido: false, medicao: null }).expect(200).expect(({ body }) => expect(body.medicao).toBeNull());
    await api().put(`/api/v1/collaborator/pop/listas/execucoes/${execution.id}/itens/${item.id}`).set(auth(col)).send({ concluido: true }).expect(200).expect(({ body }) => expect(body.medicao).toBeNull());
    const cleared = await api().get(`/api/v1/collaborator/pop/listas/execucoes/${execution.id}`).set(auth(col)).expect(200);
    expect(cleared.body.itens[0].historico.map((h: { dados: unknown }) => h.dados)).toContainEqual(expect.objectContaining({ antes: expect.objectContaining({ medicao: 4.2 }), depois: expect.objectContaining({ medicao: null }) }));
    for (const medicao of ['', 'Infinity', 'abc']) await api().put(`/api/v1/collaborator/pop/listas/execucoes/${execution.id}/itens/${item.id}`).set(auth(col)).send({ concluido: false, medicao }).expect(400);
    const beforeInvalid = await api().get(`/api/v1/collaborator/pop/listas/execucoes/${execution.id}`).set(auth(col)).expect(200);
    for (const medicao of [{ valor: 4.2 }, [4.2], true, false]) await api().put(`/api/v1/collaborator/pop/listas/execucoes/${execution.id}/itens/${item.id}`).set(auth(col)).send({ concluido: false, medicao }).expect(400);
    const detail = await api().get(`/api/v1/collaborator/pop/listas/execucoes/${execution.id}`).set(auth(col)).expect(200);
    expect(detail.body.itens[0]).toEqual(beforeInvalid.body.itens[0]);
    expect(detail.body.snapshot).toEqual(expect.objectContaining({ nome: '116 snapshot' }));
    expect(detail.body.itens[0].snapshot).toEqual(expect.objectContaining({ nome: '116 concorrente', descricao: 'original' }));
  });

  it('serializes start against list deletion without snapshotting a deleted list', async () => {
    const template = await api().post('/api/v1/admin/pop/templates').set(auth(admin)).send({ nome: '116 corrida', tipo: 'OPERACIONAL', passos: [] }).expect(201);
    const list = await api().post('/api/v1/admin/pop/listas').set(auth(admin)).send({ nome: '116 corrida lista', templateIds: [template.body.id], publico: true }).expect(201);
    const [start, deletion] = await Promise.all([api().post(`/api/v1/collaborator/pop/listas/${list.body.id}/execucoes`).set(auth(col)), api().delete(`/api/v1/admin/pop/listas/${list.body.id}`).set(auth(admin))]);
    expect(deletion.status).toBe(200);
    expect([201, 404]).toContain(start.status);
    const executions = await prisma.pOPListaExecucao.findMany({ where: { listaId: list.body.id } });
    expect(executions).toHaveLength(start.status === 201 ? 1 : 0);
  });

  it('preserves before/after history, allows optional work unfinished and rejects privileged collaborator routes', async () => {
    const template = await api().post('/api/v1/admin/pop/templates').set(auth(admin)).send({ nome: '116 histórico', tipo: 'OPERACIONAL', passos: [] }).expect(201);
    const list = await api().post('/api/v1/admin/pop/listas').set(auth(admin)).send({ nome: '116 opcional', templateIds: [template.body.id], publico: true }).expect(201);
    await prisma.pOPListaTarefa.update({ where: { listaId_templateId: { listaId: list.body.id, templateId: template.body.id } }, data: { obrigatoria: false } });
    const execution = await api().post(`/api/v1/collaborator/pop/listas/${list.body.id}/execucoes`).set(auth(col)).expect(201);
    await api().post(`/api/v1/collaborator/pop/listas/${list.body.id}/execucoes`).set(auth(admin)).expect(403);
    await api().put(`/api/v1/collaborator/pop/listas/execucoes/${execution.body.id}/itens/${execution.body.itens[0].id}`).set(auth(col)).send({ concluido: false, desvio: '  temperatura fora  ', acaoCorretiva: '  ajustar  ' }).expect(200);
    const detail = await api().get(`/api/v1/collaborator/pop/listas/execucoes/${execution.body.id}`).set(auth(col)).expect(200);
    expect(detail.body.itens[0].historico[0].dados).toEqual(expect.objectContaining({ antes: expect.objectContaining({ desvio: null }), depois: expect.objectContaining({ desvio: 'temperatura fora', acaoCorretiva: 'ajustar' }) }));
    await api().put(`/api/v1/collaborator/pop/listas/execucoes/${execution.body.id}/concluir`).set(auth(col)).expect(200);
  });
});

d('#122 administrative POP review and immutable retention', () => {
  let app: INestApplication; let prisma: PrismaService; let jwt: JwtService; let tenant: number; let otherTenant: number; let admin: string; let otherAdmin: string; let superAdmin: string; let collaborator: string;
  const api = () => request(app.getHttpServer()); const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
  beforeAll(async () => { process.env.DATABASE_URL = url; process.env.JWT_SECRET = 'test-secret'; const module = await Test.createTestingModule({ imports: [AppModule] }).compile(); app = module.createNestApplication(); app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true })); app.setGlobalPrefix('api'); await app.init(); await app.listen(0, '127.0.0.1'); prisma = app.get(PrismaService); jwt = app.get(JwtService); const n = Date.now(); tenant = (await prisma.restaurante.create({ data: { nome: `POP122 ${n}` } })).id; otherTenant = (await prisma.restaurante.create({ data: { nome: `POP122B ${n}` } })).id; const [a, b, s, c] = await Promise.all([prisma.usuario.create({ data: { nome: 'A', email: `122a${n}@t`, senha: 'x', role: 'ADMIN', aprovado: true, restauranteId: tenant } }), prisma.usuario.create({ data: { nome: 'B', email: `122b${n}@t`, senha: 'x', role: 'ADMIN', aprovado: true, restauranteId: otherTenant } }), prisma.usuario.create({ data: { nome: 'S', email: `122s${n}@t`, senha: 'x', role: 'SUPER_ADMIN', aprovado: true, restauranteId: tenant } }), prisma.usuario.create({ data: { nome: 'C', email: `122c${n}@t`, senha: 'x', role: 'COLLABORATOR', aprovado: true, restauranteId: tenant } })]); admin = jwt.sign({ sub: a.id, role: 'ADMIN', restauranteId: tenant }); otherAdmin = jwt.sign({ sub: b.id, role: 'ADMIN', restauranteId: otherTenant }); superAdmin = jwt.sign({ sub: s.id, role: 'SUPER_ADMIN', restauranteId: tenant }); collaborator = jwt.sign({ sub: c.id, role: 'COLLABORATOR', restauranteId: tenant }); }); afterAll(async () => app?.close());
  it('archives only terminal evidence and freezes collaborator mutations', async () => {
    const template = await api().post('/api/v1/admin/pop/templates').set(auth(admin)).send({ nome: '122', tipo: 'OPERACIONAL', passos: [] }).expect(201);
    const list = await api().post('/api/v1/admin/pop/listas').set(auth(admin)).send({ nome: '122 lista', templateIds: [template.body.id], publico: true }).expect(201);
    const run = await api().post(`/api/v1/collaborator/pop/listas/${list.body.id}/execucoes`).set(auth(collaborator)).expect(201);
    const base = `/api/v1/admin/pop/execucoes-listas/${run.body.id}`;
    const item = run.body.itens[0];
    const beforeArchive = await prisma.pOPListaExecucao.findUniqueOrThrow({ where: { id: run.body.id }, include: { itens: { include: { historico: true } } } });
    await api().post(`${base}/arquivar`).set(auth(admin)).expect(400);
    expect(await prisma.pOPListaExecucao.findUniqueOrThrow({ where: { id: run.body.id }, include: { itens: { include: { historico: true } } } })).toEqual(beforeArchive);
    const activeMutation = await api().put(`/api/v1/collaborator/pop/listas/execucoes/${run.body.id}/itens/${item.id}`).set(auth(collaborator)).send({ concluido: true }).expect(200);
    expect((await prisma.pOPListaExecucao.findUniqueOrThrow({ where: { id: run.body.id } })).arquivada).toBe(false);
    expect(activeMutation.body.concluido).toBe(true);
    await api().put(`/api/v1/collaborator/pop/listas/execucoes/${run.body.id}/concluir`).set(auth(collaborator)).expect(200);
    const [archive, mutation] = await Promise.all([
      api().post(`${base}/arquivar`).set(auth(admin)),
      api().put(`/api/v1/collaborator/pop/listas/execucoes/${run.body.id}/itens/${item.id}`).set(auth(collaborator)).send({ concluido: false }),
    ]);
    expect(archive.status).toBe(200);
    expect(mutation.status).toBe(400);
    const frozen = await prisma.pOPListaExecucao.findUniqueOrThrow({ where: { id: run.body.id }, include: { itens: { include: { historico: true } } } });
    expect(frozen.arquivada).toBe(true);
    await api().put(`/api/v1/collaborator/pop/listas/execucoes/${run.body.id}/itens/${item.id}`).set(auth(collaborator)).send({ concluido: false }).expect(400);
    await api().put(`/api/v1/collaborator/pop/listas/execucoes/${run.body.id}/concluir`).set(auth(collaborator)).expect(400);
    expect(await prisma.pOPListaExecucao.findUniqueOrThrow({ where: { id: run.body.id }, include: { itens: { include: { historico: true } } } })).toEqual(frozen);
    await api().post(`${base}/desarquivar`).set(auth(admin)).expect(200);
    expect((await api().get(base).set(auth(admin)).expect(200)).body).toEqual(expect.objectContaining({ status: 'CONCLUIDO', arquivada: false }));
  });

  it('retains terminal evidence against raw SQL mutation', async () => {
    const template = await api().post('/api/v1/admin/pop/templates').set(auth(admin)).send({ nome: '122 SQL', tipo: 'OPERACIONAL', passos: [] }).expect(201);
    const list = await api().post('/api/v1/admin/pop/listas').set(auth(admin)).send({ nome: '122 SQL lista', templateIds: [template.body.id], publico: true }).expect(201);
    const run = await api().post(`/api/v1/collaborator/pop/listas/${list.body.id}/execucoes`).set(auth(collaborator)).expect(201);
    const item = run.body.itens[0];
    await api().put(`/api/v1/collaborator/pop/listas/execucoes/${run.body.id}/itens/${item.id}`).set(auth(collaborator)).send({ concluido: true }).expect(200);
    await api().put(`/api/v1/collaborator/pop/listas/execucoes/${run.body.id}/concluir`).set(auth(collaborator)).expect(200);
    await api().post(`/api/v1/admin/pop/execucoes-listas/${run.body.id}/arquivar`).set(auth(admin)).expect(200);
    const history = await prisma.pOPListaExecucaoItemHistorico.findFirstOrThrow({ where: { itemId: item.id } });
    for (const sql of [
      `UPDATE pop_lista_execucoes SET arquivada_em = CURRENT_TIMESTAMP WHERE id = ${run.body.id}`,
      `UPDATE pop_lista_execucoes SET snapshot = '{}'::jsonb WHERE id = ${run.body.id}`,
      `UPDATE pop_lista_execucoes SET status = 'CANCELADO' WHERE id = ${run.body.id}`,
    ]) await prisma.$transaction(async tx => {
      await tx.$executeRaw`SELECT set_config('app.pop_archive_transition', 'on', true)`;
      await expect(tx.$executeRawUnsafe(sql)).rejects.toThrow();
    });
    await expect(prisma.$executeRawUnsafe(`DELETE FROM pop_lista_execucoes WHERE id = ${run.body.id}`)).rejects.toThrow();
    await expect(prisma.$executeRawUnsafe(`UPDATE pop_lista_execucao_itens SET concluido = false WHERE id = ${item.id}`)).rejects.toThrow();
    await expect(prisma.$executeRawUnsafe(`DELETE FROM pop_lista_execucao_itens WHERE id = ${item.id}`)).rejects.toThrow();
    await expect(prisma.$executeRawUnsafe(`UPDATE pop_lista_execucao_item_historico SET dados = '{}'::jsonb WHERE id = ${history.id}`)).rejects.toThrow();
    await expect(prisma.$executeRawUnsafe(`DELETE FROM pop_lista_execucao_item_historico WHERE id = ${history.id}`)).rejects.toThrow();
    const adminHistory = await prisma.pOPListaExecucaoHistorico.findFirstOrThrow({ where: { execucaoId: run.body.id } });
    await expect(prisma.$executeRawUnsafe(`UPDATE pop_lista_execucao_historico SET acao = 'X' WHERE id = ${adminHistory.id}`)).rejects.toThrow();
    await expect(prisma.$executeRawUnsafe(`DELETE FROM pop_lista_execucao_historico WHERE id = ${adminHistory.id}`)).rejects.toThrow();
  });
});
