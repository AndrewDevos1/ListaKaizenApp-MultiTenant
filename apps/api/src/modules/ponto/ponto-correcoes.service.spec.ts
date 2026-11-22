import { ConflictException } from '@nestjs/common';
import { PontoCorrecoesService } from './ponto-correcoes.service';

describe('PontoCorrecoesService', () => {
  const tx = {
    registroPonto: { findFirst: jest.fn(), updateMany: jest.fn(), create: jest.fn() },
    correcaoPonto: { create: jest.fn() },
  };
  const prisma = { $transaction: jest.fn((fn) => fn(tx)) } as any;
  const service = new PontoCorrecoesService(prisma);

  beforeEach(() => jest.clearAllMocks());

  it('corrige com versão esperada e registra antes/depois imutáveis', async () => {
    tx.registroPonto.findFirst.mockResolvedValue({ id: 9, usuarioId: 7, restauranteId: 3, tipo: 'ENTRADA', registradoEm: new Date('2026-11-03T11:00:00Z'), dataOperacional: new Date('2026-11-03'), observacoes: null, versao: 2 });
    tx.registroPonto.updateMany.mockResolvedValue({ count: 1 });
    tx.registroPonto.findFirst.mockResolvedValueOnce({ id: 9, usuarioId: 7, restauranteId: 3, tipo: 'ENTRADA', registradoEm: new Date('2026-11-03T11:00:00Z'), dataOperacional: new Date('2026-11-03'), observacoes: null, versao: 2 }).mockResolvedValueOnce({ id: 9, usuarioId: 7, restauranteId: 3, tipo: 'ENTRADA', registradoEm: new Date('2026-11-03T12:00:00Z'), dataOperacional: new Date('2026-11-03'), observacoes: null, versao: 3 });

    await expect(service.corrigir(3, 99, 9, { versao: 2, motivo: 'Horário conferido', registradoEm: '2026-11-03T12:00:00.000Z' })).resolves.toMatchObject({ versao: 3 });
    expect(tx.registroPonto.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 9, restauranteId: 3, versao: 2 },
      data: expect.objectContaining({ dataOperacional: new Date('2026-11-03T00:00:00.000Z') }),
    }));
    expect(tx.correcaoPonto.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ registroPontoId: 9, acao: 'CORRIGIR', atorId: 99, motivo: 'Horário conferido', antes: expect.objectContaining({ versao: 2 }), depois: expect.objectContaining({ versao: 3 }) }) }));
  });

  it('recalcula data operacional no dia de Brasília ao corrigir após meia-noite UTC', async () => {
    const antes = { id: 9, usuarioId: 7, restauranteId: 3, tipo: 'ENTRADA', registradoEm: new Date('2026-11-03T11:00:00Z'), dataOperacional: new Date('2026-11-03'), observacoes: null, versao: 2 };
    tx.registroPonto.findFirst.mockResolvedValueOnce(antes).mockResolvedValueOnce({ ...antes, registradoEm: new Date('2026-11-04T02:30:00Z'), dataOperacional: new Date('2026-11-03'), versao: 3 });
    tx.registroPonto.updateMany.mockResolvedValue({ count: 1 });

    await service.corrigir(3, 99, 9, { versao: 2, motivo: 'Virada conferida', registradoEm: '2026-11-04T02:30:00.000Z' });

    expect(tx.registroPonto.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ dataOperacional: new Date('2026-11-03T00:00:00.000Z') }),
    }));
  });

  it('insere apenas para colaborador ativo do tenant', async () => {
    (tx as any).usuario = { findFirst: jest.fn().mockResolvedValue(null) };
    await expect(service.inserir(3, 99, { usuarioId: 7, tipo: 'ENTRADA' as any, motivo: 'Ajuste RH', registradoEm: '2026-11-04T02:30:00.000Z' })).rejects.toThrow('Colaborador não encontrado');
    expect((tx as any).usuario.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 7, restauranteId: 3, role: 'COLLABORATOR', ativo: true },
    }));
  });

  it('preserva o vínculo da auditoria ao remover', async () => {
    const antes = { id: 9, usuarioId: 7, restauranteId: 3, tipo: 'ENTRADA', registradoEm: new Date(), dataOperacional: new Date(), observacoes: null, versao: 2 };
    tx.registroPonto.findFirst.mockResolvedValue(antes);
    tx.registroPonto.updateMany.mockResolvedValue({ count: 1 });

    await service.remover(3, 99, 9, { versao: 2, motivo: 'Duplicada' });

    expect(tx.correcaoPonto.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ registroPontoId: 9, acao: 'REMOVER', antes: expect.objectContaining({ id: 9 }) }) }));
  });

  it('insere com data operacional do dia de Brasília e trilha completa', async () => {
    (tx as any).usuario = { findFirst: jest.fn().mockResolvedValue({ id: 7 }) };
    tx.registroPonto.create.mockResolvedValue({ id: 10, usuarioId: 7, restauranteId: 3, tipo: 'ENTRADA', registradoEm: new Date('2026-11-04T02:30:00Z'), dataOperacional: new Date('2026-11-03T00:00:00Z'), observacoes: null, versao: 1 });

    await service.inserir(3, 99, { usuarioId: 7, tipo: 'ENTRADA' as any, motivo: 'Esquecida', registradoEm: '2026-11-04T02:30:00.000Z' });

    expect(tx.registroPonto.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ dataOperacional: new Date('2026-11-03T00:00:00.000Z') }) }));
    expect(tx.correcaoPonto.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ registroPontoId: 10, atorId: 99, motivo: 'Esquecida', depois: expect.objectContaining({ id: 10 }) }) }));
  });

  it('recusa versão obsoleta sem auditoria', async () => {
    tx.registroPonto.findFirst.mockResolvedValue({ id: 9, usuarioId: 7, restauranteId: 3, tipo: 'ENTRADA', registradoEm: new Date(), dataOperacional: new Date(), observacoes: null, versao: 3 });
    await expect(service.corrigir(3, 99, 9, { versao: 2, motivo: 'x', registradoEm: '2026-11-03T12:00:00.000Z' })).rejects.toBeInstanceOf(ConflictException);
    expect(tx.correcaoPonto.create).not.toHaveBeenCalled();
  });
});
