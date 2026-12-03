import { ItemsService } from './items.service';

describe('ItemsService.getEstatisticas', () => {
  it('uses tenant-scoped 30-day submissions and eligible stock references only', async () => {
    const prisma = {
      listaItemRef: { findMany: jest.fn().mockResolvedValue([]) },
      submissao: { groupBy: jest.fn().mockResolvedValue([]) },
      lista: { count: jest.fn().mockResolvedValue(0) },
    };
    const service = new ItemsService(prisma as any);

    await expect(service.getEstatisticas(3)).resolves.toMatchObject({
      resumo: { totalListas: 0, totalItens: 0, itensOk: 0, itensFaltantes: 0 },
    });
    expect(prisma.listaItemRef.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        quantidadeMinima: { gt: 0 },
        usaThreshold: true,
        lista: { restauranteId: 3, deletado: false },
      }),
    }));
    expect(prisma.submissao.groupBy).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        restauranteId: 3,
        criadoEm: { gte: expect.any(Date) },
        status: { not: 'ARQUIVADO' },
      }),
    }));
  });
});
