import {
  BadRequestException,
  ConflictException,
} from "@nestjs/common";
import {
  PrismaClient,
  StatusPedido,
  StatusSubmissao,
  UserRole,
} from "@prisma/client";
import { randomUUID } from "crypto";
import { SubmissoesService } from "./submissoes.service";
import { ListasService } from "../listas/listas.service";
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

d("SubmissoesService recebimento com saldo (PostgreSQL real)", () => {
  let prisma: PrismaClient;
  const tag = `sub81_${Date.now()}`;
  let criar: jest.Mock;

  const service = () => {
    criar = jest.fn().mockResolvedValue(undefined);
    return new SubmissoesService(prisma as any, { criar } as any);
  };

  async function cenario(opts: { status?: StatusSubmissao } = {}) {
    const restaurante = await prisma.restaurante.create({
      data: { nome: `${tag}_rest_${Math.random()}` },
    });
    const mk = (role: UserRole) =>
      prisma.usuario.create({
        data: {
          nome: `${tag}_${role}`,
          email: `${tag}_${Math.random()}@test.local`,
          senha: "x",
          role,
          aprovado: true,
          restauranteId: restaurante.id,
        },
      });
    const colab = await mk(UserRole.COLLABORATOR);
    const admin = await mk(UserRole.ADMIN);
    const lista = await prisma.lista.create({
      data: { nome: `${tag}_l_${Math.random()}`, restauranteId: restaurante.id },
    });
    const itens = [] as { id: number; refId: number }[];
    for (const nome of ["a", "b", "c"]) {
      const item = await prisma.item.create({
        data: {
          nome: `${tag}_${nome}_${Math.random()}`,
          unidadeMedida: "un",
          restauranteId: restaurante.id,
        },
      });
      const ref = await prisma.listaItemRef.create({
        data: { listaId: lista.id, itemId: item.id, quantidadeMinima: 10, quantidadeAtual: 2 },
      });
      itens.push({ id: item.id, refId: ref.id });
    }
    const submissao = await prisma.submissao.create({
      data: {
        listaId: lista.id,
        usuarioId: colab.id,
        restauranteId: restaurante.id,
        status: opts.status ?? StatusSubmissao.PARCIAL,
      },
    });
    const pedidos = [] as number[];
    const statuses = [StatusPedido.APROVADO, StatusPedido.APROVADO, StatusPedido.REJEITADO];
    for (let i = 0; i < 3; i++) {
      const p = await prisma.pedido.create({
        data: {
          submissaoId: submissao.id,
          itemId: itens[i].id,
          qtdSolicitada: 8 + i,
          status: statuses[i],
        },
      });
      pedidos.push(p.id);
    }
    return {
      r: restaurante.id,
      colab: colab.id,
      admin: admin.id,
      lista: lista.id,
      sub: submissao.id,
      pedidos,
      itens,
      refs: itens.map((i) => i.refId),
    };
  }

  const saldo = async (refId: number) =>
    (await prisma.listaItemRef.findUniqueOrThrow({ where: { id: refId } })).quantidadeAtual;

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    prisma = new PrismaClient();
    await prisma.$connect();
  });

  afterAll(async () => {
    await prisma?.$disconnect();
  });

  it("aplica saldo só dos pedidos aprovados selecionados e persiste deltas", async () => {
    const c = await cenario();
    const res: any = await service().confirmarRecebimentoColaborador(
      c.sub, c.colab, c.r, { itensConfirmados: [c.pedidos[0]] }, randomUUID(),
    );
    expect(await saldo(c.refs[0])).toBe(10);
    expect(await saldo(c.refs[1])).toBe(2);
    expect(res.replay).toBe(false);
    const item0 = res.itens.find((i: any) => i.pedidoId === c.pedidos[0]);
    expect(item0).toMatchObject({ confirmado: true, qtdDelta: 8, saldoAnterior: 2, saldoPosterior: 10 });
    const item1 = res.itens.find((i: any) => i.pedidoId === c.pedidos[1]);
    expect(item1).toMatchObject({ confirmado: false, qtdDelta: null });
    expect(criar).toHaveBeenCalledTimes(2); // dono da submissão + admin
  });

  it("rejeita pedido não aprovado e chave inválida sem escrever", async () => {
    const c = await cenario();
    await expect(
      service().confirmarRecebimentoColaborador(c.sub, c.colab, c.r, { itensConfirmados: [c.pedidos[2]] }, randomUUID()),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service().confirmarRecebimentoColaborador(c.sub, c.colab, c.r, { itensConfirmados: [c.pedidos[0]] }, "nao-uuid"),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service().confirmarRecebimentoColaborador(c.sub, c.colab, c.r, { itensConfirmados: [c.pedidos[0]] }, undefined as any),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(await prisma.recebimento.count({ where: { submissaoId: c.sub } })).toBe(0);
    expect(await saldo(c.refs[0])).toBe(2);
  });

  it("replay com a mesma chave não reaplica nem renotifica", async () => {
    const c = await cenario();
    const s = service();
    const chave = randomUUID();
    const dto = { itensConfirmados: [c.pedidos[0], c.pedidos[1]] };
    await s.confirmarRecebimentoColaborador(c.sub, c.colab, c.r, dto, chave);
    const again: any = await s.confirmarRecebimentoColaborador(c.sub, c.colab, c.r, dto, chave);
    expect(again.replay).toBe(true);
    expect(await saldo(c.refs[0])).toBe(10);
    expect(await saldo(c.refs[1])).toBe(11);
    expect(criar).toHaveBeenCalledTimes(2);
    await expect(
      s.confirmarRecebimentoColaborador(c.sub, c.colab, c.r, { itensConfirmados: [c.pedidos[0]] }, chave),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it("move espera recebimento concorrente e leva o saldo confirmado", async () => {
    const c = await cenario();
    const destino = await prisma.lista.create({
      data: { nome: `${tag}_dest_${Math.random()}`, restauranteId: c.r },
    });
    const locker = new PrismaClient({ datasources: { db: { url } } });
    let liberar!: () => void;
    let travado!: () => void;
    const lockAdquirido = new Promise<void>((resolve) => { travado = resolve; });
    const lockLiberado = new Promise<void>((resolve) => { liberar = resolve; });
    const bloqueio = locker.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM lista_item_ref WHERE id = ${c.itens[0].refId} FOR UPDATE`;
      travado();
      await lockLiberado;
    });
    await lockAdquirido;
    const recebimento = service().confirmarRecebimentoColaborador(
      c.sub, c.colab, c.r, { itensConfirmados: [c.pedidos[0]] }, randomUUID(),
    );
    for (let tentativas = 0; tentativas < 100; tentativas++) {
      const esperando = await prisma.$queryRaw<{ existe: boolean }[]>`
        SELECT EXISTS(
          SELECT 1 FROM pg_stat_activity
          WHERE datname = current_database() AND wait_event_type = 'Lock' AND query LIKE '%lista_item_ref%'
        ) AS existe
      `;
      if (esperando[0].existe) break;
      await new Promise((resolve) => setTimeout(resolve, 10));
      if (tentativas === 99) throw new Error('recebimento não bloqueou na ref');
    }
    const movimento = new ListasService(prisma as any, {} as any).moveItems(
      c.lista, { itemRefIds: [c.itens[0].refId], listaDestinoId: destino.id }, c.r,
    );
    liberar();
    await Promise.all([bloqueio, recebimento, movimento]);
    await locker.$disconnect();

    expect(await prisma.listaItemRef.findUnique({ where: { id: c.itens[0].refId } })).toBeNull();
    expect(await prisma.listaItemRef.findFirstOrThrow({
      where: { listaId: destino.id, itemId: c.itens[0].id },
    })).toMatchObject({ quantidadeAtual: 10 });
  });

  it("corrida colaborador x admin aplica uma vez e a outra repete semanticamente", async () => {
    const c = await cenario();
    const s = service();
    const dto = { itensConfirmados: [c.pedidos[0], c.pedidos[1]] };
    const [a, b]: any[] = await Promise.all([
      s.confirmarRecebimentoColaborador(c.sub, c.colab, c.r, dto, randomUUID()),
      s.confirmarRecebimentoAdmin(c.sub, c.r, c.admin, dto, randomUUID()),
    ]);
    expect([a.replay, b.replay].sort()).toEqual([false, true]);
    expect(await saldo(c.refs[0])).toBe(10);
    expect(await saldo(c.refs[1])).toBe(11);
    expect(criar).toHaveBeenCalledTimes(2);
    expect(await prisma.recebimento.count({ where: { submissaoId: c.sub } })).toBe(1);
  });

  it("seleção diferente depois da confirmação gera conflito", async () => {
    const c = await cenario();
    const s = service();
    await s.confirmarRecebimentoColaborador(c.sub, c.colab, c.r, { itensConfirmados: [c.pedidos[0]] }, randomUUID());
    await expect(
      s.confirmarRecebimentoAdmin(c.sub, c.r, c.admin, { itensConfirmados: [c.pedidos[1]] }, randomUUID()),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(await saldo(c.refs[1])).toBe(2);
  });

  it("bloqueia submissão cancelada", async () => {
    const c = await cenario({ status: StatusSubmissao.CANCELADO });
    await expect(
      service().confirmarRecebimentoAdmin(c.sub, c.r, c.admin, { itensConfirmados: [c.pedidos[0]] }, randomUUID()),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(await prisma.recebimento.count({ where: { submissaoId: c.sub } })).toBe(0);
    expect(await saldo(c.refs[0])).toBe(2);
  });

  it("desfazer preserva o recebimento e reverte deltas uma única vez", async () => {
    const c = await cenario();
    const s = service();
    await s.confirmarRecebimentoAdmin(c.sub, c.r, c.admin, { itensConfirmados: [c.pedidos[0], c.pedidos[1]] }, randomUUID());
    await Promise.all([
      s.desfazerRecebimentoAdmin(c.sub, c.r, c.admin),
      s.desfazerRecebimentoAdmin(c.sub, c.r, c.admin),
    ]);
    expect(await saldo(c.refs[0])).toBe(2);
    expect(await saldo(c.refs[1])).toBe(2);
    const rec = await prisma.recebimento.findFirstOrThrow({ where: { submissaoId: c.sub }, include: { itens: true } });
    expect(rec.desfeitoEm).not.toBeNull();
    expect(rec.itens).toHaveLength(2);
    expect(rec.itens.every((i) => i.qtdDelta !== null)).toBe(true);
    await expect(
      s.confirmarRecebimentoAdmin(c.sub, c.r, c.admin, { itensConfirmados: [c.pedidos[0]] }, randomUUID()),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it("desfazer com saldo insuficiente conflita sem alterar nada", async () => {
    const c = await cenario();
    const s = service();
    await s.confirmarRecebimentoAdmin(c.sub, c.r, c.admin, { itensConfirmados: [c.pedidos[0], c.pedidos[1]] }, randomUUID());
    await prisma.listaItemRef.update({ where: { id: c.refs[1] }, data: { quantidadeAtual: 3 } });
    await expect(s.desfazerRecebimentoAdmin(c.sub, c.r, c.admin)).rejects.toBeInstanceOf(ConflictException);
    expect(await saldo(c.refs[0])).toBe(10);
    expect(await saldo(c.refs[1])).toBe(3);
    const rec = await prisma.recebimento.findFirstOrThrow({ where: { submissaoId: c.sub } });
    expect(rec.desfeitoEm).toBeNull();
  });

  it("bloqueia adulteração do autor após desfazer", async () => {
    const c = await cenario();
    const s = service();
    await s.confirmarRecebimentoAdmin(c.sub, c.r, c.admin, { itensConfirmados: [c.pedidos[0]] }, randomUUID());
    await s.desfazerRecebimentoAdmin(c.sub, c.r, c.admin);
    const rec = await prisma.recebimento.findFirstOrThrow({ where: { submissaoId: c.sub } });

    await expect(
      prisma.$executeRaw`UPDATE recebimentos SET desfeito_por_id = ${c.colab} WHERE id = ${rec.id}`,
    ).rejects.toThrow();
  });

  it("campos de delta são imutáveis no banco", async () => {
    const c = await cenario();
    await service().confirmarRecebimentoAdmin(c.sub, c.r, c.admin, { itensConfirmados: [c.pedidos[0]] }, randomUUID());
    const item = await prisma.recebimentoItem.findFirstOrThrow({ where: { pedidoId: c.pedidos[0] } });
    await expect(
      prisma.recebimentoItem.update({ where: { id: item.id }, data: { qtdDelta: 99 } }),
    ).rejects.toThrow();
  });
});
