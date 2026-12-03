import { NotFoundException } from '@nestjs/common';
import { RestaurantesService } from './restaurantes.service';

describe('RestaurantesService.findAll', () => {
  const makeService = () => {
    const prisma = {
      restaurante: { findMany: jest.fn() },
      usuario: { findMany: jest.fn() },
    };
    return { prisma, service: new RestaurantesService(prisma as any) };
  };

  it('returns an empty list only when the restaurant query succeeds empty', async () => {
    const { prisma, service } = makeService();
    prisma.restaurante.findMany.mockResolvedValue([]);

    await expect(service.findAll()).resolves.toEqual([]);
    expect(prisma.usuario.findMany).not.toHaveBeenCalled();
  });

  it('propagates a restaurant query failure instead of returning an empty list', async () => {
    const { prisma, service } = makeService();
    prisma.restaurante.findMany.mockRejectedValue(new Error('database unavailable'));

    await expect(service.findAll()).rejects.toThrow('database unavailable');
  });

  it('propagates an admin lookup failure instead of returning partial data', async () => {
    const { prisma, service } = makeService();
    prisma.restaurante.findMany.mockResolvedValue([{ id: 7, nome: 'Sintético', _count: { usuarios: 1 } }]);
    prisma.usuario.findMany.mockRejectedValue(new Error('admin lookup unavailable'));

    await expect(service.findAll()).rejects.toThrow('admin lookup unavailable');
  });
});

describe('RestaurantesService módulos', () => {
  const makeService = () => {
    const tx = {
      restaurante: {
        findUnique: jest.fn(),
        update: jest.fn(),
      },
      appLog: { create: jest.fn() },
    };
    const prisma = {
      ...tx,
      $transaction: jest.fn((fn) => fn(tx)),
    } as any;
    return { prisma, service: new RestaurantesService(prisma) };
  };

  it('altera apenas módulos do restaurante solicitado', async () => {
    const { prisma, service } = makeService();
    prisma.restaurante.findUnique.mockResolvedValue({ id: 7, moduloPonto: false, moduloFuncionarios: true });
    prisma.restaurante.update.mockResolvedValue({ id: 7, moduloPonto: true });

    await service.updateModulos(7, { moduloPonto: true }, 3);

    expect(prisma.restaurante.update).toHaveBeenCalledWith({
      where: { id: 7 },
      data: { moduloPonto: true },
    });
    expect(prisma.appLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        acao: 'ATUALIZAR_MODULOS_RESTAURANTE',
        entidade: 'Restaurante',
        entidadeId: 7,
      }),
    });
  });

  it('não atualiza módulos de restaurante inexistente', async () => {
    const { prisma, service } = makeService();
    prisma.restaurante.findUnique.mockResolvedValue(null);

    await expect(service.updateModulos(99, { moduloPonto: true }, 3))
      .rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.restaurante.update).not.toHaveBeenCalled();
  });
});
