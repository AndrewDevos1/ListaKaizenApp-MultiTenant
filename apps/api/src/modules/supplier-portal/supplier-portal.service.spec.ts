import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { SupplierPortalService } from './supplier-portal.service';

const access = { usuarioId: 7, fornecedorId: 3, restauranteId: 1, status: 'APROVADO', fornecedor: { id: 3, nome: 'Fornecedor A', ativo: true, restauranteId: 1 } };

function setup(binding: any = access) {
  const prisma: any = {
    fornecedorAcesso: { findFirst: jest.fn().mockResolvedValue(binding) },
    item: { findMany: jest.fn().mockResolvedValue([]), findFirst: jest.fn(), create: jest.fn(), update: jest.fn() },
    historicoPrecoItem: { findMany: jest.fn().mockResolvedValue([]), count: jest.fn().mockResolvedValue(0), create: jest.fn() },
    usuario: { findUnique: jest.fn().mockResolvedValue({ id: 7, nome: 'Supplier', email: 'supplier@example.test' }) },
    $transaction: jest.fn((work: any) => work(prisma)),
  };
  return { prisma, service: new SupplierPortalService(prisma) };
}

describe('SupplierPortalService', () => {
  it('isolates catalog and profile to approved active own binding', async () => {
    const { prisma, service } = setup();
    await service.catalogo(7, 1);
    await service.perfil(7, 1);
    expect(prisma.fornecedorAcesso.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { usuarioId: 7, restauranteId: 1, status: 'APROVADO', fornecedor: { ativo: true, restauranteId: 1 } } }));
    expect(prisma.item.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ fornecedorId: 3, restauranteId: 1 }) }));
  });

  it('rejects an approved binding from another tenant', async () => {
    const { prisma, service } = setup();
    prisma.fornecedorAcesso.findFirst.mockImplementation(({ where }: any) => Promise.resolve(where.restauranteId === 1 ? null : { ...access, restauranteId: 2, fornecedor: { ...access.fornecedor, restauranteId: 2 } }));
    await expect(service.catalogo(7, 1)).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.fornecedorAcesso.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { usuarioId: 7, restauranteId: 1, status: 'APROVADO', fornecedor: { ativo: true, restauranteId: 1 } } }));
  });

  it.each(['PENDENTE', 'REVOGADO', 'INATIVO'])('rejects pending, revoked or inactive binding: %s', async () => {
    const { service } = setup(null);
    await expect(service.catalogo(7, 1)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('rejects a fornecedor linked to another tenant', async () => {
    const { service } = setup({ ...access, fornecedor: { ...access.fornecedor, restauranteId: 2 } });
    await expect(service.catalogo(7, 1)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('rejects tampered item IDs outside own supplier tenant', async () => {
    const { prisma, service } = setup();
    prisma.item.findFirst.mockResolvedValue(null);
    await expect(service.historico(7, 1, 99)).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.historicoPrecoItem.findMany).not.toHaveBeenCalled();
  });

  it('writes price history only for own catalog item', async () => {
    const { prisma, service } = setup();
    prisma.item.findFirst.mockResolvedValue({ id: 5, restauranteId: 1, fornecedorId: 3, precoAtual: 10 });
    prisma.item.findFirst.mockResolvedValue({ id: 5, restauranteId: 1, fornecedorId: 3, precoAtual: 10 });
    prisma.item.update.mockResolvedValue({ id: 5, precoAtual: 12 });
    await service.atualizar(7, 1, 5, { precoAtual: 12 }, { id: 7, nome: 'Supplier' });
    expect(prisma.historicoPrecoItem.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ itemId: 5, fornecedorId: 3, restauranteId: 1, precoAnterior: 10, precoNovo: 12 }) }));
  });
});
