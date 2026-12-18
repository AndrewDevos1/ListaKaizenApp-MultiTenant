import { ForbiddenException } from '@nestjs/common';
import { EntregasEpiService } from './entregas-epi.service';

describe('delegação EPI por destinatário', () => {
  const prisma = {
    $queryRaw: jest.fn(),
    $transaction: jest.fn(),
    entregaEpi: { findFirst: jest.fn(), findMany: jest.fn() },
  } as any;
  const service = new EntregasEpiService(prisma, {} as any);
  const ator = { id: 11, role: 'COLLABORATOR', restauranteId: 3 };
  beforeEach(() => { jest.resetAllMocks(); prisma.$transaction.mockImplementation((fn: any) => fn(prisma)); });

  it('não lê entrega alheia sem concessão atual e não consulta conteúdo', async () => {
    await expect(service.detalheDelegado(3, ator, 91)).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.entregaEpi.findFirst).not.toHaveBeenCalled();
  });

  it('autoriza detalhe somente do destinatário vinculado à concessão atual', async () => {
    prisma.$queryRaw.mockResolvedValueOnce([{ modulo_almoxarifado_epi: true, ativo: true }]).mockResolvedValueOnce([{ cargo_id: 5 }]).mockResolvedValueOnce([{ id: 22 }]).mockResolvedValueOnce([{ id: 5 }]).mockResolvedValueOnce([{ escopo: 'FUNCIONARIO', alvo_id: 22 }]).mockResolvedValueOnce([]);
    prisma.entregaEpi.findFirst.mockResolvedValue({ id: 91, funcionarioId: 22 });
    await expect(service.detalheDelegado(3, ator, 91, 22)).resolves.toMatchObject({ id: 91 });
    expect(prisma.entregaEpi.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ id: 91, restauranteId: 3, funcionarioId: 22 }) }));
  });

  it('não expõe listagem ampla mesmo com concessão restrita', async () => {
    prisma.$queryRaw.mockResolvedValueOnce([{ modulo_almoxarifado_epi: true, ativo: true }]).mockResolvedValueOnce([{ cargo_id: 5 }]).mockResolvedValueOnce([{ id: 22 }]).mockResolvedValueOnce([{ id: 5 }]).mockResolvedValueOnce([{ escopo: 'FUNCIONARIO', alvo_id: 22 }]).mockResolvedValueOnce([]);
    prisma.entregaEpi.findMany.mockResolvedValue([]);
    await service.listarDelegado(3, ator, 22);
    expect(prisma.entregaEpi.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { restauranteId: 3, funcionarioId: 22 } }));
    prisma.$queryRaw.mockReset().mockResolvedValue([]);
    await expect(service.listarDelegado(3, ator, 23)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('falha fechado em personificação, tenant divergente e alvo próprio', async () => {
    for (const candidato of [{ ...ator, impersonating: true }, { ...ator, restauranteId: 4 }]) {
      await expect(service.listarDelegado(3, candidato, 22)).rejects.toBeInstanceOf(ForbiddenException);
    }
    await expect(service.listarDelegado(3, ator, 11)).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.$queryRaw).not.toHaveBeenCalled();
  });
});
