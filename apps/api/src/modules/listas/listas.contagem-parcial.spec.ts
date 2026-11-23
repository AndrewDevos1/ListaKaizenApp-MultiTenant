import { ConflictException } from '@nestjs/common';
import { ListasService } from './listas.service';

describe('ListasService contagem parcial concorrente', () => {
  it('rejeita retry com saldo esperado obsoleto sem sobrescrever recebimento', async () => {
    const tx = {
      $executeRaw: jest.fn(),
      $queryRaw: jest.fn().mockResolvedValue([{ id: 10, quantidade_atual: 15 }]),
      listaColaborador: { findFirst: jest.fn().mockResolvedValue({ id: 1 }) },
      listaItemRef: { update: jest.fn() },
    };
    const prisma = { $transaction: jest.fn((fn) => fn(tx)) };
    const service = new ListasService(prisma as any, {} as any);

    await expect(service.atualizarEstoque(1, 99, {
      itens: [{ itemRefId: 10, quantidadeAtual: 8, quantidadeEsperada: 10 }],
    } as any, 7)).rejects.toBeInstanceOf(ConflictException);

    expect(tx.listaItemRef.update).not.toHaveBeenCalled();
  });
});
