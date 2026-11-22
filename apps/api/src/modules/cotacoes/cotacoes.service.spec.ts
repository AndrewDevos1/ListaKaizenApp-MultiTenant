import { ConflictException, NotFoundException } from '@nestjs/common';
import { StatusCotacao } from '@prisma/client';
import { CotacoesService } from './cotacoes.service';

describe('CotacoesService', () => {
  const makeService = () => {
    const prisma = {
      submissao: { findMany: jest.fn() },
      pedido: { findMany: jest.fn() },
      $transaction: jest.fn(),
    } as any;
    return { prisma, service: new CotacoesService(prisma) };
  };

  it('deve bloquear submissao de outro restaurante ao criar cotacao', async () => {
    const { prisma, service } = makeService();
    prisma.submissao.findMany.mockResolvedValue([{ id: 1 }]);
    await expect(service.create(10, { titulo: 'Cotacao invalida', submissaoIds: [1, 2] })).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.pedido.findMany).not.toHaveBeenCalled();
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('deve agregar somente pedidos aprovados por item ao criar cotacao legado', async () => {
    const { prisma, service } = makeService();
    prisma.submissao.findMany.mockResolvedValue([{ id: 1 }, { id: 2 }]);
    prisma.pedido.findMany.mockResolvedValue([
      { itemId: 100, qtdSolicitada: 3, item: { id: 100, fornecedorId: 9 } },
      { itemId: 100, qtdSolicitada: 4, item: { id: 100, fornecedorId: 9 } },
    ]);
    const cotacaoCriada = { id: 77, restauranteId: 10, itens: [{ itemId: 100, fornecedorId: 9, qtdSolicitada: 7 }] };
    const tx = { cotacao: { create: jest.fn().mockResolvedValue(cotacaoCriada) } };
    prisma.$transaction.mockImplementation(async (callback: (trx: typeof tx) => Promise<unknown>) => callback(tx));
    await expect(service.create(10, { titulo: 'Cotacao semanal', submissaoIds: [1, 2] })).resolves.toEqual(cotacaoCriada);
    expect(tx.cotacao.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ itens: { create: [{ itemId: 100, fornecedorId: 9, qtdSolicitada: 7 }] } }) }));
  });

  it('não cria cotação legado quando fornecedorId é zero', async () => {
    const { prisma, service } = makeService();
    const tx = { fornecedor: { findFirst: jest.fn().mockResolvedValue(null) }, cotacao: { create: jest.fn() } };
    prisma.submissao.findMany.mockResolvedValue([]);
    prisma.$transaction.mockImplementation(async (callback: (trx: typeof tx) => Promise<unknown>) => callback(tx));

    await expect(service.create(10, { fornecedorId: 0 })).rejects.toBeInstanceOf(NotFoundException);
    expect(tx.cotacao.create).not.toHaveBeenCalled();
  });

  it('gera deficits do fornecedor selecionado, soma refs por item e ignora saldo suficiente ou outro fornecedor', async () => {
    const { prisma, service } = makeService();
    const tx = {
      fornecedor: { findFirst: jest.fn().mockResolvedValue({ id: 7 }) },
      listaItemRef: { findMany: jest.fn().mockResolvedValue([
        { id: 2, itemId: 11, quantidadeMinima: 10, quantidadeAtual: 3, item: { fornecedorId: 7 } },
        { id: 1, itemId: 11, quantidadeMinima: 5, quantidadeAtual: 1, item: { fornecedorId: 7 } },
        { id: 3, itemId: 12, quantidadeMinima: 2, quantidadeAtual: 2, item: { fornecedorId: 7 } },
        { id: 4, itemId: 13, quantidadeMinima: 9, quantidadeAtual: 1, item: { fornecedorId: 8 } },
      ]) },
      cotacao: { findFirst: jest.fn().mockResolvedValue(null), create: jest.fn().mockResolvedValue({ id: 5 }) },
      $queryRaw: jest.fn().mockResolvedValue([
        { itemId: 11, quantidadeMinima: 10, quantidadeAtual: 3 },
        { itemId: 11, quantidadeMinima: 5, quantidadeAtual: 1 },
        { itemId: 12, quantidadeMinima: 2, quantidadeAtual: 2 },
      ]),
      $executeRaw: jest.fn(),
    };
    prisma.$transaction.mockImplementation(async (callback: (trx: typeof tx) => Promise<unknown>) => callback(tx));
    await service.create(10, { titulo: 'Reposição', fornecedorId: 7 });
    expect(tx.cotacao.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ itens: { create: [{ itemId: 11, fornecedorId: 7, qtdSolicitada: 11 }] } }) }));
  });

  it('não cria cotação quando não há déficit', async () => {
    const { prisma, service } = makeService();
    const tx = {
      fornecedor: { findFirst: jest.fn().mockResolvedValue({ id: 7 }) },
      listaItemRef: { findMany: jest.fn().mockResolvedValue([{ id: 1, itemId: 11, quantidadeMinima: 2, quantidadeAtual: 2, item: { fornecedorId: 7 } }]) },
      cotacao: { findFirst: jest.fn(), create: jest.fn() },
      $queryRaw: jest.fn().mockResolvedValue([{ itemId: 11, quantidadeMinima: 2, quantidadeAtual: 2 }]),
      $executeRaw: jest.fn(),
    };
    prisma.$transaction.mockImplementation(async (callback: (trx: typeof tx) => Promise<unknown>) => callback(tx));
    await expect(service.create(10, { fornecedorId: 7 })).rejects.toBeInstanceOf(ConflictException);
    expect(tx.cotacao.create).not.toHaveBeenCalled();
  });

  it('recusa fornecedor de outro tenant', async () => {
    const { prisma, service } = makeService();
    const tx = { fornecedor: { findFirst: jest.fn().mockResolvedValue(null) } };
    prisma.$transaction.mockImplementation(async (callback: (trx: typeof tx) => Promise<unknown>) => callback(tx));
    await expect(service.create(10, { fornecedorId: 7 })).rejects.toBeInstanceOf(NotFoundException);
  });

  it('não altera catálogo nem histórico ao salvar preço da cotação', async () => {
    const { prisma, service } = makeService();
    prisma.cotacaoItem = { findFirst: jest.fn().mockResolvedValue({ id: 1 }), update: jest.fn().mockResolvedValue({ precoUnitario: 12 }) };
    await service.updateCotacaoItem(1, { precoUnitario: 12 }, 10);
    expect(prisma).not.toHaveProperty('item');
    expect(prisma).not.toHaveProperty('historicoPrecoItem');
  });
});
