import { BadRequestException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuthService } from './auth.service';

describe('AuthService', () => {
  it('normaliza P2002 de cadastro concorrente para mensagem de convite não enumerativa', async () => {
    const prisma = {
      $transaction: jest.fn().mockRejectedValue(new Prisma.PrismaClientKnownRequestError('duplicate', { code: 'P2002', clientVersion: 'test' })),
    } as any;
    const service = new AuthService(prisma, {} as any);

    await expect(service.register({ nome: 'Supplier', email: 'supplier@x.test', senha: 'password123', conviteFornecedorToken: 'convite-valido' }))
      .rejects.toEqual(new BadRequestException('Cadastro requer convite válido'));
  });

  it('consumes an email-free invite once and binds its tenant and role', async () => {
    const tx = {
      conviteToken: {
        findUnique: jest.fn().mockResolvedValue({ id: 9, restauranteId: 3, role: 'COLLABORATOR', email: null, usado: false, expiresAt: new Date(Date.now() + 60_000) }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      usuario: {
        findUnique: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockResolvedValue({ id: 5, nome: 'Ana', email: 'ana@synthetic.test' }),
      },
    };
    const prisma = { $transaction: jest.fn((callback) => callback(tx)) } as any;
    const service = new AuthService(prisma, {} as any);

    await expect(service.register({ nome: 'Ana', email: 'ana@synthetic.test', username: 'ana', senha: 'password123', conviteToken: 'single-use-link' }))
      .resolves.toMatchObject({ user: { id: 5, email: 'ana@synthetic.test' } });
    expect(tx.usuario.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ restauranteId: 3, role: 'COLLABORATOR', aprovado: true }),
    }));
    expect(tx.conviteToken.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ id: 9, usado: false }),
    }));
  });

  it('rejects an email-bound invite used by another address without consuming it', async () => {
    const tx = {
      conviteToken: {
        findUnique: jest.fn().mockResolvedValue({ id: 9, restauranteId: 3, role: 'COLLABORATOR', email: 'bound@synthetic.test', usado: false, expiresAt: new Date(Date.now() + 60_000) }),
        updateMany: jest.fn(),
      },
    };
    const prisma = { $transaction: jest.fn((callback) => callback(tx)) } as any;
    const service = new AuthService(prisma, {} as any);

    await expect(service.register({ nome: 'Ana', email: 'other@synthetic.test', senha: 'password123', conviteToken: 'bound-link' }))
      .rejects.toEqual(new BadRequestException('Cadastro requer convite válido'));
    expect(tx.conviteToken.updateMany).not.toHaveBeenCalled();
  });

  it('uses the exact persisted identifier contract without username case-folding', async () => {
    const prisma = {
      usuario: { findMany: jest.fn().mockResolvedValue([]) },
    } as any;
    const service = new AuthService(prisma, {} as any);

    await expect(service.login({ email: 'ANA@EXAMPLE.COM', senha: 'senha' })).rejects.toThrow('Credenciais inválidas');
    expect(prisma.usuario.findMany).toHaveBeenLastCalledWith({
      where: { OR: [{ email: 'ANA@EXAMPLE.COM' }, { username: 'ANA@EXAMPLE.COM' }] },
      take: 2,
    });

    await expect(service.login({ email: 'Ana_01', senha: 'senha' })).rejects.toThrow('Credenciais inválidas');
    expect(prisma.usuario.findMany).toHaveBeenLastCalledWith({
      where: { OR: [{ email: 'Ana_01' }, { username: 'Ana_01' }] },
      take: 2,
    });
  });

  it('retorna módulos atuais no perfil para renovar sessão persistida', async () => {
    const prisma = {
      usuario: {
        findUnique: jest.fn().mockResolvedValue({
          id: 7, nome: 'Ana', email: 'ana@example.com', username: null, role: 'COLLABORATOR',
          ativo: true, aprovado: true, avatarUrl: null, restauranteId: 3,
          restaurante: { id: 3, nome: 'Central', moduloPonto: true, moduloFuncionarios: false, moduloCatalogoFornecedor: false },
        }),
      },
    } as any;
    const service = new AuthService(prisma, {} as any);

    await expect(service.getProfile(7)).resolves.toMatchObject({
      restauranteId: 3,
      modulos: { moduloPonto: true, moduloFuncionarios: false, moduloCatalogoFornecedor: false },
    });
  });
});
