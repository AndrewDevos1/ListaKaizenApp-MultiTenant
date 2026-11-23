import { INestApplication } from '@nestjs/common';
import { PrismaClient, StatusPedido, StatusSubmissao, UserRole } from '@prisma/client';
import { randomUUID } from 'crypto';
import { api, bearer, bootApp, describeDb, login, mkTenant, mkUser } from './helpers/e2e-app';

describeDb('E2E contagem sem compra (PostgreSQL)', () => {
  let app: INestApplication;
  let prisma: PrismaClient;
  let admin: string, colab: string, semLista: string, outroTenant: string;
  let restauranteId: number, colaboradorId: number;

  const post = (token: string, path: string, body: object = {}) => api(app).post(`/api/v1${path}`).set(bearer(token)).send(body);
  const get = (token: string, path: string) => api(app).get(`/api/v1${path}`).set(bearer(token));

  async function lista(nome: string, minimo = 10, atual = minimo) {
    const l = await prisma.lista.create({ data: { nome, restauranteId, colaboradores: { create: { usuarioId: colaboradorId } } } });
    const item = await prisma.item.create({ data: { nome, unidadeMedida: 'un', restauranteId } });
    const ref = await prisma.listaItemRef.create({ data: { listaId: l.id, itemId: item.id, quantidadeMinima: minimo, quantidadeAtual: atual } });
    return { l, item, ref };
  }

  beforeAll(async () => {
    ({ app, prisma } = await bootApp());
    const tenant = await mkTenant(prisma, 'Sem compra');
    restauranteId = tenant.id;
    const outro = await mkTenant(prisma, 'Outro sem compra');
    const usuarios = await Promise.all([
      mkUser(prisma, 'Admin sem compra', UserRole.ADMIN, restauranteId),
      mkUser(prisma, 'Colaborador sem compra', UserRole.COLLABORATOR, restauranteId),
      mkUser(prisma, 'Sem lista sem compra', UserRole.COLLABORATOR, restauranteId),
      mkUser(prisma, 'Outro tenant sem compra', UserRole.COLLABORATOR, outro.id),
    ]);
    colaboradorId = usuarios[1].id;
    [admin, colab, semLista, outroTenant] = await Promise.all(usuarios.map((u) => login(app, u.email)));
  });

  afterAll(async () => { await app?.close(); await prisma?.$disconnect(); });

  it('conclui direto sem pedido, persiste comprovante e recarrega histórico/detalhe', async () => {
    const { l, item, ref } = await lista('Direta sem compra');
    const response = await post(colab, `/collaborator/listas/${l.id}/concluir-contagem`, { itens: [{ itemRefId: ref.id, quantidadeAtual: 12 }] });
    expect(response.status).toBe(201);
    expect(response.body).toMatchObject({ status: 'CONCLUIDO_SEM_COMPRA', pedidos: [] });
    const id = response.body.id as number;
    const persisted = await prisma.submissao.findUniqueOrThrow({ where: { id }, include: { pedidos: true, comprovanteSemCompra: true } });
    expect(persisted).toMatchObject({ listaId: l.id, usuarioId: colaboradorId, restauranteId, status: 'CONCLUIDO_SEM_COMPRA', pedidos: [] });
    expect(persisted.comprovanteSemCompra?.snapshot).toMatchObject({ status: 'CONCLUIDO_SEM_COMPRA', itens: [expect.objectContaining({ itemId: item.id, quantidadeAtual: 12, quantidadeMinima: 10 })] });

    const retry = await post(colab, `/collaborator/listas/${l.id}/concluir-contagem`, { itens: [{ itemRefId: ref.id, quantidadeAtual: 999 }] });
    expect(retry.status).toBe(201);
    expect(retry.body).toEqual(response.body);
    expect(await prisma.comprovanteContagemSemCompra.count({ where: { submissaoId: id } })).toBe(1);
    expect(await get(colab, '/collaborator/submissoes')).toMatchObject({ status: 200 });
    expect((await get(colab, `/collaborator/submissoes/${id}`)).body.comprovanteSemCompra.snapshot).toMatchObject({ status: 'CONCLUIDO_SEM_COMPRA' });
    expect((await get(admin, `/admin/submissoes/${id}`)).body.comprovanteSemCompra.snapshot).toMatchObject({ status: 'CONCLUIDO_SEM_COMPRA' });
  });

  it('rejeita payload vazio sem criar submissão, comprovante ou alterar estoque', async () => {
    const { l, ref } = await lista('Payload vazio sem compra');
    const before = await prisma.listaItemRef.findUniqueOrThrow({ where: { id: ref.id } });

    expect((await post(colab, `/collaborator/listas/${l.id}/concluir-contagem`, { itens: [] })).status).toBe(400);
    expect(await prisma.listaItemRef.findUnique({ where: { id: ref.id } })).toEqual(before);
    expect(await prisma.submissao.count({ where: { listaId: l.id } })).toBe(0);
    expect(await prisma.comprovanteContagemSemCompra.count({ where: { submissao: { listaId: l.id } } })).toBe(0);
  });

  it('nega não autenticado, não atribuído e outro tenant sem escrita', async () => {
    const { l, ref } = await lista('Autorização sem compra');
    const body = { itens: [{ itemRefId: ref.id, quantidadeAtual: 10 }] };
    expect((await api(app).post(`/api/v1/collaborator/listas/${l.id}/concluir-contagem`).send(body)).status).toBe(401);
    expect((await post(semLista, `/collaborator/listas/${l.id}/concluir-contagem`, body)).status).toBe(404);
    expect((await post(outroTenant, `/collaborator/listas/${l.id}/concluir-contagem`, body)).status).toBe(404);
    expect(await prisma.submissao.count({ where: { listaId: l.id } })).toBe(0);
    expect(await prisma.comprovanteContagemSemCompra.count({ where: { submissao: { listaId: l.id } } })).toBe(0);
  });

  it('rejeita lista removida para colaborador atribuído sem alterar refs, submissão ou comprovante', async () => {
    const { l, ref } = await lista('Removida sem compra');
    await prisma.lista.update({ where: { id: l.id }, data: { deletado: true } });
    const before = await prisma.listaItemRef.findUniqueOrThrow({ where: { id: ref.id } });

    expect((await post(colab, `/collaborator/listas/${l.id}/concluir-contagem`, { itens: [{ itemRefId: ref.id, quantidadeAtual: 12 }] })).status).toBe(404);
    expect(await prisma.listaItemRef.findUnique({ where: { id: ref.id } })).toEqual(before);
    expect(await prisma.submissao.count({ where: { listaId: l.id } })).toBe(0);
    expect(await prisma.comprovanteContagemSemCompra.count({ where: { submissao: { listaId: l.id } } })).toBe(0);
  });

  it('rejeita estoque abaixo do mínimo ou threshold/fardo sem alterar estoque, submissão ou comprovante', async () => {
    const abaixo = await lista('Abaixo sem compra');
    const before = await prisma.listaItemRef.findUniqueOrThrow({ where: { id: abaixo.ref.id } });
    expect((await post(colab, `/collaborator/listas/${abaixo.l.id}/concluir-contagem`, { itens: [{ itemRefId: abaixo.ref.id, quantidadeAtual: 9 }] })).status).toBe(422);
    expect(await prisma.listaItemRef.findUnique({ where: { id: abaixo.ref.id } })).toEqual(before);
    expect(await prisma.submissao.count({ where: { listaId: abaixo.l.id } })).toBe(0);

    const fardo = await lista('Fardo sem compra');
    await prisma.listaItemRef.update({ where: { id: fardo.ref.id }, data: { usaThreshold: true, qtdFardo: 12 } });
    expect((await post(colab, `/collaborator/listas/${fardo.l.id}/concluir-contagem`, { itens: [{ itemRefId: fardo.ref.id, quantidadeAtual: 9 }] })).status).toBe(422);
    expect((await prisma.listaItemRef.findUniqueOrThrow({ where: { id: fardo.ref.id } })).quantidadeAtual).toBe(10);
    expect(await prisma.submissao.count({ where: { listaId: fardo.l.id } })).toBe(0);
    expect(await prisma.comprovanteContagemSemCompra.count({ where: { submissao: { listaId: { in: [abaixo.l.id, fardo.l.id] } } } })).toBe(0);
  });

  it('serializa concluir direto e submeter: um terminal sem compra, sem pedido duplicado', async () => {
    const { l, ref } = await lista('Corrida sem compra');
    const [direto, submit] = await Promise.all([
      post(colab, `/collaborator/listas/${l.id}/concluir-contagem`, { itens: [{ itemRefId: ref.id, quantidadeAtual: 10 }] }),
      post(colab, `/collaborator/listas/${l.id}/submeter`),
    ]);
    expect([direto.status, submit.status]).toEqual([201, 201]);
    expect(direto.body.id).toBe(submit.body.id);
    const subs = await prisma.submissao.findMany({ where: { listaId: l.id }, include: { pedidos: true, comprovanteSemCompra: true } });
    expect(subs).toHaveLength(1);
    expect(subs[0]).toMatchObject({ status: 'CONCLUIDO_SEM_COMPRA', pedidos: [] });
    expect(subs[0].comprovanteSemCompra).toBeTruthy();
  });

  it('serializa contagem parcial e recebimento sem perder saldo; retry obsoleto conflita', async () => {
    const { l, item, ref } = await lista('Parcial concorrente', 10, 10);
    const sub = await prisma.submissao.create({
      data: { listaId: l.id, usuarioId: colaboradorId, restauranteId, status: StatusSubmissao.APROVADO },
    });
    const pedido = await prisma.pedido.create({
      data: { submissaoId: sub.id, itemId: item.id, qtdSolicitada: 5, status: StatusPedido.APROVADO },
    });
    const [contagem, recebimento] = await Promise.all([
      api(app).put(`/api/v1/collaborator/listas/${l.id}/estoque`).set(bearer(colab)).send({
        itens: [{ itemRefId: ref.id, quantidadeAtual: 7, quantidadeEsperada: 10 }],
      }),
      post(colab, `/collaborator/submissoes/${sub.id}/recebimento`, {
        itensConfirmados: [pedido.id],
      }).set('Idempotency-Key', randomUUID()),
    ]);
    expect(recebimento.status).toBe(201);
    expect([200, 409]).toContain(contagem.status);
    expect((await prisma.recebimento.count({ where: { submissaoId: sub.id } }))).toBe(1);
    expect((await prisma.listaItemRef.findUniqueOrThrow({ where: { id: ref.id } })).quantidadeAtual)
      .toBe(contagem.status === 200 ? 12 : 15);

    const retry = await api(app).put(`/api/v1/collaborator/listas/${l.id}/estoque`).set(bearer(colab)).send({
      itens: [{ itemRefId: ref.id, quantidadeAtual: 7, quantidadeEsperada: 10 }],
    });
    expect(retry.status).toBe(409);
    expect((await prisma.listaItemRef.findUniqueOrThrow({ where: { id: ref.id } })).quantidadeAtual)
      .toBe(contagem.status === 200 ? 12 : 15);
  });

  it('não permite ações administrativas em conclusão sem compra', async () => {
    const { l, ref } = await lista('Terminal sem compra');
    const done = await post(colab, `/collaborator/listas/${l.id}/concluir-contagem`, { itens: [{ itemRefId: ref.id, quantidadeAtual: 10 }] });
    const id = done.body.id as number;
    const actions = await Promise.all([
      post(admin, `/admin/submissoes/${id}/aprovar`),
      post(admin, `/admin/submissoes/${id}/rejeitar`),
      api(app).put(`/api/v1/admin/submissoes/${id}/reverter`).set(bearer(admin)),
      api(app).put(`/api/v1/admin/submissoes/${id}/arquivar`).set(bearer(admin)),
    ]);
    expect(actions.map((r) => r.status)).toEqual([400, 400, 400, 400]);
    expect(await prisma.submissao.findUnique({ where: { id } })).toMatchObject({ status: 'CONCLUIDO_SEM_COMPRA', arquivada: false });
    expect(await prisma.pedido.count({ where: { submissaoId: id } })).toBe(0);
  });
});
