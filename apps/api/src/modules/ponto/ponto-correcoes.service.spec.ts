import { ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { PontoCorrecoesService } from './ponto-correcoes.service';

const admin = { id: 99, role: 'ADMIN', restauranteId: 3 };
const base = { id: 9, usuarioId: 7, restauranteId: 3, tipo: 'ENTRADA' as any, registradoEm: new Date('2026-11-03T11:00:00Z'), dataOperacional: new Date('2026-11-03T00:00:00Z'), observacoes: null, versao: 2, removidoEm: null };

describe('PontoCorrecoesService', () => {
  const tx = { $executeRaw: jest.fn(), $queryRaw: jest.fn().mockResolvedValue([{ id: 99 }]), registroPonto: { findFirst: jest.fn(), updateMany: jest.fn(), create: jest.fn() }, correcaoPonto: { create: jest.fn() }, usuario: { findFirst: jest.fn() } };
  const prisma = { $transaction: jest.fn((fn) => fn(tx)), registroPonto: { findMany: jest.fn() } } as any;
  const service = new PontoCorrecoesService(prisma);

  beforeEach(() => {
    jest.resetAllMocks();
    tx.$queryRaw.mockResolvedValue([{ id: 99 }]);
    prisma.$transaction.mockImplementation((fn: any) => fn(tx));
  });

  it('recusa escrita quando o módulo de ponto foi desativado após o guard HTTP', async () => {
    tx.$queryRaw.mockResolvedValueOnce([]);
    tx.usuario.findFirst.mockResolvedValue({ id: 7 });
    tx.registroPonto.create.mockResolvedValue(base);
    await expect(service.inserir(3, admin, { usuarioId: 7, tipo: 'ENTRADA' as any, motivo: 'Teste', registradoEm: '2026-11-03T08:00:00-03:00' })).rejects.toBeInstanceOf(ForbiddenException);
    expect(tx.registroPonto.create).not.toHaveBeenCalled();
  });

  it('corrige somente batida ativa e registra snapshots exatos', async () => {
    const depois = { ...base, registradoEm: new Date('2026-11-03T12:00:00Z'), versao: 3 };
    tx.registroPonto.findFirst.mockResolvedValueOnce(base).mockResolvedValueOnce(depois);
    tx.registroPonto.updateMany.mockResolvedValue({ count: 1 });
    await expect(service.corrigir(3, admin, 9, { versao: 2, motivo: 'Horário conferido', registradoEm: '2026-11-03T09:00:00-03:00' })).resolves.toEqual(depois);
    expect(tx.registroPonto.findFirst.mock.calls[0][0]).toEqual({ where: { id: 9, restauranteId: 3, removidoEm: null } });
    expect(tx.correcaoPonto.create).toHaveBeenCalledWith({ data: expect.objectContaining({ registroPontoId: 9, acao: 'CORRIGIR', antes: expect.objectContaining({ versao: 2, removidoEm: null }), depois: expect.objectContaining({ versao: 3, removidoEm: null }) }) });
  });

  it('remove, relê linha tombstonada e audita antes/depois', async () => {
    const depois = { ...base, versao: 3, removidoEm: new Date('2026-11-03T13:00:00Z') };
    tx.registroPonto.findFirst.mockResolvedValueOnce(base).mockResolvedValueOnce(depois);
    tx.registroPonto.updateMany.mockResolvedValue({ count: 1 });
    await service.remover(3, admin, 9, { versao: 2, motivo: 'Duplicada' });
    expect(tx.registroPonto.findFirst.mock.calls[0][0]).toEqual({ where: { id: 9, restauranteId: 3, removidoEm: null } });
    expect(tx.correcaoPonto.create).toHaveBeenCalledWith({ data: expect.objectContaining({ registroPontoId: 9, acao: 'REMOVER', antes: expect.objectContaining({ versao: 2, removidoEm: null }), depois: expect.objectContaining({ versao: 3, removidoEm: '2026-11-03T13:00:00.000Z' }) }) });
  });

  it('rejeita correção de batida removida como inexistente', async () => {
    tx.registroPonto.findFirst.mockResolvedValue(null);
    await expect(service.corrigir(3, admin, 9, { versao: 2, motivo: 'x', registradoEm: '2026-11-03T09:00:00-03:00' })).rejects.toBeInstanceOf(NotFoundException);
  });

  it('insere apenas colaborador ativo do tenant e preserva 08:00 São Paulo', async () => {
    tx.usuario.findFirst.mockResolvedValue({ id: 7 });
    const criado = { ...base, id: 10, versao: 1, registradoEm: new Date('2026-11-03T11:00:00Z') };
    tx.registroPonto.create.mockResolvedValue(criado);
    await service.inserir(3, admin, { usuarioId: 7, tipo: 'ENTRADA' as any, motivo: 'Esquecida', registradoEm: '2026-11-03T08:00:00-03:00' });
    expect(tx.registroPonto.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ registradoEm: new Date('2026-11-03T11:00:00.000Z'), dataOperacional: new Date('2026-11-03T00:00:00.000Z') }) }));
  });

  it('recusa versão obsoleta sem auditoria', async () => {
    tx.registroPonto.findFirst.mockResolvedValue({ ...base, versao: 3 });
    await expect(service.corrigir(3, admin, 9, { versao: 2, motivo: 'x', registradoEm: '2026-11-03T12:00:00-03:00' })).rejects.toBeInstanceOf(ConflictException);
    expect(tx.correcaoPonto.create).not.toHaveBeenCalled();
  });
});
