import { BadRequestException, ConflictException } from '@nestjs/common';
import { StatusSubmissao } from '@prisma/client';
import { randomUUID } from 'crypto';
import { SubmissoesService } from './submissoes.service';

describe('SubmissoesService recebimento (unitário)', () => {
  const criar = (submissao: any, recebimento: any = null) => {
    const tx: any = {
      $queryRaw: jest.fn().mockResolvedValueOnce([submissao]).mockResolvedValue([]),
      pedido: { findMany: jest.fn().mockResolvedValue([]) },
      recebimento: { findFirst: jest.fn().mockResolvedValue(recebimento), create: jest.fn(), update: jest.fn() },
      listaItemRef: { update: jest.fn() },
      appLog: { create: jest.fn() },
    };
    const prisma: any = {
      $transaction: jest.fn((fn: any) => fn(tx)),
      usuario: { findFirst: jest.fn().mockResolvedValue({ id: 9, nome: 'Admin' }) },
    };
    const notificacoes = { criar: jest.fn() };
    return { tx, service: new SubmissoesService(prisma, notificacoes as any), notificacoes };
  };

  it('exige Idempotency-Key UUID antes de abrir transação', async () => {
    const { tx, service } = criar({ id: 1, lista_id: 2, usuario_id: 7, status: StatusSubmissao.APROVADO });
    await expect(
      service.confirmarRecebimentoAdmin(1, 3, 9, { itensConfirmados: [] }, 'abc'),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(tx.$queryRaw).not.toHaveBeenCalled();
  });

  it('bloqueia cancelada sem escrever nem notificar', async () => {
    const { tx, service, notificacoes } = criar({ id: 1, lista_id: 2, usuario_id: 7, status: StatusSubmissao.CANCELADO });
    await expect(
      service.confirmarRecebimentoAdmin(1, 3, 9, { itensConfirmados: [] }, randomUUID()),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(tx.recebimento.create).not.toHaveBeenCalled();
    expect(tx.listaItemRef.update).not.toHaveBeenCalled();
    expect(notificacoes.criar).not.toHaveBeenCalled();
  });

  it('recebimento desfeito não pode ser reconfirmado', async () => {
    const { service } = criar(
      { id: 1, lista_id: 2, usuario_id: 7, status: StatusSubmissao.APROVADO },
      { id: 5, desfeitoEm: new Date(), hashConfirmacao: 'x', chaveIdempotencia: randomUUID(), itens: [] },
    );
    await expect(
      service.confirmarRecebimentoAdmin(1, 3, 9, { itensConfirmados: [] }, randomUUID()),
    ).rejects.toBeInstanceOf(ConflictException);
  });
});
