import { BadRequestException } from "@nestjs/common";
import {
  PrismaClient,
  StatusPedido,
  StatusSubmissao,
  UserRole,
} from "@prisma/client";
import { SubmissoesService } from "./submissoes.service";
import { registrarSubmissaoEmLoteConsolidado } from "./lote-consolidado.helper";
import { isDisposableTestDatabaseUrl } from "./disposable-test-db";

const url = process.env.TEST_DATABASE_URL;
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
      : await prisma.restaurante.create({ data: { nome: `${tag}_restaurante` } });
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
      data: { nome: `${tag}_lista_${Math.random()}`, restauranteId: restaurante.id },
    });
    const item = await prisma.item.create({
      data: {
        nome: `${tag}_item_${Math.random()}`,
        unidadeMedida: "un",
        restauranteId: restaurante.id,
      },
    });
    await prisma.listaItemRef.create({
      data: { listaId: lista.id, itemId: item.id, quantidadeMinima: 10, quantidadeAtual: 5 },
    });
    const submissao = await prisma.submissao.create({
      data: {
        listaId: lista.id,
        usuarioId: usuario.id,
        restauranteId: restaurante.id,
        pedidos: { create: { itemId: item.id, qtdSolicitada: 5 } },
      },
    });
    return { restauranteId: restaurante.id, usuarioId: usuario.id, itemId: item.id, submissaoId: submissao.id };
  }

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    prisma = new PrismaClient();
    await prisma.$connect();
  });

  afterAll(async () => {
    await prisma?.$disconnect();
  });

  function adiar() {
    let resolver!: () => void;
    return { promessa: new Promise<void>((resolve) => { resolver = resolve; }), resolver };
  }

  async function esperarBEmLock(applicationName: string) {
    const limite = Date.now() + 5_000;
    do {
      const bloqueadas = await prisma.$queryRaw<Array<{ application_name: string }>>`
        SELECT application_name
        FROM pg_stat_activity
        WHERE application_name = ${applicationName}
          AND state = 'active'
          AND wait_event_type = 'Lock'
      `;
      if (bloqueadas.length === 1) return;
      await new Promise<void>((resolve) => setTimeout(resolve, 10));
    } while (Date.now() < limite);
    throw new Error(`B não aguardou lock PostgreSQL: ${applicationName}`);
  }

  function serviceComHookDeLock(
    client: PrismaClient,
    hook: { antes?: () => void; depois?: () => void; segurar?: Promise<void> },
  ) {
    return new SubmissoesService(new Proxy(client, {
      get(target, property, receiver) {
        if (property !== "$transaction") return Reflect.get(target, property, receiver);
        return async (callback: (tx: any) => Promise<unknown>) => target.$transaction(
          async (tx) => callback(new Proxy(tx, {
            get(transaction, key, txReceiver) {
              const value = Reflect.get(transaction, key, txReceiver);
              if (key !== "$queryRaw") return typeof value === "function" ? value.bind(transaction) : value;
              return async (...args: any[]) => {
                if (!/FROM submissoes\s+WHERE/.test(String(args[0]?.strings?.join(" ") ?? ""))) {
                  return value.call(transaction, ...args);
                }
                hook.antes?.();
                const resultado = await value.call(transaction, ...args);
                hook.depois?.();
                await hook.segurar;
                return resultado;
              };
            },
          })),
        );
      },
    }) as any, { criar: jest.fn() } as any);
  }

  async function corridaDeterministica(
    iniciarB: (serviceB: SubmissoesService, c: Awaited<ReturnType<typeof criarCenario>>) => Promise<unknown>,
    verificar: (c: Awaited<ReturnType<typeof criarCenario>>) => Promise<void>,
  ) {
    const c = await criarCenario();
    const nomeB = `${tag}_b_${c.submissaoId}`;
    const urlB = new URL(url!);
    urlB.searchParams.set("application_name", nomeB);
    const prismaA = new PrismaClient({ datasources: { db: { url } } });
    const prismaB = new PrismaClient({ datasources: { db: { url: urlB.toString() } } });
    await Promise.all([prismaA.$connect(), prismaB.$connect()]);
    const aAdquiriu = adiar();
    const liberarA = adiar();
    const bTentou = adiar();
    let bFinalizou = false;
    try {
      const editar = serviceComHookDeLock(prismaA, {
        depois: aAdquiriu.resolver,
        segurar: liberarA.promessa,
      }).editarSubmissao(c.submissaoId, c.restauranteId, {
        itens: [{ itemId: c.itemId, quantidadeAtual: 2 }],
      });
      await aAdquiriu.promessa;
      const b = iniciarB(serviceComHookDeLock(prismaB, { antes: bTentou.resolver }), c);
      void b.then(
        () => { bFinalizou = true; },
        () => { bFinalizou = true; },
      );
      await bTentou.promessa;
      await esperarBEmLock(nomeB);
      expect(bFinalizou).toBe(false);
      liberarA.resolver();
      await editar;
      const resultado = (await Promise.allSettled([b]))[0];
      await verificar(c);
      return resultado;
    } finally {
      liberarA.resolver();
      await Promise.all([prismaA.$disconnect(), prismaB.$disconnect()]);
    }
  }

  it("edição×edição: B tenta lock, aguarda A, mantém referência e pedido coerentes", async () => {
    const resultado = await corridaDeterministica(
      (serviceB, c) => serviceB.editarSubmissao(c.submissaoId, c.restauranteId, {
        itens: [{ itemId: c.itemId, quantidadeAtual: 3 }],
      }),
      async (c) => {
        const [submissao, pedidos, referencia] = await Promise.all([
          prisma.submissao.findUniqueOrThrow({ where: { id: c.submissaoId } }),
          prisma.pedido.findMany({ where: { submissaoId: c.submissaoId } }),
          prisma.listaItemRef.findFirstOrThrow({ where: { itemId: c.itemId } }),
        ]);
        expect(submissao.status).toBe(StatusSubmissao.PENDENTE);
        expect(pedidos).toHaveLength(1);
        expect(pedidos[0]).toMatchObject({ status: StatusPedido.PENDENTE, qtdSolicitada: 7 });
        expect(referencia.quantidadeAtual).toBe(3);
      },
    );
    expect(resultado.status).toBe("fulfilled");
  });

  it("edição×aprovar: B tenta lock, aguarda A, status e pedidos aprovados", async () => {
    const resultado = await corridaDeterministica(
      (serviceB, c) => serviceB.aprovarSubmissao(c.submissaoId, c.restauranteId),
      async (c) => {
        const [submissao, pedidos] = await Promise.all([
          prisma.submissao.findUniqueOrThrow({ where: { id: c.submissaoId } }),
          prisma.pedido.findMany({ where: { submissaoId: c.submissaoId } }),
        ]);
        expect(submissao.status).toBe(StatusSubmissao.APROVADO);
        expect(pedidos).toHaveLength(1);
        expect(pedidos[0].status).toBe(StatusPedido.APROVADO);
      },
    );
    expect(resultado.status).toBe("fulfilled");
  });

  it("edição×updatePedidoStatus: B tenta lock, aguarda A, pedido substituído é rejeitado", async () => {
    const resultado = await corridaDeterministica(
      async (serviceB, c) => {
        const pedido = await prisma.pedido.findFirstOrThrow({ where: { submissaoId: c.submissaoId } });
        return serviceB.updatePedidoStatus(pedido.id, c.restauranteId, { status: StatusPedido.APROVADO });
      },
      async (c) => {
        const [submissao, pedidos] = await Promise.all([
          prisma.submissao.findUniqueOrThrow({ where: { id: c.submissaoId } }),
          prisma.pedido.findMany({ where: { submissaoId: c.submissaoId } }),
        ]);
        expect(submissao.status).toBe(StatusSubmissao.PENDENTE);
        expect(pedidos).toHaveLength(1);
        expect(pedidos[0].status).toBe(StatusPedido.PENDENTE);
      },
    );
    expect(resultado).toMatchObject({ status: "rejected", reason: expect.any(BadRequestException) });
  });

  it("edição×rejeitar: B tenta lock, aguarda A, status e pedidos rejeitados", async () => {
    const resultado = await corridaDeterministica(
      (serviceB, c) => serviceB.rejeitarSubmissao(c.submissaoId, c.restauranteId),
      async (c) => {
        const [submissao, pedidos] = await Promise.all([
          prisma.submissao.findUniqueOrThrow({ where: { id: c.submissaoId } }),
          prisma.pedido.findMany({ where: { submissaoId: c.submissaoId } }),
        ]);
        expect(submissao.status).toBe(StatusSubmissao.REJEITADO);
        expect(pedidos).toHaveLength(1);
        expect(pedidos[0].status).toBe(StatusPedido.REJEITADO);
      },
    );
    expect(resultado.status).toBe("fulfilled");
  });

  it("edição×reverter: B tenta lock, aguarda A, status e pedidos pendentes", async () => {
    const resultado = await corridaDeterministica(
      (serviceB, c) => serviceB.reverterSubmissao(c.submissaoId, c.restauranteId),
      async (c) => {
        const [submissao, pedidos] = await Promise.all([
          prisma.submissao.findUniqueOrThrow({ where: { id: c.submissaoId } }),
          prisma.pedido.findMany({ where: { submissaoId: c.submissaoId } }),
        ]);
        expect(submissao.status).toBe(StatusSubmissao.PENDENTE);
        expect(pedidos).toHaveLength(1);
        expect(pedidos[0].status).toBe(StatusPedido.PENDENTE);
      },
    );
    expect(resultado.status).toBe("fulfilled");
  });

  async function criarLote(c: Awaited<ReturnType<typeof criarCenario>>) {
    const lote = await prisma.submissaoConsolidadaLote.create({
      data: {
        restauranteId: c.restauranteId,
        janelaInicio: new Date(),
        janelaFim: new Date(Date.now() + 60_000),
        participantes: {
          create: {
            listaId: (await prisma.submissao.findUniqueOrThrow({ where: { id: c.submissaoId } })).listaId,
            recebida: true,
            submissaoAtualId: c.submissaoId,
          },
        },
      },
    });
    return lote.id;
  }

  async function corridaComA(
    iniciarA: (serviceA: SubmissoesService, c: Awaited<ReturnType<typeof criarCenario>>) => Promise<unknown>,
    iniciarB: (serviceB: SubmissoesService, c: Awaited<ReturnType<typeof criarCenario>>) => Promise<unknown>,
    verificar: (c: Awaited<ReturnType<typeof criarCenario>>) => Promise<void>,
  ) {
    const c = await criarCenario();
    const nomeB = `${tag}_b_${c.submissaoId}`;
    const urlB = new URL(url!);
    urlB.searchParams.set("application_name", nomeB);
    const prismaA = new PrismaClient({ datasources: { db: { url } } });
    const prismaB = new PrismaClient({ datasources: { db: { url: urlB.toString() } } });
    await Promise.all([prismaA.$connect(), prismaB.$connect()]);
    const aAdquiriu = adiar();
    const liberarA = adiar();
    const bTentou = adiar();
    let bFinalizou = false;
    try {
      const a = iniciarA(serviceComHookDeLock(prismaA, {
        depois: aAdquiriu.resolver,
        segurar: liberarA.promessa,
      }), c);
      await aAdquiriu.promessa;
      const b = iniciarB(serviceComHookDeLock(prismaB, { antes: bTentou.resolver }), c);
      void b.then(
        () => { bFinalizou = true; },
        () => { bFinalizou = true; },
      );
      await bTentou.promessa;
      await esperarBEmLock(nomeB);
      expect(bFinalizou).toBe(false);
      liberarA.resolver();
      await a;
      const resultado = (await Promise.allSettled([b]))[0];
      await verificar(c);
      return resultado;
    } finally {
      liberarA.resolver();
      await Promise.all([prismaA.$disconnect(), prismaB.$disconnect()]);
    }
  }

  it("lote×edição: lote bloqueia submissão antes de decidir pedidos", async () => {
    const resultado = await corridaComA(
      async (serviceA, c) => serviceA.aprovarLoteConsolidado(
        await criarLote(c), c.restauranteId,
        (await prisma.submissao.findUniqueOrThrow({ where: { id: c.submissaoId } })).usuarioId,
      ),
      (serviceB, c) => serviceB.editarSubmissao(c.submissaoId, c.restauranteId, {
        itens: [{ itemId: c.itemId, quantidadeAtual: 3 }],
      }),
      async (c) => {
        const [submissao, pedidos] = await Promise.all([
          prisma.submissao.findUniqueOrThrow({ where: { id: c.submissaoId } }),
          prisma.pedido.findMany({ where: { submissaoId: c.submissaoId } }),
        ]);
        expect(submissao.status).toBe(StatusSubmissao.APROVADO);
        expect(pedidos).toHaveLength(1);
        expect(pedidos[0].status).toBe(StatusPedido.APROVADO);
      },
    );
    expect(resultado).toMatchObject({ status: "rejected", reason: expect.any(BadRequestException) });
  });

  it("arquivar×edição: arquivar bloqueia submissão antes de mudar status", async () => {
    const resultado = await corridaComA(
      (serviceA, c) => serviceA.arquivarSubmissao(c.submissaoId, c.restauranteId),
      (serviceB, c) => serviceB.editarSubmissao(c.submissaoId, c.restauranteId, {
        itens: [{ itemId: c.itemId, quantidadeAtual: 3 }],
      }),
      async (c) => {
        const [submissao, pedidos] = await Promise.all([
          prisma.submissao.findUniqueOrThrow({ where: { id: c.submissaoId } }),
          prisma.pedido.findMany({ where: { submissaoId: c.submissaoId } }),
        ]);
        expect(submissao).toMatchObject({ arquivada: true, status: StatusSubmissao.ARQUIVADO });
        expect(pedidos).toHaveLength(1);
        expect(pedidos[0].status).toBe(StatusPedido.PENDENTE);
      },
    );
    expect(resultado).toMatchObject({ status: "rejected", reason: expect.any(BadRequestException) });
  });

  it("cancelar×aprovar: apenas cancelamento vence, sem decisão ou log extra", async () => {
    const resultado = await corridaComA(
      (serviceA, c) => serviceA.cancelarSubmissaoColaborador(c.submissaoId, c.usuarioId, c.restauranteId, {}),
      (serviceB, c) => serviceB.aprovarSubmissao(c.submissaoId, c.restauranteId),
      async (c) => {
        const submissaoOriginal = await prisma.submissao.findUniqueOrThrow({ where: { id: c.submissaoId } });
        const [submissao, pedidos, logs] = await Promise.all([
          prisma.submissao.findUniqueOrThrow({ where: { id: c.submissaoId } }),
          prisma.pedido.findMany({ where: { submissaoId: c.submissaoId } }),
          prisma.appLog.findMany({ where: { entidade: "Submissao", entidadeId: c.submissaoId } }),
        ]);
        expect(submissao.status).toBe(StatusSubmissao.CANCELADO);
        expect(submissao.canceladaPorId).toBe(submissaoOriginal.usuarioId);
        expect(pedidos.map((pedido) => pedido.status)).toEqual([StatusPedido.REJEITADO]);
        expect(logs).toHaveLength(1);
        expect(logs[0]).toMatchObject({ acao: "CANCELAR_SUBMISSAO", usuarioId: submissaoOriginal.usuarioId });
      },
    );
    expect(resultado).toMatchObject({ status: "rejected", reason: expect.any(BadRequestException) });
  });

  it("cancelar participante de lote pronto o torna faltante e reenvio recompõe o lote", async () => {
    const c = await criarCenario();
    const grupo = await prisma.listaGrupo.create({
      data: { restauranteId: c.restauranteId, nome: `${tag}_grupo_${c.submissaoId}` },
    });
    const primeira = await prisma.lista.update({
      where: { id: (await prisma.submissao.findUniqueOrThrow({ where: { id: c.submissaoId } })).listaId },
      data: { grupoId: grupo.id },
    });
    const segunda = await prisma.lista.create({
      data: { nome: `${tag}_segunda_${c.submissaoId}`, restauranteId: c.restauranteId, grupoId: grupo.id },
    });
    const item = await prisma.item.create({
      data: { nome: `${tag}_item_lote_${c.submissaoId}`, unidadeMedida: "un", restauranteId: c.restauranteId },
    });
    const segundaSubmissao = await prisma.submissao.create({
      data: {
        listaId: segunda.id,
        usuarioId: c.usuarioId,
        restauranteId: c.restauranteId,
        pedidos: { create: { itemId: item.id, qtdSolicitada: 1 } },
      },
    });

    await registrarSubmissaoEmLoteConsolidado(prisma as any, {
      submissaoId: c.submissaoId, listaId: primeira.id, restauranteId: c.restauranteId,
    });
    const loteId = await registrarSubmissaoEmLoteConsolidado(prisma as any, {
      submissaoId: segundaSubmissao.id, listaId: segunda.id, restauranteId: c.restauranteId,
    });
    expect((await prisma.submissaoConsolidadaLote.findUniqueOrThrow({ where: { id: loteId! } })).status).toBe("PRONTO_PARA_APROVAR");

    await service().cancelarSubmissaoColaborador(c.submissaoId, c.usuarioId, c.restauranteId, {});

    const aposCancelamento = await prisma.submissaoConsolidadaLote.findUniqueOrThrow({
      where: { id: loteId! }, include: { participantes: { orderBy: { listaId: "asc" } } },
    });
    expect(aposCancelamento.status).toBe("AGUARDANDO_SUBLISTAS");
    expect(aposCancelamento.participantes).toEqual(expect.arrayContaining([
      expect.objectContaining({ listaId: primeira.id, recebida: false, submissaoAtualId: null }),
      expect.objectContaining({ listaId: segunda.id, recebida: true, submissaoAtualId: segundaSubmissao.id }),
    ]));

    const reenviada = await prisma.submissao.create({
      data: {
        listaId: primeira.id,
        usuarioId: c.usuarioId,
        restauranteId: c.restauranteId,
        pedidos: { create: { itemId: c.itemId, qtdSolicitada: 1 } },
      },
    });
    await registrarSubmissaoEmLoteConsolidado(prisma as any, {
      submissaoId: reenviada.id, listaId: primeira.id, restauranteId: c.restauranteId,
    });
    const recomposto = await prisma.submissaoConsolidadaLote.findUniqueOrThrow({
      where: { id: loteId! }, include: { participantes: true },
    });
    expect(recomposto.status).toBe("PRONTO_PARA_APROVAR");
    expect(recomposto.participantes.find((p) => p.listaId === primeira.id)).toMatchObject({
      recebida: true, submissaoAtualId: reenviada.id,
    });
    await service().aprovarLoteConsolidado(loteId!, c.restauranteId, c.usuarioId);
    expect((await prisma.submissao.findUniqueOrThrow({ where: { id: c.submissaoId } })).status).toBe(StatusSubmissao.CANCELADO);
    expect((await prisma.submissao.findUniqueOrThrow({ where: { id: reenviada.id } })).status).toBe(StatusSubmissao.APROVADO);
  });

  it("tenant A não edita submissão do tenant B", async () => {
    const a = await criarCenario();
    const b = await criarCenario();
    await expect(
      service().editarSubmissao(b.submissaoId, a.restauranteId, {
        itens: [{ itemId: b.itemId, quantidadeAtual: 1 }],
      }),
    ).rejects.toMatchObject({ status: 404 });
    expect((await prisma.listaItemRef.findFirstOrThrow({ where: { itemId: b.itemId } })).quantidadeAtual).toBe(5);
  });
});
