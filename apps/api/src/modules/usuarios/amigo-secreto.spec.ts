import { ForbiddenException } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { UsuariosController } from './usuarios.controller';
import { UsuariosService } from './usuarios.service';

describe('participantes do Amigo Secreto', () => {
  const prisma: any = { usuario: { findMany: jest.fn() }, restaurante: { findFirst: jest.fn() } };
  const service = new UsuariosService(prisma);
  const controller = new UsuariosController(service);
  beforeEach(() => jest.resetAllMocks());

  it('retorna apenas id e nome de colaboradores ativos e aprovados do tenant', async () => {
    prisma.restaurante.findFirst.mockResolvedValue({ id: 7 });
    prisma.usuario.findMany.mockResolvedValue([{ id: 3, nome: 'Maria' }]);
    await expect(controller.participantesAmigoSecreto(7, { id: 1, restauranteId: 7, role: 'ADMIN' } as any)).resolves.toEqual([{ id: 3, nome: 'Maria' }]);
    expect(prisma.usuario.findMany).toHaveBeenCalledWith({ where: { restauranteId: 7, role: 'COLLABORATOR', ativo: true, aprovado: true }, select: { id: true, nome: true }, orderBy: [{ nome: 'asc' }, { id: 'asc' }] });
  });

  it('nega outro tenant, papel e personificação antes de qualquer leitura', async () => {
    for (const actor of [{ id: 1, restauranteId: 8, role: UserRole.ADMIN }, { id: 1, restauranteId: 7, role: UserRole.COLLABORATOR }, { id: 1, restauranteId: 7, role: UserRole.ADMIN, impersonating: true }]) {
      await expect(service.participantesAmigoSecreto(7, actor)).rejects.toBeInstanceOf(ForbiddenException);
    }
    expect(prisma.usuario.findMany).not.toHaveBeenCalled();
  });
});
