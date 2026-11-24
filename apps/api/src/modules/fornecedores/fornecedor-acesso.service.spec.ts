import { ConflictException } from '@nestjs/common';
import { FornecedorAcessoService } from './fornecedor-acesso.service';

describe('FornecedorAcessoService', () => {
  const tx = {
    fornecedor: { findFirst: jest.fn() },
    fornecedorConvite: { create: jest.fn(), updateMany: jest.fn(), findFirst: jest.fn() },
    fornecedorAcesso: { updateMany: jest.fn(), findFirst: jest.fn() },
    usuario: { updateMany: jest.fn() },
    appLog: { create: jest.fn() },
  };
  const prisma = { ...tx, $transaction: jest.fn() } as any;
  const service = new FornecedorAcessoService(prisma);

  beforeEach(() => {
    jest.resetAllMocks();
    prisma.$transaction.mockImplementation((work: (client: typeof tx) => unknown) => work(tx));
  });

  it('aprova uma única vez por update condicional e audita na mesma transação', async () => {
    tx.fornecedorAcesso.updateMany.mockResolvedValue({ count: 1 });
    tx.usuario.updateMany.mockResolvedValue({ count: 1 });

    await expect(service.aprovar(4, 8, 2, 99)).resolves.toEqual({ status: 'APROVADO' });

    expect(tx.fornecedorAcesso.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { fornecedorId: 4, usuarioId: 8, restauranteId: 2, status: 'PENDENTE' },
    }));
    expect(tx.appLog.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ acao: 'FORNECEDOR_ACESSO_APROVADO', restauranteId: 2, usuarioId: 99 }) }));
  });

  it('rejeita segundo aprovador sem alterar usuário ou auditar', async () => {
    tx.fornecedorAcesso.updateMany.mockResolvedValue({ count: 0 });

    await expect(service.aprovar(4, 8, 2, 99)).rejects.toBeInstanceOf(ConflictException);

    expect(tx.usuario.updateMany).not.toHaveBeenCalled();
    expect(tx.appLog.create).not.toHaveBeenCalled();
  });

  it('revoga convite pendente condicionalmente, audita uma vez e torna repetição idempotente', async () => {
    tx.fornecedorConvite.updateMany.mockResolvedValueOnce({ count: 1 }).mockResolvedValueOnce({ count: 0 });
    tx.fornecedorConvite.findFirst.mockResolvedValue({ revogadoEm: new Date(), usadoEm: null });

    await expect(service.revogarConvite(4, 8, 2, 99)).resolves.toEqual({ status: 'REVOGADO' });
    await expect(service.revogarConvite(4, 8, 2, 99)).resolves.toEqual({ status: 'REVOGADO' });

    expect(tx.fornecedorConvite.updateMany).toHaveBeenNthCalledWith(1, expect.objectContaining({
      where: { id: 8, fornecedorId: 4, restauranteId: 2, usadoEm: null, revogadoEm: null },
    }));
    expect(tx.appLog.create).toHaveBeenCalledTimes(1);
    expect(tx.appLog.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ acao: 'FORNECEDOR_CONVITE_REVOGADO', restauranteId: 2, usuarioId: 99 }) }));
  });

  it('revoga vínculo ativo, desabilita login e audita atomicamente', async () => {
    tx.fornecedorAcesso.updateMany.mockResolvedValue({ count: 1 });
    tx.usuario.updateMany.mockResolvedValue({ count: 1 });

    await expect(service.revogar(4, 8, 2, 99)).resolves.toEqual({ status: 'REVOGADO' });

    expect(tx.fornecedorAcesso.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { fornecedorId: 4, usuarioId: 8, restauranteId: 2, status: { in: ['PENDENTE', 'APROVADO'] } },
    }));
    expect(tx.usuario.updateMany).toHaveBeenCalledWith({ where: { id: 8, restauranteId: 2, role: 'SUPPLIER' }, data: { aprovado: false } });
    expect(tx.appLog.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ acao: 'FORNECEDOR_ACESSO_REVOGADO', restauranteId: 2, usuarioId: 99 }) }));
  });
});
