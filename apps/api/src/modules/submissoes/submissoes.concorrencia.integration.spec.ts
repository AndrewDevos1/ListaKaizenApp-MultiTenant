import { BadRequestException } from "@nestjs/common";
import {
  PrismaClient,
  StatusPedido,
  StatusSubmissao,
  UserRole,
} from "@prisma/client";
import { SubmissoesService } from "./submissoes.service";
import { isDisposableTestDatabaseUrl } from "./disposable-test-db";

const url = process.env.TEST_DATABASE_URL;
// Banco descartável: o nome precisa terminar em _test ou _testN (ex.: kzn_45_test2).
const testDatabaseUrl = isDisposableTestDatabaseUrl(url);

if (process.env.REQUIRE_DB_INTEGRATION === "1" && !testDatabaseUrl) {
  throw new Error(
    "REQUIRE_DB_INTEGRATION=1 exige TEST_DATABASE_URL para banco descartável (_test ou _testN)",
  );
}

const d = testDatabaseUrl ? describe : describe.skip;

jest.setTimeout(120000);

d("SubmissoesService.editarSubmissao (PostgreSQL real)", () => {
  let prisma: PrismaClient;
  const tag = `sub45_${Date.now()}`;

  const service = () =>
    new SubmissoesService(prisma as any, { criar: jest.fn() } as any);

  async function criarCenario(restauranteId?: number) {
    const restaurante = restauranteId
      ? { id: restauranteId }
      : await prisma.restaurante.create({
          data: { nome: `${tag}_restaurante` },
        });
    const usuario = await prisma.usuario.create({
      data: {
        nome: `${tag}_usuario`,
        email: `${tag}_${Math.random()}@test.local`,
        senha: "x",
        role: UserRole.ADMIN,
        aprovado: true,
        restauranteId: restaurante.id,
      },
    });
    const lista = await prisma.lista.create({
      data: {
        nome: `${tag}_lista_${Math.random()}`,
        restauranteId: restaurante.id,
      },
    });
    const item = await prisma.item.create({
      data: {
        nome: `${tag}_item_${Math.random()}`,
        unidadeMedida: "un",
        restauranteId: restaurante.id,
      },
    });
    await prisma.listaItemRef.create({
      data: {
        listaId: lista.id,
        itemId: item.id,
        quantidadeMinima: 10,
        quantidadeAtual: 5,
      },
    });
    const submissao = await prisma.submissao.create({
      data: {
        listaId: lista.id,
        usuarioId: usuario.id,
        restauranteId: restaurante.id,
        pedidos: { create: { itemId: item.id, qtdSolicitada: 5 } },
      },
    });
    return {
      restauranteId: restaurante.id,
      itemId: item.id,
      submissaoId: submissao.id,
    };
  }

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    prisma = new PrismaClient();
    await prisma.$connect();
  });

  afterAll(async () => {
    await prisma?.$disconnect();
  });

  it("duas edições concorrentes mantêm um conjunto consistente de pedidos", async () => {
    const c = await criarCenario();
    const resultados = await Promise.allSettled([
      service().editarSubmissao(c.submissaoId, c.restauranteId, {
        itens: [{ itemId: c.itemId, quantidadeAtual: 1 }],
      }),
      service().editarSubmissao(c.submissaoId, c.restauranteId, {
        itens: [{ itemId: c.itemId, quantidadeAtual: 3 }],
      }),
    ]);

    expect(resultados.every((r) => r.status === "fulfilled")).toBe(true);
    const pedidos = await prisma.pedido.findMany({
      where: { submissaoId: c.submissaoId },
    });
    expect(pedidos).toHaveLength(1);
    expect(pedidos[0]).toMatchObject({
      itemId: c.itemId,
      status: StatusPedido.PENDENTE,
    });
    expect([7, 9]).toContain(pedidos[0].qtdSolicitada);
    const referencia = await prisma.listaItemRef.findFirstOrThrow({
      where: {
        listaId: (
          await prisma.submissao.findUniqueOrThrow({
            where: { id: c.submissaoId },
          })
        ).listaId,
        itemId: c.itemId,
      },
    });
    expect([1, 3]).toContain(referencia.quantidadeAtual);
    expect(10 - referencia.quantidadeAtual).toBe(pedidos[0].qtdSolicitada);
  });

  function serviceComBarreira(prismaA: PrismaClient, adquirida: () => void, liberar: Promise<void>) {
    return new SubmissoesService(new Proxy(prismaA, {
      get(target, property, receiver) {
        if (property !== "$transaction") return Reflect.get(target, property, receiver);
        return async (callback: (tx: any) => Promise<unknown>) => target.$transaction(
          async (tx) => callback(new Proxy(tx, {
            get(transaction, key, txReceiver) {
              const value = Reflect.get(transaction, key, txReceiver);
              if (key !== "$queryRaw") return typeof value === "function" ? value.bind(transaction) : value;
              return async (...args: any[]) => {
                const resultado = await value.call(transaction, ...args);
                if (String(args[0]?.strings?.join(" ") ?? "").includes("FROM submissoes")) {
                  adquirida();
                  await liberar;
                }
                return resultado;
              };
            },
          })),
        );
      },
    }) as any, { criar: jest.fn() } as any);
  }

  async function esperarPendente(promessa: Promise<unknown>) {
    const estado = await Promise.race([
      promessa.then(() => "resolvida", () => "rejeitada"),
      new Promise<"limite">((resolve) => setTimeout(() => resolve("limite"), 100)),
    ]);
    expect(estado).toBe("limite");
  }

  it("edição bloqueia atualização individual até liberar FOR UPDATE", async () => {
    const c = await criarCenario();
    const prismaA = new PrismaClient({ datasources: { db: { url } } });
    const prismaB = new PrismaClient({ datasources: { db: { url } } });
    await Promise.all([prismaA.$connect(), prismaB.$connect()]);
    let acquired!: () => void;
    const lockAdquirido = new Promise<void>((resolve) => { acquired = resolve; });
    let release!: () => void;
    const liberar = new Promise<void>((resolve) => { release = resolve; });
    try {
      const editar = serviceComBarreira(prismaA, acquired, liberar).editarSubmissao(c.submissaoId, c.restauranteId, { itens: [{ itemId: c.itemId, quantidadeAtual: 2 }] });
      await lockAdquirido;
      const pedido = await prisma.pedido.findFirstOrThrow({ where: { submissaoId: c.submissaoId } });
      const decidir = new SubmissoesService(prismaB as any, { criar: jest.fn() } as any).updatePedidoStatus(pedido.id, c.restauranteId, { status: StatusPedido.APROVADO });
      await esperarPendente(decidir);
      release();
      await editar;
      await expect(decidir).rejects.toBeInstanceOf(BadRequestException);
      expect(await prisma.pedido.findMany({ where: { submissaoId: c.submissaoId } })).toHaveLength(1);
    } finally {
      release?.();
      await Promise.all([prismaA.$disconnect(), prismaB.$disconnect()]);
    }
  });

  it("edição bloqueia rejeição até liberar FOR UPDATE", async () => {
    const c = await criarCenario();
    const prismaA = new PrismaClient({ datasources: { db: { url } } });
    const prismaB = new PrismaClient({ datasources: { db: { url } } });
    await Promise.all([prismaA.$connect(), prismaB.$connect()]);
    let acquired!: () => void;
    const lockAdquirido = new Promise<void>((resolve) => { acquired = resolve; });
    let release!: () => void;
    const liberar = new Promise<void>((resolve) => { release = resolve; });
    try {
      const editar = serviceComBarreira(prismaA, acquired, liberar).editarSubmissao(c.submissaoId, c.restauranteId, { itens: [{ itemId: c.itemId, quantidadeAtual: 2 }] });
      await lockAdquirido;
      const rejeitar = new SubmissoesService(prismaB as any, { criar: jest.fn() } as any).rejeitarSubmissao(c.submissaoId, c.restauranteId);
      await esperarPendente(rejeitar);
      release();
      await editar;
      await expect(rejeitar).resolves.toBeDefined();
      const pedidos = await prisma.pedido.findMany({ where: { submissaoId: c.submissaoId } });
      expect(pedidos).toHaveLength(1);
      expect(pedidos[0].status).toBe(StatusPedido.REJEITADO);
    } finally {
      release?.();
      await Promise.all([prismaA.$disconnect(), prismaB.$disconnect()]);
    }
  });

  it("edição concorrente com aprovação não perde pedido decidido", async () => {
    const c = await criarCenario();
    const resultados = await Promise.allSettled([
      service().editarSubmissao(c.submissaoId, c.restauranteId, {
        itens: [{ itemId: c.itemId, quantidadeAtual: 2 }],
      }),
      service().aprovarSubmissao(c.submissaoId, c.restauranteId),
    ]);

    for (const resultado of resultados) {
      if (resultado.status === "rejected") {
        expect(resultado.reason).toBeInstanceOf(BadRequestException);
      }
    }
    const submissao = await prisma.submissao.findUniqueOrThrow({
      where: { id: c.submissaoId },
    });
    const pedidos = await prisma.pedido.findMany({
      where: { submissaoId: c.submissaoId },
    });
    expect(submissao.status).toBe(StatusSubmissao.APROVADO);
    expect(pedidos).toHaveLength(1);
    expect(pedidos[0].status).toBe(StatusPedido.APROVADO);
  });

  it("tenant A não edita submissão do tenant B", async () => {
    const a = await criarCenario();
    const b = await criarCenario();
    await expect(
      service().editarSubmissao(b.submissaoId, a.restauranteId, {
        itens: [{ itemId: b.itemId, quantidadeAtual: 1 }],
      }),
    ).rejects.toMatchObject({ status: 404 });
    expect(
      (
        await prisma.listaItemRef.findFirstOrThrow({
          where: { itemId: b.itemId },
        })
      ).quantidadeAtual,
    ).toBe(5);
  });
});
