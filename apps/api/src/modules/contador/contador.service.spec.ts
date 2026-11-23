import { ForbiddenException } from '@nestjs/common';
import { ContadorService } from './contador.service';

describe('ContadorService', () => {
  const tx = {
    $executeRaw: jest.fn(),
    appLog: { create: jest.fn() },
    contadorRestaurante: { upsert: jest.fn(), findMany: jest.fn(), findFirst: jest.fn() },
    contadorFuncionario: { upsert: jest.fn(), deleteMany: jest.fn(), findFirst: jest.fn(), findMany: jest.fn() },
    usuario: { findFirst: jest.fn() },
    registroPonto: { findMany: jest.fn() },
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
    tx.contadorFuncionario.findFirst.mockResolvedValue(null);
    await expect(service.ponto(7, 10, 99)).rejects.toBeInstanceOf(ForbiddenException);
    expect(tx.registroPonto.findMany).not.toHaveBeenCalled();
  });

  it('lista restaurantes sob locks ordenados das associações atuais', async () => {
    tx.contadorRestaurante.findMany = jest.fn()
      .mockResolvedValueOnce([{ restauranteId: 20 }, { restauranteId: 10 }])
      .mockResolvedValueOnce([{ restaurante: { id: 10, nome: 'A' }, permissoes: ['PONTO'] }]);
    await expect(service.restaurantes(7)).resolves.toEqual([{ restaurante: { id: 10, nome: 'A' }, permissoes: ['PONTO'] }]);
    expect(prisma.$transaction).toHaveBeenCalled();
    expect(tx.$executeRaw).toHaveBeenCalledTimes(2);
    expect(tx.contadorRestaurante.findMany).toHaveBeenLastCalledWith(expect.objectContaining({ where: { contadorId: 7, restauranteId: { in: [10, 20] }, permissoes: { isEmpty: false } } }));
  });

  it('lista funcionários sob lock e revalida permissão antes de retornar', async () => {
    tx.contadorRestaurante.findFirst = jest.fn().mockResolvedValue({ id: 1 });
    tx.contadorFuncionario.findMany = jest.fn().mockResolvedValue([{ funcionario: { id: 99, nome: 'Ana' } }]);
    await expect(service.funcionarios(7, 10)).resolves.toEqual([{ id: 99, nome: 'Ana' }]);
    expect(prisma.$transaction).toHaveBeenCalled();
    expect(tx.$executeRaw).toHaveBeenCalled();
    expect(tx.contadorRestaurante.findFirst).toHaveBeenCalledTimes(2);
    expect(tx.contadorFuncionario.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ contadorId: 7, restauranteId: 10, funcionario: { restauranteId: 10, role: 'COLLABORATOR', ativo: true } }) }));
  });

  it('não lista documentos sem permissão DOCUMENTOS', async () => {
    tx.contadorFuncionario.findFirst.mockResolvedValue(null);
    await expect(service.documentos(7, 10, 99)).rejects.toBeInstanceOf(ForbiddenException);
    expect(documentos.listar).not.toHaveBeenCalled();
  });

  it('encaminha bytes somente após vínculo DOCUMENTOS', async () => {
    tx.contadorFuncionario.findFirst.mockResolvedValue({ id: 1 });
    documentos.obter.mockResolvedValue({ bytes: Buffer.from('x') });
    await expect(service.obterDocumento(7, 10, 99, 3)).resolves.toEqual({ bytes: Buffer.from('x') });
    expect(documentos.obter).toHaveBeenCalledWith(10, 99, 3, 7, tx);
  });

  it('audita escopo do período consultado em PONTO', async () => {
    tx.contadorFuncionario.findFirst.mockResolvedValue({ id: 1 });
    tx.registroPonto.findMany.mockResolvedValue([]);
    await service.ponto(7, 10, 99, new Date('2026-11-01T00:00:00.000Z'), new Date('2026-11-30T00:00:00.000Z'));
    expect(tx.appLog.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ acao: 'CONTADOR_PONTO_CONSULTADO', detalhes: { dataInicio: '2026-11-01', dataFim: '2026-11-30' } }) }));
  });

  it('audita revogação com funcionário, permissões e estado revoked', async () => {
    tx.usuario.findFirst.mockResolvedValueOnce({ id: 2, role: 'ADMIN' }).mockResolvedValueOnce({ id: 7, role: 'CONTADOR' });
    await service.configurarVinculo(2, 10, 7, 99, [] as any);
    expect(tx.$executeRaw).toHaveBeenCalled();
    expect(tx.contadorFuncionario.deleteMany).toHaveBeenCalledWith({ where: { contadorId: 7, restauranteId: 10 } });
    expect(tx.appLog.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ acao: 'CONTADOR_ACESSO_REVOGADO', detalhes: { contadorId: 7, funcionarioId: 99, permissoes: [], revoked: true } }) }));
  });
});
