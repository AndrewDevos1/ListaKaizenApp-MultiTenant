import { NotFoundException } from '@nestjs/common';
import { RestaurantesService } from './restaurantes.service';
import { RestaurantesController } from './restaurantes.controller';

describe('RestaurantesController password boundary', () => {
  it('rejects UTF-8 passwords over 72 bytes before hashing', () => {
    const service = { alterarSenhaUsuario: jest.fn() };
    const controller = new RestaurantesController(service as any);
    expect(() => controller.alterarSenhaUsuario(7, 3, 'é'.repeat(37))).toThrow();
    expect(service.alterarSenhaUsuario).not.toHaveBeenCalled();
  });
});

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

  it('does not label orphan restaurants as legacy without evidence', async () => {
    const { prisma, service } = makeService();
    prisma.restaurante.findMany.mockResolvedValue([{ id: 7, nome: 'Novo', owner: null, _count: { usuarios: 0 } }]);
    prisma.usuario.findMany.mockResolvedValue([]);
    expect((await service.findAll())[0].ownerSource).toBeNull();
  });

  it('propagates an admin lookup failure instead of returning partial data', async () => {
    const { prisma, service } = makeService();
    prisma.restaurante.findMany.mockResolvedValue([{ id: 7, nome: 'Sintético', _count: { usuarios: 1 } }]);
    prisma.usuario.findMany.mockRejectedValue(new Error('admin lookup unavailable'));

    await expect(service.findAll()).rejects.toThrow('admin lookup unavailable');
  });
});

describe('RestaurantesService password admin paths', () => {
  it.each(['alterarSenhaUsuario', 'resetarSenhaUsuario'] as const)('%s rotates and revokes credentials in one transaction', async (method) => {
    const tx = {
      usuario: { update: jest.fn().mockResolvedValue({}) },
      credentialToken: { updateMany: jest.fn() },
      impersonationSession: { updateMany: jest.fn() },
    };
    const prisma = {
      usuario: { findFirst: jest.fn().mockResolvedValue({ id: 7 }), update: jest.fn() },
      $transaction: jest.fn((fn) => fn(tx)),
    };
    const service = new RestaurantesService(prisma as any);
    if (method === 'alterarSenhaUsuario') await service.alterarSenhaUsuario(3, 7, 'segredo forte');
    else await service.resetarSenhaUsuario(3, 7);
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(prisma.usuario.update).not.toHaveBeenCalled();
    expect(tx.usuario.update).toHaveBeenCalledWith({ where: { id: 7 }, data: { senha: expect.any(String), credentialVersion: { increment: 1 } } });
    expect(tx.credentialToken.updateMany).toHaveBeenCalledWith({ where: { userId: 7, consumedAt: null }, data: { consumedAt: expect.any(Date) } });
    expect(tx.impersonationSession.updateMany).toHaveBeenCalledWith({ where: { OR: [{ operatorId: 7 }, { targetUserId: 7 }], endedAt: null, revokedAt: null }, data: { revokedAt: expect.any(Date) } });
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
