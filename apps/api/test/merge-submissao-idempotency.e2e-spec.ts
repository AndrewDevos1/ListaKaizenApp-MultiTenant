import { randomUUID } from 'crypto';
import { StatusPedido, StatusSubmissao, UserRole } from '@prisma/client';
import { api, bearer, bootApp, describeDb, login, mkTenant, mkUser } from './helpers/e2e-app';

describeDb('Merge submissão Idempotency-Key E2E', () => {
  let app: Awaited<ReturnType<typeof bootApp>>['app'];
  let prisma: Awaited<ReturnType<typeof bootApp>>['prisma'];
  let token: string;
  let submissaoIds: number[];

  beforeAll(async () => {
    ({ app, prisma } = await bootApp());
    const restaurante = await mkTenant(prisma, 'merge-idempotency');
    const admin = await mkUser(prisma, 'admin.merge.idempotency', UserRole.ADMIN, restaurante.id);
    token = await login(app, admin.email);
    const item = await prisma.item.create({ data: { nome: 'Item merge', unidadeMedida: 'UN', restauranteId: restaurante.id } });
    submissaoIds = await Promise.all([1, 2, 3, 4].map(async (n) => {
      const lista = await prisma.lista.create({ data: { nome: `Lista ${n}`, restauranteId: restaurante.id } });
      const submissao = await prisma.submissao.create({
        data: {
          listaId: lista.id,
          usuarioId: admin.id,
          restauranteId: restaurante.id,
          status: StatusSubmissao.APROVADO,
          pedidos: { create: { itemId: item.id, qtdSolicitada: n, status: StatusPedido.APROVADO } },
        },
      });
      return submissao.id;
    }));
  });

  afterAll(async () => {
    await app?.close();
    await prisma?.$disconnect();
  });

  const merge = (key: string, ids: number[], titulo: string) => api(app)
    .post('/api/v1/admin/submissoes/merge-whatsapp')
    .set(bearer(token))
    .set('Idempotency-Key', key)
    .send({ submissaoIds: ids, titulo });

  it('retorna 409, nunca P2002/500, para payloads concorrentes com mesma chave', async () => {
    const key = randomUUID();
    const respostas = await Promise.all([
      merge(key, submissaoIds.slice(0, 2), 'Pedido A'),
      merge(key, submissaoIds.slice(2, 4), 'Pedido B'),
    ]);

    expect(respostas.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(respostas.find((r) => r.status === 409)?.body.message).toContain('Idempotency-Key');
    expect(respostas.every((r) => r.status !== 500)).toBe(true);
    expect(await prisma.mesclagemSubmissao.count({ where: { chaveIdempotencia: key } })).toBe(1);
  });

  it('reproduz limpa e concorrentemente o mesmo payload', async () => {
    const key = randomUUID();
    const respostas = await Promise.all([
      merge(key, submissaoIds.slice(0, 2), 'Pedido igual'),
      merge(key, submissaoIds.slice(0, 2), 'Pedido igual'),
    ]);

    expect(respostas.map((r) => r.status)).toEqual([201, 201]);
    expect(respostas.map((r) => r.body.replay).sort()).toEqual([false, true]);
    expect(respostas[0].body.id).toBe(respostas[1].body.id);
  });
});
