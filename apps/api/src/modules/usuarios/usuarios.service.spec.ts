import * as bcrypt from 'bcrypt';
import { validateSync } from 'class-validator';
import { AlterarSenhaDto } from './dto/alterar-senha.dto';
import { CriarUsuarioDto } from './dto/criar-usuario.dto';
import { Prisma } from '@prisma/client';
import { UsuariosService } from './usuarios.service';

describe('Password DTO byte limit', () => {
  it.each([AlterarSenhaDto, CriarUsuarioDto])('%s rejects UTF-8 passwords over 72 bytes', (Dto) => {
    const dto = Object.assign(new Dto(), { novaSenha: 'é'.repeat(37), senha: 'é'.repeat(37), nome: 'Nome', email: 'a@example.com' });
    expect(validateSync(dto).some(error => ['novaSenha', 'senha'].includes(error.property))).toBe(true);
  });
});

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

describe('UsuariosService credential mutations', () => {
  const makeService = () => {
    const tx = {
      usuario: { update: jest.fn().mockResolvedValue({}) },
      credentialToken: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
      impersonationSession: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
    };
    const prisma = {
      usuario: { findFirst: jest.fn().mockResolvedValue({ id: 7 }), update: jest.fn() },
      $transaction: jest.fn((fn) => fn(tx)),
    };
    return { prisma, tx, service: new UsuariosService(prisma as any) };
  };

  it.each(['alterarSenha', 'resetarSenha'] as const)('%s rotates credentials and revokes pending tokens/sessions atomically', async (method) => {
    const { prisma, tx, service } = makeService();
    if (method === 'alterarSenha') await service.alterarSenha(7, 3, { novaSenha: 'segredo forte' });
    else await service.resetarSenha(7, 3);
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(prisma.usuario.update).not.toHaveBeenCalled();
    expect(tx.usuario.update).toHaveBeenCalledWith({ where: { id: 7 }, data: { senha: expect.any(String), credentialVersion: { increment: 1 } } });
    expect(tx.credentialToken.updateMany).toHaveBeenCalledWith({ where: { userId: 7, consumedAt: null }, data: { consumedAt: expect.any(Date) } });
    expect(tx.impersonationSession.updateMany).toHaveBeenCalledWith({ where: { OR: [{ operatorId: 7 }, { targetUserId: 7 }], endedAt: null, revokedAt: null }, data: { revokedAt: expect.any(Date) } });
  });

  it('rejects direct admin email changes without mutating user', async () => {
    const { prisma, service } = makeService();
    await expect(service.update(7, 3, { email: 'replacement@example.com' })).rejects.toThrow();
    expect(prisma.usuario.update).not.toHaveBeenCalled();
  });
});

describe('UsuariosService.resetarSenha', () => {
  it('hashes one cryptographically generated temporary password', async () => {
    const tx = {
      usuario: { update: jest.fn().mockResolvedValue({}) },
      credentialToken: { updateMany: jest.fn() },
      impersonationSession: { updateMany: jest.fn() },
    };
    const prisma = {
      usuario: { findFirst: jest.fn().mockResolvedValue({ id: 7 }) },
      $transaction: jest.fn((fn) => fn(tx)),
    };
    const service = new UsuariosService(prisma as any);

    const { novaSenha } = await service.resetarSenha(7, 3);

    expect(novaSenha).toMatch(/^[A-Za-z0-9_-]{32}$/);
    expect(await bcrypt.compare(novaSenha, tx.usuario.update.mock.calls[0][0].data.senha)).toBe(true);
  });
});
