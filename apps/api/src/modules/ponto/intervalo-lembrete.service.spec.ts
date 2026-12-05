import { NotFoundException } from '@nestjs/common';
import { IntervaloLembreteService } from './intervalo-lembrete.service';

describe('IntervaloLembreteService', () => {
  const tx = {
    registroPonto: { findFirst: jest.fn() },
    pushSubscription: { findFirst: jest.fn() },
    lembreteIntervalo: { findUnique: jest.fn(), create: jest.fn(), update: jest.fn(), findMany: jest.fn(), updateMany: jest.fn() },
  };
  const prisma = { $transaction: jest.fn((fn) => fn(tx)) } as any;
  const queue = { enabled: jest.fn(() => true), enqueue: jest.fn(), cancel: jest.fn() } as any;
  const espelho = { intervaloDaPausa: jest.fn() } as any;
  const service = new IntervaloLembreteService(prisma, queue, espelho);

  beforeEach(() => {
    jest.resetAllMocks();
    prisma.$transaction.mockImplementation((fn: (client: typeof tx) => unknown) => fn(tx));
    queue.enabled.mockReturnValue(true);
  });

  it('não agenda uma pausa que não é a batida corrente', async () => {
    tx.registroPonto.findFirst.mockResolvedValueOnce({ id: 20, usuarioId: 7, restauranteId: 3, tipo: 'PAUSA', versao: 1, dataOperacional: new Date('2026-12-05'), registradoEm: new Date() }).mockResolvedValueOnce({ id: 21, tipo: 'RETORNO' });
    await expect(service.agendar(7, 3, { pausaId: 20, subscriptionId: 11 })).rejects.toBeInstanceOf(NotFoundException);
    expect(tx.lembreteIntervalo.create).not.toHaveBeenCalled();
  });

  it('usa o horário confirmado da pausa, não o instante do clique', async () => {
    const pausa = { id: 20, usuarioId: 7, restauranteId: 3, tipo: 'PAUSA', versao: 2, dataOperacional: new Date('2026-12-05'), registradoEm: new Date('2026-12-05T18:10:00Z') };
    tx.registroPonto.findFirst.mockResolvedValueOnce(pausa).mockResolvedValueOnce(pausa);
    tx.pushSubscription.findFirst.mockResolvedValue({ id: 11 });
    tx.lembreteIntervalo.findUnique.mockResolvedValue(null);
    espelho.intervaloDaPausa.mockResolvedValue(30);
    tx.lembreteIntervalo.create.mockResolvedValue({ ...pausa, id: 'a', pausaId: 20, dueAt: new Date('2026-12-05T18:40:00Z'), expiresAt: new Date('2026-12-05T18:42:00Z'), status: 'PENDENTE' });
    queue.enqueue.mockResolvedValue('a');
    tx.lembreteIntervalo.update.mockResolvedValue({ id: 'a', pausaId: 20, dueAt: new Date('2026-12-05T18:40:00Z'), expiresAt: new Date('2026-12-05T18:42:00Z'), status: 'PENDENTE' });
    const result = await service.agendar(7, 3, { pausaId: 20, subscriptionId: 11 });
    expect(result.dueAt).toEqual(new Date('2026-12-05T18:40:00Z'));
    expect(queue.enqueue).toHaveBeenCalledWith(tx, 'a', new Date('2026-12-05T18:40:00Z'), new Date('2026-12-05T18:42:00Z'));
  });
});
