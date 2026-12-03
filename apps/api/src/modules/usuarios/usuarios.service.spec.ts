import * as bcrypt from 'bcrypt';
import { Prisma } from '@prisma/client';
import { UsuariosService } from './usuarios.service';

describe('UsuariosService.deletar', () => {
  const usuario = { id: 7, restauranteId: 3, role: 'COLLABORATOR' };

  it('desativa ao receber restrição referencial, preservando histórico', async () => {
    const prisma = {
      usuario: {
        findFirst: jest.fn().mockResolvedValue(usuario),
        deleteMany: jest.fn().mockRejectedValue(new Prisma.PrismaClientKnownRequestError('fk', { code: 'P2003', clientVersion: 'test' })),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
    };
    const service = new UsuariosService(prisma as any);

    await expect(service.deletar(7, 3)).resolves.toEqual({
      message: 'Usuário possui histórico e foi desativado.',
      desativado: true,
    });
    expect(prisma.usuario.updateMany).toHaveBeenCalledWith({
      where: { id: 7, restauranteId: 3, role: { not: 'SUPER_ADMIN' } },
      data: { ativo: false },
    });
  });

  it('rejects protected users without deleting or deactivating', async () => {
    const prisma = {
      usuario: {
        findFirst: jest.fn().mockResolvedValue({ ...usuario, role: 'SUPER_ADMIN' }),
        deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
        updateMany: jest.fn(),
      },
    };
    const service = new UsuariosService(prisma as any);

    await expect(service.deletar(7, 3)).rejects.toThrow('Usuário protegido não pode ser excluído');
    expect(prisma.usuario.deleteMany).toHaveBeenCalledWith({
      where: { id: 7, restauranteId: 3, role: { not: 'SUPER_ADMIN' } },
    });
    expect(prisma.usuario.updateMany).not.toHaveBeenCalled();
  });
});

describe('UsuariosService.resetarSenha', () => {
  it('hashes one cryptographically generated temporary password', async () => {
    const prisma = {
      usuario: {
        findFirst: jest.fn().mockResolvedValue({ id: 7 }),
        update: jest.fn().mockResolvedValue({}),
      },
    };
    const service = new UsuariosService(prisma as any);

    const { novaSenha } = await service.resetarSenha(7, 3);

    expect(novaSenha).toMatch(/^[A-Za-z0-9_-]{32}$/);
    expect(prisma.usuario.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 7 },
      data: { senha: expect.any(String) },
    }));
    expect(await bcrypt.compare(novaSenha, prisma.usuario.update.mock.calls[0][0].data.senha)).toBe(true);
  });
});
