import { ForbiddenException } from '@nestjs/common';
import { ContadorService } from './contador.service';

describe('ContadorService', () => {
  const tx = {
    contadorRestaurante: { upsert: jest.fn() },
    contadorFuncionario: { upsert: jest.fn(), deleteMany: jest.fn() },
  };
  const prisma = {
    contadorRestaurante: { findMany: jest.fn(), findFirst: jest.fn() },
    contadorFuncionario: { findMany: jest.fn(), findFirst: jest.fn() },
    usuario: { findFirst: jest.fn() },
    registroPonto: { findMany: jest.fn() },
    $transaction: jest.fn((callback: (client: typeof tx) => unknown) => callback(tx)),
  } as any;
  const espelho = { consultar: jest.fn() } as any;
  const documentos = { listar: jest.fn(), obter: jest.fn() } as any;
  const service = new ContadorService(prisma, espelho, documentos);

  beforeEach(() => jest.clearAllMocks());

  it('recusa funcionário fora do vínculo explícito antes de consultar ponto', async () => {
    prisma.contadorFuncionario.findFirst.mockResolvedValue(null);
    await expect(service.ponto(7, 10, 99)).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.registroPonto.findMany).not.toHaveBeenCalled();
  });

  it('lista somente metadados de funcionário ativo vinculado', async () => {
    prisma.contadorRestaurante.findFirst.mockResolvedValue({ id: 1 });
    prisma.contadorFuncionario.findMany.mockResolvedValue([{ funcionario: { id: 99, nome: 'Ana' } }]);
    await expect(service.funcionarios(7, 10)).resolves.toEqual([{ id: 99, nome: 'Ana' }]);
    expect(prisma.contadorFuncionario.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ contadorId: 7, restauranteId: 10, funcionario: { restauranteId: 10, role: 'COLLABORATOR', ativo: true } }) }));
  });

  it('não lista documentos sem permissão DOCUMENTOS', async () => {
    prisma.contadorFuncionario.findFirst.mockResolvedValue(null);
    await expect(service.documentos(7, 10, 99)).rejects.toBeInstanceOf(ForbiddenException);
    expect(documentos.listar).not.toHaveBeenCalled();
  });

  it('encaminha bytes somente após vínculo DOCUMENTOS', async () => {
    prisma.contadorFuncionario.findFirst.mockResolvedValue({ id: 1 });
    documentos.obter.mockResolvedValue({ bytes: Buffer.from('x') });
    await expect(service.obterDocumento(7, 10, 99, 3)).resolves.toEqual({ bytes: Buffer.from('x') });
    expect(documentos.obter).toHaveBeenCalledWith(10, 99, 3, 7);
  });

  it('revoga todos os vínculos em uma transação quando permissões são vazias', async () => {
    prisma.usuario.findFirst.mockResolvedValueOnce({ id: 2, role: 'ADMIN' }).mockResolvedValueOnce({ id: 7, role: 'CONTADOR' });
    await service.configurarVinculo(2, 10, 7, 99, [] as any);
    expect(tx.contadorFuncionario.deleteMany).toHaveBeenCalledWith({ where: { contadorId: 7, restauranteId: 10 } });
  });
});
