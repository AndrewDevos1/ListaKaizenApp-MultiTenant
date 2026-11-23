import { randomUUID } from 'crypto';
import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { PrismaClient, StatusPedido, StatusSubmissao, UserRole } from '@prisma/client';
import * as request from 'supertest';
import * as bcrypt from 'bcrypt';
import { AppModule } from '../src/app.module';
import {
  createSchemaName,
  prepareIsolatedDatabase,
  truncateAllTables,
} from './helpers/e2e-db';

jest.setTimeout(120000);

describe('Fluxo E2E — colaborador -> submissao -> admin', () => {
  let app: INestApplication;
  let prisma: PrismaClient;

  let listaId: number;
  let areaId: number;
  let submissaoId: number;
  let adminEmail: string;
  let collabEmail: string;
  let collabSemListaEmail: string;
  let collabOutroRestauranteEmail: string;
  let collabOutroRestauranteId: number;
  let itemOutroRestauranteId: number;
  let submissaoOutroRestauranteId: number;
  const senha = 'admin123';
  const schema = process.env.E2E_DB_SCHEMA || createSchemaName('e2e_fluxo_submissao');

  beforeAll(async () => {
    if (!process.env.DATABASE_URL) {
      throw new Error('DATABASE_URL não configurada para testes E2E');
    }

    prepareIsolatedDatabase(process.env.DATABASE_URL, schema);

    prisma = new PrismaClient();
    await prisma.$connect();
    await truncateAllTables(prisma);

    const restaurante = await prisma.restaurante.create({
      data: { nome: 'Restaurante E2E' },
    });

    const outroRestaurante = await prisma.restaurante.create({
      data: { nome: 'Restaurante E2E 2' },
    });

    const senhaHash = await bcrypt.hash(senha, 10);
    adminEmail = `admin.e2e.${Date.now()}@kaizen.test`;
    collabEmail = `collab.e2e.${Date.now()}@kaizen.test`;
    collabSemListaEmail = `collab.sem.lista.${Date.now()}@kaizen.test`;

    const admin = await prisma.usuario.create({
      data: {
        nome: 'Admin E2E',
        email: adminEmail,
        senha: senhaHash,
        role: UserRole.ADMIN,
        aprovado: true,
        ativo: true,
        restauranteId: restaurante.id,
      },
    });

    const colaborador = await prisma.usuario.create({
      data: {
        nome: 'Colaborador E2E',
        email: collabEmail,
        senha: senhaHash,
        role: UserRole.COLLABORATOR,
        aprovado: true,
        ativo: true,
        restauranteId: restaurante.id,
      },
    });

    await prisma.usuario.create({
      data: {
        nome: 'Colaborador Sem Lista',
        email: collabSemListaEmail,
        senha: senhaHash,
        role: UserRole.COLLABORATOR,
        aprovado: true,
        ativo: true,
        restauranteId: restaurante.id,
      },
    });

    collabOutroRestauranteEmail = `collab.outro.${Date.now()}@kaizen.test`;
    const colaboradorOutroRestaurante = await prisma.usuario.create({
      data: {
        nome: 'Colaborador Outro Restaurante',
        email: collabOutroRestauranteEmail,
        senha: senhaHash,
        role: UserRole.COLLABORATOR,
        aprovado: true,
        ativo: true,
        restauranteId: outroRestaurante.id,
      },
    });
    collabOutroRestauranteId = colaboradorOutroRestaurante.id;

    const lista = await prisma.lista.create({
      data: {
        nome: 'Lista E2E',
        restauranteId: restaurante.id,
      },
    });
    listaId = lista.id;

    const area = await prisma.area.create({
      data: {
        nome: 'Area E2E',
        restauranteId: restaurante.id,
      },
    });
    areaId = area.id;

    await prisma.listaColaborador.create({
      data: {
        listaId: lista.id,
        usuarioId: colaborador.id,
      },
    });

    const item = await prisma.item.create({
      data: {
        nome: 'Tomate E2E',
        unidadeMedida: 'kg',
        restauranteId: restaurante.id,
      },
    });

    await prisma.listaItemRef.create({
      data: {
        listaId: lista.id,
        itemId: item.id,
        quantidadeMinima: 10,
        quantidadeAtual: 4,
        usaThreshold: true,
      },
    });

    const listaOutroRestaurante = await prisma.lista.create({
      data: {
        nome: 'Lista Outro Restaurante',
        restauranteId: outroRestaurante.id,
      },
    });

    const itemOutroRestaurante = await prisma.item.create({
      data: {
        nome: 'Cebola E2E',
        unidadeMedida: 'kg',
        restauranteId: outroRestaurante.id,
      },
    });
    itemOutroRestauranteId = itemOutroRestaurante.id;

    const submissaoOutroRestaurante = await prisma.submissao.create({
      data: {
        listaId: listaOutroRestaurante.id,
        usuarioId: colaboradorOutroRestaurante.id,
        restauranteId: outroRestaurante.id,
        status: StatusSubmissao.APROVADO,
        pedidos: {
          create: [
            {
              itemId: itemOutroRestaurante.id,
              qtdSolicitada: 5,
              status: StatusPedido.APROVADO,
            },
          ],
        },
      },
    });
    submissaoOutroRestauranteId = submissaoOutroRestaurante.id;

    // Garante que o setup realmente criou o cenário mínimo esperado.
    const sanity = await prisma.lista.findUnique({
      where: { id: lista.id },
      include: { itensRef: true, colaboradores: true },
    });
    expect(sanity?.itensRef.length).toBe(1);
    expect(sanity?.colaboradores.length).toBe(1);
    expect(admin.id).toBeGreaterThan(0);

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.setGlobalPrefix('api');
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
  });

  afterAll(async () => {
    if (app) await app.close();
    if (prisma) {
      await truncateAllTables(prisma);
      await prisma.$disconnect();
    }
  });

  it('deve bloquear vinculo de colaborador de outro restaurante na lista', async () => {
    const adminLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: adminEmail, senha })
      .expect(201);

    const adminToken = adminLogin.body.accessToken as string;

    await request(app.getHttpServer())
      .post(`/api/v1/listas/${listaId}/colaboradores`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ usuarioId: collabOutroRestauranteId })
      .expect(404);
  });

  it('deve bloquear setColaboradores da area com colaborador de outro restaurante', async () => {
    const adminLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: adminEmail, senha })
      .expect(201);

    const adminToken = adminLogin.body.accessToken as string;

    await request(app.getHttpServer())
      .post(`/api/v1/areas/${areaId}/colaboradores`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ colaboradorIds: [collabOutroRestauranteId] })
      .expect(404);
  });

  it('deve bloquear criacao de lista rapida com item de outro restaurante', async () => {
    const collabLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: collabEmail, senha })
      .expect(201);

    const collabToken = collabLogin.body.accessToken as string;

    await request(app.getHttpServer())
      .post('/api/v1/collaborator/listas-rapidas')
      .set('Authorization', `Bearer ${collabToken}`)
      .send({
        nome: 'Lista Rapida Invalida',
        itens: [
          {
            nome: 'Item Outro Tenant',
            itemId: itemOutroRestauranteId,
            quantidade: 1,
            unidade: 'kg',
          },
        ],
      })
      .expect(404);
  });

  it('deve bloquear submissao de lista para colaborador nao atribuido', async () => {
    const collabSemListaLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: collabSemListaEmail, senha })
      .expect(201);

    const collabSemListaToken = collabSemListaLogin.body.accessToken as string;

    await request(app.getHttpServer())
      .post(`/api/v1/collaborator/listas/${listaId}/submeter`)
      .set('Authorization', `Bearer ${collabSemListaToken}`)
      .expect(404);
  });

  it('deve bloquear criacao de checklist com submissao de outro restaurante', async () => {
    const adminLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: adminEmail, senha })
      .expect(201);

    const adminToken = adminLogin.body.accessToken as string;

    await request(app.getHttpServer())
      .post('/api/v1/admin/checklists')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ submissaoId: submissaoOutroRestauranteId })
      .expect(404);
  });

  it('deve bloquear criacao de cotacao com submissao de outro restaurante', async () => {
    const adminLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: adminEmail, senha })
      .expect(201);

    const adminToken = adminLogin.body.accessToken as string;

    await request(app.getHttpServer())
      .post('/api/v1/admin/cotacoes')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ titulo: 'Cotacao invalida', submissaoIds: [submissaoOutroRestauranteId] })
      .expect(404);
  });

  it('cancela pendente, preserva histórico, permite novo envio e bloqueia outros atores', async () => {
    const collabToken = (await request(app.getHttpServer())
      .post('/api/v1/auth/login').send({ email: collabEmail, senha }).expect(201)).body.accessToken as string;
    const outroToken = (await request(app.getHttpServer())
      .post('/api/v1/auth/login').send({ email: collabOutroRestauranteEmail, senha }).expect(201)).body.accessToken as string;
    const adminToken = (await request(app.getHttpServer())
      .post('/api/v1/auth/login').send({ email: adminEmail, senha }).expect(201)).body.accessToken as string;

    const criada = await request(app.getHttpServer())
      .post(`/api/v1/collaborator/listas/${listaId}/submeter`)
      .set('Authorization', `Bearer ${collabToken}`).expect(201);
    const id = criada.body.id as number;

    await request(app.getHttpServer())
      .post(`/api/v1/collaborator/submissoes/${id}/cancelar`)
      .set('Authorization', `Bearer ${outroToken}`).send({ motivo: 'indevido' }).expect(404);
    await request(app.getHttpServer())
      .post(`/api/v1/collaborator/submissoes/${id}/cancelar`)
      .set('Authorization', `Bearer ${adminToken}`).send({ motivo: 'indevido' }).expect(403);

    const cancelada = await request(app.getHttpServer())
      .post(`/api/v1/collaborator/submissoes/${id}/cancelar`)
      .set('Authorization', `Bearer ${collabToken}`).send({ motivo: '  ajuste  ' }).expect(201);
    expect(cancelada.body).toMatchObject({ status: StatusSubmissao.CANCELADO, motivoCancelamento: 'ajuste' });
    expect(cancelada.body.pedidos.map((p: { status: StatusPedido }) => p.status)).toEqual([StatusPedido.REJEITADO]);
    expect(await prisma.appLog.count({ where: { entidade: 'Submissao', entidadeId: id, acao: 'CANCELAR_SUBMISSAO' } })).toBe(1);

    await request(app.getHttpServer())
      .post(`/api/v1/collaborator/submissoes/${id}/cancelar`)
      .set('Authorization', `Bearer ${collabToken}`).send({}).expect(400);
    expect(await prisma.appLog.count({ where: { entidade: 'Submissao', entidadeId: id, acao: 'CANCELAR_SUBMISSAO' } })).toBe(1);

    const reenviada = await request(app.getHttpServer())
      .post(`/api/v1/collaborator/listas/${listaId}/submeter`)
      .set('Authorization', `Bearer ${collabToken}`).expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/admin/submissoes/${reenviada.body.id}/aprovar`)
      .set('Authorization', `Bearer ${adminToken}`).expect(201);
  });

  it('notifica somente admins ativos e aprovados, sem duplicar histórico paginado', async () => {
    const restaurante = await prisma.restaurante.findFirstOrThrow({ where: { nome: 'Restaurante E2E' } });
    const senhaHash = await bcrypt.hash(senha, 10);
    const adminAtivo = await prisma.usuario.create({ data: { nome: 'Admin ativo', email: `admin.ativo.${Date.now()}@kaizen.test`, senha: senhaHash, role: UserRole.ADMIN, aprovado: true, ativo: true, restauranteId: restaurante.id } });
    const adminInativo = await prisma.usuario.create({ data: { nome: 'Admin inativo', email: `admin.inativo.${Date.now()}@kaizen.test`, senha: senhaHash, role: UserRole.ADMIN, aprovado: true, ativo: false, restauranteId: restaurante.id } });
    const adminNaoAprovado = await prisma.usuario.create({ data: { nome: 'Admin não aprovado', email: `admin.nao.aprovado.${Date.now()}@kaizen.test`, senha: senhaHash, role: UserRole.ADMIN, aprovado: false, ativo: true, restauranteId: restaurante.id } });
    const collabToken = (await request(app.getHttpServer()).post('/api/v1/auth/login').send({ email: collabEmail, senha }).expect(201)).body.accessToken as string;
    const adminToken = (await request(app.getHttpServer()).post('/api/v1/auth/login').send({ email: adminEmail, senha }).expect(201)).body.accessToken as string;
    const adminAtivoToken = (await request(app.getHttpServer()).post('/api/v1/auth/login').send({ email: adminAtivo.email, senha }).expect(201)).body.accessToken as string;

    const enviada = await request(app.getHttpServer()).post(`/api/v1/collaborator/listas/${listaId}/submeter`).set('Authorization', `Bearer ${collabToken}`).expect(201);
    expect(enviada.body.id).toBeTruthy();
    await request(app.getHttpServer()).post(`/api/v1/collaborator/listas/${listaId}/submeter`).set('Authorization', `Bearer ${collabToken}`).expect(409);

    const normal = await prisma.notificacao.create({ data: { usuarioId: adminAtivo.id, restauranteId: restaurante.id, tipo: 'SUGESTAO_APROVADA', mensagem: 'Notificação normal', lida: false } });
    const pagina = await request(app.getHttpServer()).get('/api/v1/notificacoes?limit=1').set('Authorization', `Bearer ${adminAtivoToken}`).expect(200);
    expect(pagina.body.data).toHaveLength(1);
    expect(pagina.body.nextCursor).toEqual(expect.any(String));
    const primeiraId = pagina.body.data[0].id;
    const inseridaDepois = await prisma.notificacao.create({ data: { usuarioId: adminAtivo.id, restauranteId: restaurante.id, tipo: 'SUGESTAO_REJEITADA', mensagem: 'Inserida após página', lida: false } });
    const proxima = await request(app.getHttpServer()).get(`/api/v1/notificacoes?limit=20&cursor=${encodeURIComponent(pagina.body.nextCursor)}`).set('Authorization', `Bearer ${adminAtivoToken}`).expect(200);
    const esperadas = await prisma.notificacao.findMany({ where: { usuarioId: adminAtivo.id, restauranteId: restaurante.id, OR: [{ criadoEm: { lt: new Date(pagina.body.data[0].criadoEm) } }, { criadoEm: new Date(pagina.body.data[0].criadoEm), id: { lt: primeiraId } }] }, orderBy: [{ criadoEm: 'desc' }, { id: 'desc' }] });
    expect(proxima.body.data.map((n: { id: number }) => n.id)).toEqual(esperadas.map((n) => n.id));
    expect(proxima.body.data.map((n: { id: number }) => n.id)).not.toContain(inseridaDepois.id);
    await request(app.getHttpServer()).get('/api/v1/notificacoes?cursor=invalido').set('Authorization', `Bearer ${adminAtivoToken}`).expect(400);
    const todas = await request(app.getHttpServer()).get('/api/v1/notificacoes?limit=20').set('Authorization', `Bearer ${adminAtivoToken}`).expect(200);
    const notificacaoAdministrativa = todas.body.data.find((n: { tipo: string }) => n.tipo === 'SUBMISSAO_PENDENTE');
    expect(notificacaoAdministrativa).toMatchObject({ usuarioId: expect.any(Number), referenciaId: enviada.body.id, deepLink: `/admin/submissoes/${enviada.body.id}`, lida: false });
    expect(await prisma.notificacao.count({ where: { referenciaId: enviada.body.id } })).toBe(2);
    expect(await prisma.notificacao.count({ where: { usuarioId: adminInativo.id, referenciaId: enviada.body.id } })).toBe(0);
    expect(await prisma.notificacao.count({ where: { usuarioId: adminNaoAprovado.id, referenciaId: enviada.body.id } })).toBe(0);
    expect(await prisma.notificacao.findFirst({ where: { usuarioId: adminAtivo.id, referenciaId: enviada.body.id } })).toBeTruthy();

    await prisma.usuario.update({ where: { id: adminAtivo.id }, data: { role: UserRole.COLLABORATOR } });
    const rebaixado = await request(app.getHttpServer()).get('/api/v1/notificacoes?limit=20').set('Authorization', `Bearer ${adminAtivoToken}`).expect(200);
    expect(rebaixado.body.data.some((n: { tipo: string }) => n.tipo === 'SUBMISSAO_PENDENTE')).toBe(false);
    expect(rebaixado.body.data.some((n: { mensagem: string }) => n.mensagem === 'Notificação normal')).toBe(true);
    await request(app.getHttpServer()).get('/api/v1/notificacoes/count').set('Authorization', `Bearer ${adminAtivoToken}`).expect(200).expect(({ body }: { body: { count: number } }) => expect(body.count).toBeGreaterThanOrEqual(1));
    await request(app.getHttpServer()).put(`/api/v1/notificacoes/${notificacaoAdministrativa.id}/lida`).set('Authorization', `Bearer ${adminAtivoToken}`).expect(404);
    await request(app.getHttpServer()).put('/api/v1/notificacoes/marcar-todas').set('Authorization', `Bearer ${adminAtivoToken}`).expect(200);
    expect((await prisma.notificacao.findUniqueOrThrow({ where: { id: normal.id } })).lida).toBe(true);
    expect((await prisma.notificacao.findUniqueOrThrow({ where: { id: notificacaoAdministrativa.id } })).lida).toBe(false);
    await request(app.getHttpServer()).delete('/api/v1/notificacoes/limpar').set('Authorization', `Bearer ${adminAtivoToken}`).expect(200);
    expect(await prisma.notificacao.findUnique({ where: { id: normal.id } })).toBeNull();
    expect(await prisma.notificacao.findUnique({ where: { id: notificacaoAdministrativa.id } })).not.toBeNull();

    const outroToken = (await request(app.getHttpServer()).post('/api/v1/auth/login').send({ email: collabOutroRestauranteEmail, senha }).expect(201)).body.accessToken as string;
    await request(app.getHttpServer()).get('/api/v1/notificacoes').set('Authorization', `Bearer ${outroToken}`).expect(200).expect(({ body }: { body: { data: unknown[] } }) => expect(body.data).toHaveLength(0));
    await request(app.getHttpServer()).post(`/api/v1/admin/submissoes/${enviada.body.id}/aprovar`).set('Authorization', `Bearer ${adminToken}`).expect(201);
  });

  it('deve executar o fluxo completo de submissao e aprovacao', async () => {
    const collabLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: collabEmail, senha })
      .expect(201);

    const collabToken = collabLogin.body.accessToken as string;
    expect(collabToken).toBeTruthy();

    const submitRes = await request(app.getHttpServer())
      .post(`/api/v1/collaborator/listas/${listaId}/submeter`)
      .set('Authorization', `Bearer ${collabToken}`)
      .expect(201);

    submissaoId = submitRes.body.id;
    expect(submitRes.body.status).toBe(StatusSubmissao.PENDENTE);
    expect(submitRes.body.pedidos).toHaveLength(1);
    expect(submitRes.body.pedidos[0].qtdSolicitada).toBe(6);

    const adminLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: adminEmail, senha })
      .expect(201);

    const adminToken = adminLogin.body.accessToken as string;
    expect(adminToken).toBeTruthy();

    const listRes = await request(app.getHttpServer())
      .get('/api/v1/admin/submissoes')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);

    const registrada = listRes.body.find(
      (s: { id: number; status: StatusSubmissao }) => s.id === submissaoId,
    );
    expect(registrada).toBeDefined();
    expect(registrada.status).toBe(StatusSubmissao.PENDENTE);

    const approveRes = await request(app.getHttpServer())
      .post(`/api/v1/admin/submissoes/${submissaoId}/aprovar`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(201);

    expect(approveRes.body.status).toBe(StatusSubmissao.APROVADO);
    expect(approveRes.body.pedidos[0].status).toBe(StatusPedido.APROVADO);

    const collabView = await request(app.getHttpServer())
      .get(`/api/v1/collaborator/submissoes/${submissaoId}`)
      .set('Authorization', `Bearer ${collabToken}`)
      .expect(200);

    expect(collabView.body.status).toBe(StatusSubmissao.APROVADO);
    expect(collabView.body.pedidos[0].status).toBe(StatusPedido.APROVADO);

    const confirmacaoColab = await request(app.getHttpServer())
      .post(`/api/v1/collaborator/submissoes/${submissaoId}/recebimento`)
      .set('Authorization', `Bearer ${collabToken}`)
      .set('Idempotency-Key', randomUUID())
      .send({
        itensConfirmados: [collabView.body.pedidos[0].id],
        observacoes: 'Recebido integralmente',
      })
      .expect(201);

    expect(confirmacaoColab.body.submissaoId).toBe(submissaoId);
    expect(confirmacaoColab.body.confirmadoPorId).toBeTruthy();
    expect(confirmacaoColab.body.itens).toHaveLength(1);
    expect(confirmacaoColab.body.itens[0].confirmado).toBe(true);

    const recebimentoColab = await request(app.getHttpServer())
      .get(`/api/v1/collaborator/submissoes/${submissaoId}/recebimento`)
      .set('Authorization', `Bearer ${collabToken}`)
      .expect(200);

    expect(recebimentoColab.body.id).toBe(confirmacaoColab.body.id);
    expect(recebimentoColab.body.confirmadoPor).toBeDefined();

    const confirmacaoAdmin = await request(app.getHttpServer())
      .post(`/api/v1/admin/submissoes/${submissaoId}/recebimento`)
      .set('Authorization', `Bearer ${adminToken}`)
      .set('Idempotency-Key', randomUUID())
      .send({ itensConfirmados: [collabView.body.pedidos[0].id] })
      .expect(201);

    // Mesma seleção: replay semântico, sem reaplicar saldo.
    expect(confirmacaoAdmin.body.replay).toBe(true);
    expect(confirmacaoAdmin.body.id).toBe(confirmacaoColab.body.id);

    await request(app.getHttpServer())
      .delete(`/api/v1/admin/submissoes/${submissaoId}/recebimento`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);

    // Desfazer preserva o recebimento (marcado como desfeito).
    const preservado = await request(app.getHttpServer())
      .get(`/api/v1/admin/submissoes/${submissaoId}/recebimento`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(preservado.body.desfeitoEm).toBeTruthy();

    await prisma.submissao.update({
      where: { id: submissaoId },
      data: { status: StatusSubmissao.CANCELADO },
    });

    await request(app.getHttpServer())
      .get(`/api/v1/collaborator/submissoes/${submissaoId}/recebimento`)
      .set('Authorization', `Bearer ${collabToken}`)
      .expect(400);
    await request(app.getHttpServer())
      .get(`/api/v1/admin/submissoes/${submissaoId}/recebimento`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(400);
    await request(app.getHttpServer())
      .delete(`/api/v1/admin/submissoes/${submissaoId}/recebimento`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(400);
  });
});
