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
    expect(tx.registroPonto.updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 9, restauranteId: 3, versao: 2 } }));
    expect(tx.correcaoPonto.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ acao: 'CORRIGIR', atorId: 99, motivo: 'Horário conferido', antes: expect.objectContaining({ versao: 2 }), depois: expect.objectContaining({ versao: 3 }) }) }));
  });

  it('recusa versão obsoleta sem auditoria', async () => {
    tx.registroPonto.findFirst.mockResolvedValue({ id: 9, usuarioId: 7, restauranteId: 3, tipo: 'ENTRADA', registradoEm: new Date(), dataOperacional: new Date(), observacoes: null, versao: 3 });
    await expect(service.corrigir(3, 99, 9, { versao: 2, motivo: 'x', registradoEm: '2026-11-03T12:00:00.000Z' })).rejects.toBeInstanceOf(ConflictException);
    expect(tx.correcaoPonto.create).not.toHaveBeenCalled();
  });
});
