import { INestApplication } from '@nestjs/common';
import { PrismaClient, UserRole } from '@prisma/client';
import {
  api,
  bootApp,
  describeDb,
  login,
  mkTenant,
  mkUser,
} from './helpers/e2e-app';

describeDb('listas #70 hierarquia (HTTP + PostgreSQL real)', () => {
  let app: INestApplication;
  let prisma: PrismaClient;
  let tokenA: string;
  let tokenB: string;
  let restauranteAId: number;
  let restauranteBId: number;
  let colaboradorId: number;

  beforeAll(async () => {
    ({ app, prisma } = await bootApp());
    const [restauranteA, restauranteB] = await Promise.all([
      mkTenant(prisma, 'Hierarquia A'),
      mkTenant(prisma, 'Hierarquia B'),
    ]);
    restauranteAId = restauranteA.id;
    restauranteBId = restauranteB.id;
    const [adminA, adminB, colaborador] = await Promise.all([
      mkUser(prisma, 'Admin Hierarquia A', UserRole.ADMIN, restauranteAId),
      mkUser(prisma, 'Admin Hierarquia B', UserRole.ADMIN, restauranteBId),
      mkUser(prisma, 'Colaborador Hierarquia A', UserRole.COLLABORATOR, restauranteAId),
    ]);
    colaboradorId = colaborador.id;
    tokenA = await login(app, adminA.email);
    tokenB = await login(app, adminB.email);
  });

  afterAll(async () => {
    await app?.close();
    await prisma?.$disconnect();
  });

  it('persiste duas sublistas, recarrega hierarquia e preserva refs, saldo e colaboradores', async () => {
    const pai = await prisma.lista.create({
      data: { nome: 'Mãe', restauranteId: restauranteAId },
    });
    const item = await prisma.item.create({
      data: { nome: 'Item filho', unidadeMedida: 'UN', restauranteId: restauranteAId },
    });
    const filhaUm = await prisma.lista.create({
      data: {
        nome: 'Filha um',
        restauranteId: restauranteAId,
        colaboradores: { create: { usuarioId: colaboradorId } },
        itensRef: { create: { itemId: item.id, quantidadeAtual: 7, quantidadeMinima: 3 } },
      },
    });
    const filhaDois = await prisma.lista.create({
      data: { nome: 'Filha dois', restauranteId: restauranteAId },
    });

    await api(app).post(`/api/v1/listas/${pai.id}/sublistas`).set('Authorization', `Bearer ${tokenA}`).send({ sublistaId: filhaUm.id }).expect(201);
    await api(app).post(`/api/v1/listas/${pai.id}/sublistas`).set('Authorization', `Bearer ${tokenA}`).send({ sublistaId: filhaDois.id }).expect(201);

    const recarregadas = await api(app).get('/api/v1/listas').set('Authorization', `Bearer ${tokenA}`).expect(200);
    const paiRecarregado = recarregadas.body.find((lista: { id: number }) => lista.id === pai.id);
    expect(paiRecarregado.sublistas.map((lista: { id: number }) => lista.id).sort()).toEqual([filhaUm.id, filhaDois.id].sort());
    const filhaRecarregada = recarregadas.body.find((lista: { id: number }) => lista.id === filhaUm.id);
    expect(filhaRecarregada.listaPai).toMatchObject({ id: pai.id, nome: 'Mãe' });

    const preservada = await prisma.lista.findUniqueOrThrow({
      where: { id: filhaUm.id },
      include: { colaboradores: true, itensRef: true },
    });
    expect(preservada.colaboradores.map((v) => v.usuarioId)).toEqual([colaboradorId]);
    expect(preservada.itensRef).toEqual([expect.objectContaining({ itemId: item.id, quantidadeAtual: 7, quantidadeMinima: 3 })]);
  });

  it('rejeita cross-tenant, auto vínculo, ciclo e grupos sem alterar relações existentes', async () => {
    const [pai, filha, externa, agrupada] = await Promise.all([
      prisma.lista.create({ data: { nome: 'Pai regras', restauranteId: restauranteAId } }),
      prisma.lista.create({ data: { nome: 'Filha regras', restauranteId: restauranteAId } }),
      prisma.lista.create({ data: { nome: 'Externa', restauranteId: restauranteBId } }),
      prisma.lista.create({ data: { nome: 'Agrupada', restauranteId: restauranteAId } }),
    ]);
    const grupo = await prisma.listaGrupo.create({ data: { nome: 'Grupo', restauranteId: restauranteAId } });
    await prisma.lista.update({ where: { id: agrupada.id }, data: { grupoId: grupo.id } });

    await api(app).post(`/api/v1/listas/${pai.id}/sublistas`).set('Authorization', `Bearer ${tokenA}`).send({ sublistaId: externa.id }).expect(404);
    await api(app).post(`/api/v1/listas/${pai.id}/sublistas`).set('Authorization', `Bearer ${tokenA}`).send({ sublistaId: pai.id }).expect(409);
    await api(app).post(`/api/v1/listas/${pai.id}/sublistas`).set('Authorization', `Bearer ${tokenA}`).send({ sublistaId: agrupada.id }).expect(409);
    await api(app).post(`/api/v1/listas/${pai.id}/sublistas`).set('Authorization', `Bearer ${tokenA}`).send({ sublistaId: filha.id }).expect(201);
    await api(app).post(`/api/v1/listas/${filha.id}/sublistas`).set('Authorization', `Bearer ${tokenA}`).send({ sublistaId: pai.id }).expect(409);
    await api(app).delete(`/api/v1/listas/${pai.id}/sublistas/${filha.id}`).set('Authorization', `Bearer ${tokenB}`).expect(404);

    expect(await prisma.lista.findUniqueOrThrow({ where: { id: filha.id } })).toMatchObject({ listaPaiId: pai.id });
    expect(await prisma.lista.findUniqueOrThrow({ where: { id: externa.id } })).toMatchObject({ listaPaiId: null });
    expect(await prisma.lista.findUniqueOrThrow({ where: { id: agrupada.id } })).toMatchObject({ listaPaiId: null, grupoId: grupo.id });
  });
});
