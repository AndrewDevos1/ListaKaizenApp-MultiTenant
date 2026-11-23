import { NotFoundException } from '@nestjs/common';
import { ProntuariosService } from './prontuarios.service';

describe('ProntuariosService', () => {
  const prisma = {
    usuario: { findFirst: jest.fn() },
    atestado: { findMany: jest.fn() },
    classificacaoAusencia: { findMany: jest.fn() },
  } as any;
  const service = new ProntuariosService(prisma);

  beforeEach(() => jest.resetAllMocks());

  it('reúne somente o prontuário do funcionário do tenant', async () => {
    prisma.usuario.findFirst.mockResolvedValue({ id: 7, nome: 'Ana', ativo: true });
    prisma.atestado.findMany.mockResolvedValue([{ id: 4, restauranteId: 3 }]);
    prisma.classificacaoAusencia.findMany.mockResolvedValue([{ id: 5, restauranteId: 3 }]);

    await expect(service.consultar(3, 7)).resolves.toEqual({
      funcionario: { id: 7, nome: 'Ana', ativo: true },
      atestados: [{ id: 4, restauranteId: 3 }],
      ausencias: [{ id: 5, restauranteId: 3 }],
    });

    expect(prisma.usuario.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 7, restauranteId: 3, role: 'COLLABORATOR' },
      select: { id: true, nome: true, ativo: true },
    }));
    expect(prisma.atestado.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { usuarioId: 7, restauranteId: 3 } }));

    const funcionarioSelect = prisma.usuario.findFirst.mock.calls[0][0].select;
    for (const campo of ['email', 'username', 'role', 'aprovado', 'criadoEm']) expect(funcionarioSelect).not.toHaveProperty(campo);
    expect(prisma.classificacaoAusencia.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { usuarioId: 7, restauranteId: 3 } }));
  });

  it('oculta funcionário de outro tenant', async () => {
    prisma.usuario.findFirst.mockResolvedValue(null);

    await expect(service.consultar(3, 8)).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.atestado.findMany).not.toHaveBeenCalled();
  });
});
