import { NotFoundException } from '@nestjs/common';
import { IntervaloLembreteService } from './intervalo-lembrete.service';

describe('IntervaloLembreteService', () => {
  const tx = {
    registroPonto: { findFirst: jest.fn() },
    pushSubscription: { findFirst: jest.fn() },
    lembreteIntervalo: { findUnique: jest.fn(), create: jest.fn(), update: jest.fn(), findMany: jest.fn(), updateMany: jest.fn() },
    $executeRaw: jest.fn(),
  };
  const prisma = { $transaction: jest.fn((fn) => fn(tx)), lembreteIntervalo: { findUnique: jest.fn(), updateMany: jest.fn() }, registroPonto: { findFirst: jest.fn() } } as any;
  const queue = { enabled: jest.fn(() => true), enqueue: jest.fn(), cancel: jest.fn(), registerProcessor: jest.fn() } as any;
  const espelho = { intervaloDaPausa: jest.fn() } as any;
  const push = { sendToUser: jest.fn() } as any;
  const service = new IntervaloLembreteService(prisma, queue, espelho, push);

  beforeEach(() => {
    jest.resetAllMocks();
    prisma.$transaction.mockImplementation((fn: (client: typeof tx) => unknown) => fn(tx));
    tx.lembreteIntervalo.findUnique = prisma.lembreteIntervalo.findUnique;
    tx.lembreteIntervalo.updateMany = prisma.lembreteIntervalo.updateMany;
    tx.registroPonto.findFirst = prisma.registroPonto.findFirst;
    queue.enabled.mockReturnValue(true);
  });

  it('não agenda uma pausa que não é a batida corrente', async () => {
    tx.registroPonto.findFirst.mockResolvedValueOnce({ id: 20, usuarioId: 7, restauranteId: 3, tipo: 'PAUSA', versao: 1, dataOperacional: new Date('2026-12-05'), registradoEm: new Date() }).mockResolvedValueOnce({ id: 21, tipo: 'RETORNO' });
    await expect(service.agendar(7, 3, { pausaId: 20, subscriptionId: 11 })).rejects.toBeInstanceOf(NotFoundException);
  });

  it('usa a pausa confirmada, não o instante do clique', async () => {
    const inicio = new Date(Date.now() - 5 * 60_000);
    const pausa = { id: 20, usuarioId: 7, restauranteId: 3, tipo: 'PAUSA', versao: 2, dataOperacional: inicio, registradoEm: inicio };
    tx.registroPonto.findFirst.mockResolvedValueOnce(pausa).mockResolvedValueOnce(pausa);
    tx.pushSubscription.findFirst.mockResolvedValue({ id: 11 }); tx.lembreteIntervalo.findUnique.mockResolvedValue(null); espelho.intervaloDaPausa.mockResolvedValue(30);
    const dueAt = new Date(inicio.valueOf() + 30 * 60_000); const expiresAt = new Date(dueAt.valueOf() + 120_000);
    tx.lembreteIntervalo.create.mockResolvedValue({ id: 'a', pausaId: 20, dueAt, expiresAt, status: 'PENDENTE' }); queue.enqueue.mockResolvedValue('a');
    tx.lembreteIntervalo.update.mockResolvedValue({ id: 'a', pausaId: 20, dueAt, expiresAt, status: 'PENDENTE' });
    expect((await service.agendar(7, 3, { pausaId: 20, subscriptionId: 11 })).dueAt).toEqual(dueAt);
  });

  it('descarta o job se a pausa já não é a batida corrente', async () => {
    const lembrete = { id: 'a', status: 'PENDENTE', expiresAt: new Date(Date.now() + 60_000), usuarioId: 7, restauranteId: 3, pausaId: 20, pausaVersao: 2, subscriptionId: 11, pausa: { tipo: 'PAUSA', removidoEm: null, versao: 2, dataOperacional: new Date('2026-12-05') }, subscription: { id: 11, usuarioId: 7 }, usuario: { ativo: true, aprovado: true } };
    prisma.lembreteIntervalo.findUnique.mockResolvedValue(lembrete); prisma.registroPonto.findFirst.mockResolvedValue({ id: 21, tipo: 'RETORNO' }); prisma.lembreteIntervalo.updateMany.mockResolvedValue({ count: 1 });
    await service.processar('a');
    expect(push.sendToUser).not.toHaveBeenCalled();
    expect(prisma.lembreteIntervalo.updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: 'CANCELADO' }) }));
  });

  const lembreteAberto = () => ({ id: 'a', status: 'PENDENTE', expiresAt: new Date(Date.now() + 60_000), atualizadoEm: new Date(), processamentoHeartbeatEm: null, usuarioId: 7, restauranteId: 3, pausaId: 20, pausaVersao: 2, subscriptionId: 11, pausa: { tipo: 'PAUSA', removidoEm: null, versao: 2, dataOperacional: new Date('2026-12-05') }, subscription: { id: 11, usuarioId: 7 }, usuario: { ativo: true, aprovado: true } });

  it('envia apenas à inscrição escolhida e marca aceite do provedor', async () => {
    prisma.lembreteIntervalo.findUnique.mockResolvedValue(lembreteAberto()); prisma.registroPonto.findFirst.mockResolvedValue({ id: 20, tipo: 'PAUSA' }); prisma.lembreteIntervalo.updateMany.mockResolvedValue({ count: 1 });
    push.sendToUser.mockResolvedValue({ status: 'processed', results: [{ subscriptionId: 11, status: 'accepted' }] });
    await service.processar('a');
    expect(push.sendToUser).toHaveBeenCalledWith(7, expect.any(Object), expect.objectContaining({ restauranteId: 3, subscriptionIds: [11] }));
    expect(prisma.lembreteIntervalo.updateMany).toHaveBeenLastCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: 'ACEITO_PROVEDOR' }) }));
  });

  it('devolve PROCESSANDO para PENDENTE antes de propagar falha transitória', async () => {
    prisma.lembreteIntervalo.findUnique.mockResolvedValue(lembreteAberto()); prisma.registroPonto.findFirst.mockResolvedValue({ id: 20, tipo: 'PAUSA' }); prisma.lembreteIntervalo.updateMany.mockResolvedValue({ count: 1 });
    push.sendToUser.mockResolvedValue({ status: 'processed', results: [{ subscriptionId: 11, status: 'transient-failure' }] });
    await expect(service.processar('a')).rejects.toThrow('Falha transitória no provedor push');
    expect(prisma.lembreteIntervalo.updateMany).toHaveBeenLastCalledWith(expect.objectContaining({ where: expect.objectContaining({ status: 'PROCESSANDO' }), data: expect.objectContaining({ status: 'PENDENTE' }) }));
  });

  it('marca push desabilitado como falha, não expiração', async () => {
    prisma.lembreteIntervalo.findUnique.mockResolvedValue(lembreteAberto()); prisma.registroPonto.findFirst.mockResolvedValue({ id: 20, tipo: 'PAUSA' }); prisma.lembreteIntervalo.updateMany.mockResolvedValue({ count: 1 });
    push.sendToUser.mockResolvedValue({ status: 'disabled', results: [] });
    await service.processar('a');
    expect(prisma.lembreteIntervalo.updateMany).toHaveBeenLastCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: 'FALHOU' }) }));
  });

  it('revalida um PROCESSANDO recuperado após queda do worker', async () => {
    prisma.lembreteIntervalo.findUnique.mockResolvedValue({ ...lembreteAberto(), status: 'PROCESSANDO', atualizadoEm: new Date(Date.now() - 31_000), processamentoHeartbeatEm: new Date(Date.now() - 31_000) }); prisma.registroPonto.findFirst.mockResolvedValue({ id: 21, tipo: 'RETORNO' }); prisma.lembreteIntervalo.updateMany.mockResolvedValue({ count: 1 });
    await service.processar('a');
    expect(push.sendToUser).not.toHaveBeenCalled();
    expect(prisma.lembreteIntervalo.updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: 'CANCELADO' }) }));
  });
});
