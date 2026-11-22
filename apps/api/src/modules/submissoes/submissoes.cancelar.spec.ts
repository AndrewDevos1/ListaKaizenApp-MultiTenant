import { BadRequestException, NotFoundException } from '@nestjs/common';
import { StatusPedido, StatusSubmissao } from '@prisma/client';
import { SubmissoesService } from './submissoes.service';

describe('SubmissoesService.cancelarSubmissaoColaborador', () => {
  const criar = (submissao: any) => {
    const tx: any = { $queryRaw: jest.fn().mockResolvedValue([submissao]), submissao: { update: jest.fn() }, pedido: { updateMany: jest.fn() }, appLog: { create: jest.fn() }, submissaoConsolidadaParticipante: { findFirst: jest.fn().mockResolvedValue(null) } };
    const prisma: any = { $transaction: jest.fn((fn: any) => fn(tx)), submissao: { findFirst: jest.fn().mockResolvedValue(submissao) }, submissaoConsolidadaParticipante: { findFirst: jest.fn().mockResolvedValue(null) } };
    return { tx, prisma, service: new SubmissoesService(prisma, { criar: jest.fn() } as any) };
  };

  it('cancela pendente, preserva pedidos e audita motivo trimado', async () => {
    const { tx, service } = criar({ id: 1, lista_id: 2, status: StatusSubmissao.PENDENTE, usuario_id: 7 });
    await service.cancelarSubmissaoColaborador(1, 7, 3, { motivo: ' motivo ' });
    expect(tx.submissao.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: StatusSubmissao.CANCELADO, canceladaPorId: 7, motivoCancelamento: 'motivo' }) }));
    expect(tx.pedido.updateMany).toHaveBeenCalledWith({ where: { submissaoId: 1, status: StatusPedido.PENDENTE }, data: { status: StatusPedido.REJEITADO } });
    expect(tx.appLog.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ acao: 'CANCELAR_SUBMISSAO', restauranteId: 3, usuarioId: 7 }) }));
  });

  it('oculta submissao de outro dono', async () => {
    const { service } = criar({ id: 1, lista_id: 2, status: StatusSubmissao.PENDENTE, usuario_id: 8 });
    await expect(service.cancelarSubmissaoColaborador(1, 7, 3, {})).rejects.toBeInstanceOf(NotFoundException);
  });

  it('recusa estado terminal sem escrita', async () => {
    const { tx, service } = criar({ id: 1, lista_id: 2, status: StatusSubmissao.APROVADO, usuario_id: 7 });
    await expect(service.cancelarSubmissaoColaborador(1, 7, 3, {})).rejects.toBeInstanceOf(BadRequestException);
    expect(tx.appLog.create).not.toHaveBeenCalled();
  });

  it('não permite aprovação sobrescrever cancelamento', async () => {
    const { tx, service } = criar({ id: 1, lista_id: 2, status: StatusSubmissao.CANCELADO, usuario_id: 7 });
    await expect(service.aprovarSubmissao(1, 3)).rejects.toBeInstanceOf(BadRequestException);
    expect(tx.pedido.updateMany).not.toHaveBeenCalled();
    expect(tx.submissao.update).not.toHaveBeenCalled();
  });
});
