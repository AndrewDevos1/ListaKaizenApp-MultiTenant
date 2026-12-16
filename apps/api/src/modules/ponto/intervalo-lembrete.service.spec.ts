import { BadRequestException, NotFoundException } from '@nestjs/common';
import { IntervaloLembreteService } from './intervalo-lembrete.service';
import { EspelhoService } from './espelho.service';
import { AgendarIntervaloLembreteDto } from './dto/intervalo-lembrete.dto';
import { validateSync } from 'class-validator';

describe('IntervaloLembreteService', () => {
  const tx = {
    registroPonto: { findFirst: jest.fn() },
    pushSubscription: { findFirst: jest.fn() },
    lembreteIntervalo: { findUnique: jest.fn(), create: jest.fn(), update: jest.fn(), findMany: jest.fn(), updateMany: jest.fn() },
    $executeRaw: jest.fn(),
  };
  const prisma = { $transaction: jest.fn((fn) => fn(tx)), lembreteIntervalo: { findUnique: jest.fn(), updateMany: jest.fn() }, registroPonto: { findFirst: jest.fn() }, pushSubscription: { findFirst: jest.fn() } } as any;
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

  it('lê o lembrete persistido da pausa corrente sem criar novo job', async () => {
    const pausa = { id: 20, tipo: 'PAUSA', versao: 2, dataOperacional: new Date('2026-12-05') };
    const dueAt = new Date(Date.now() + 60_000);
    prisma.registroPonto.findFirst.mockResolvedValue(pausa);
    prisma.pushSubscription.findFirst.mockResolvedValue({ id: 11, usuarioId: 7 });
    prisma.lembreteIntervalo.findUnique.mockResolvedValue({ id: 'a', pausaId: 20, pausaVersao: 2, subscriptionId: 11, dueAt, expiresAt: new Date(Date.now() + 180_000), status: 'PENDENTE' });
    await expect(service.atual(7, 3, 11)).resolves.toEqual(expect.objectContaining({ id: 'a', pausaId: 20, dueAt, status: 'PENDENTE', subscriptionId: 11, serverNow: expect.any(Date) }));
    expect(queue.enqueue).not.toHaveBeenCalled();
  });

  it.each([
    ['outra inscrição', { subscriptionId: 12, pausaVersao: 2, status: 'PENDENTE', expiresAt: new Date(Date.now() + 60_000) }],
    ['versão corrigida', { subscriptionId: 11, pausaVersao: 1, status: 'PENDENTE', expiresAt: new Date(Date.now() + 60_000) }],
    ['status encerrado', { subscriptionId: 11, pausaVersao: 2, status: 'CANCELADO', expiresAt: new Date(Date.now() + 60_000) }],
    ['expirado', { subscriptionId: 11, pausaVersao: 2, status: 'PENDENTE', expiresAt: new Date(Date.now() - 1) }],
  ])('não expõe lembrete de %s', async (_caso, variante) => {
    prisma.registroPonto.findFirst.mockResolvedValue({ id: 20, tipo: 'PAUSA', versao: 2, dataOperacional: new Date('2026-12-05') });
    prisma.pushSubscription.findFirst.mockResolvedValue({ id: 11, usuarioId: 7 });
    prisma.lembreteIntervalo.findUnique.mockResolvedValue({ id: 'a', pausaId: 20, dueAt: new Date(), ...variante });
    await expect(service.atual(7, 3, 11)).resolves.toBeNull();
  });

  it.each(['RETORNO', 'SAIDA'])('não lê PAUSA histórica após %s', async (tipo) => {
    prisma.registroPonto.findFirst.mockResolvedValue({ id: 21, tipo, versao: 1 });
    prisma.pushSubscription.findFirst.mockResolvedValue({ id: 11, usuarioId: 7 });
    prisma.lembreteIntervalo.findUnique.mockResolvedValue({ id: 'antigo', pausaId: 20, pausaVersao: 2, subscriptionId: 11, dueAt: new Date(), expiresAt: new Date(Date.now() + 60_000), status: 'PENDENTE' });
    await expect(service.atual(7, 3, 11)).resolves.toBeNull();
    expect(prisma.lembreteIntervalo.findUnique).not.toHaveBeenCalled();
  });

  it('não lê lembrete quando a PAUSA foi removida ou corrigida para outra batida', async () => {
    prisma.registroPonto.findFirst.mockResolvedValue({ id: 22, tipo: 'ENTRADA', versao: 3 });
    await expect(service.atual(7, 3, 11)).resolves.toBeNull();
    expect(prisma.lembreteIntervalo.findUnique).not.toHaveBeenCalled();
  });

  it('exige dono ativo, aprovado e pertencente ao tenant na leitura', async () => {
    prisma.registroPonto.findFirst.mockResolvedValue({ id: 20, tipo: 'PAUSA', versao: 2 });
    prisma.pushSubscription.findFirst.mockResolvedValue(null);
    await expect(service.atual(8, 4, 11)).resolves.toBeNull();
    expect(prisma.pushSubscription.findFirst).toHaveBeenCalledWith({ where: { id: 11, usuario: { id: 8, restauranteId: 4, ativo: true, aprovado: true } } });
    expect(prisma.lembreteIntervalo.findUnique).not.toHaveBeenCalled();
  });

  it('serializa multiaba por usuário/tenant antes de qualquer leitura', async () => {
    const eventos: string[] = [];
    tx.$executeRaw.mockImplementation((query: TemplateStringsArray, usuarioId: number, restauranteId: number) => {
      eventos.push(`lock:${usuarioId}:${restauranteId}`);
    });
    tx.registroPonto.findFirst.mockImplementation(async () => { eventos.push('pausa'); return null; });

    await expect(service.agendar(8, 4, { pausaId: 20, subscriptionId: 11 })).rejects.toBeInstanceOf(NotFoundException);

    expect(tx.$executeRaw).toHaveBeenCalledTimes(1);
    expect(tx.$executeRaw.mock.calls[0].slice(1)).toEqual([8, 4]);
    expect(eventos).toEqual(['lock:8:4', 'pausa']);
    expect(tx.pushSubscription.findFirst).not.toHaveBeenCalled();
    expect(tx.lembreteIntervalo.findUnique).not.toHaveBeenCalled();
  });

  it('exige dono ativo, aprovado e pertencente ao tenant ao agendar', async () => {
    const pausa = { id: 20, usuarioId: 8, restauranteId: 4, tipo: 'PAUSA', versao: 2, dataOperacional: new Date(), registradoEm: new Date() };
    tx.registroPonto.findFirst.mockResolvedValue(pausa);
    tx.pushSubscription.findFirst.mockResolvedValue(null);
    await expect(service.agendar(8, 4, { pausaId: 20, subscriptionId: 11 })).rejects.toBeInstanceOf(NotFoundException);
    expect(tx.pushSubscription.findFirst).toHaveBeenCalledWith({ where: { id: 11, usuario: { id: 8, restauranteId: 4, ativo: true, aprovado: true } } });
  });

  it('não agenda uma pausa que não é a batida corrente', async () => {
    tx.registroPonto.findFirst.mockResolvedValueOnce({ id: 20, usuarioId: 7, restauranteId: 3, tipo: 'PAUSA', versao: 1, dataOperacional: new Date('2026-12-05'), registradoEm: new Date() }).mockResolvedValueOnce({ id: 21, tipo: 'RETORNO' });
    await expect(service.agendar(7, 3, { pausaId: 20, subscriptionId: 11 })).rejects.toBeInstanceOf(NotFoundException);
  });

  it.each([
    ['expirado', { expiresAt: new Date(Date.now() - 1), pausaVersao: 2 }],
    ['de versão anterior', { expiresAt: new Date(Date.now() + 60_000), pausaVersao: 1 }],
  ])('não reutiliza lembrete PENDENTE %s', async (_caso, variante) => {
    const inicio = new Date(Date.now() - 5 * 60_000);
    const pausa = { id: 20, usuarioId: 7, restauranteId: 3, tipo: 'PAUSA', versao: 2, dataOperacional: inicio, registradoEm: inicio };
    tx.registroPonto.findFirst.mockResolvedValue(pausa);
    tx.pushSubscription.findFirst.mockResolvedValue({ id: 11 });
    tx.lembreteIntervalo.findUnique.mockResolvedValue({ id: 'velho', subscriptionId: 11, status: 'PENDENTE', ...variante });
    espelho.intervaloDaPausa.mockResolvedValue(30);
    tx.lembreteIntervalo.create.mockResolvedValue({ id: 'novo', pausaId: 20, subscriptionId: 11, dueAt: new Date(inicio.valueOf() + 30 * 60_000), expiresAt: new Date(inicio.valueOf() + 32 * 60_000), status: 'PENDENTE' });
    queue.enqueue.mockResolvedValue('novo');
    tx.lembreteIntervalo.update.mockResolvedValue({ id: 'novo', pausaId: 20, subscriptionId: 11, dueAt: new Date(inicio.valueOf() + 30 * 60_000), expiresAt: new Date(inicio.valueOf() + 32 * 60_000), status: 'PENDENTE' });

    await service.agendar(7, 3, { pausaId: 20, subscriptionId: 11 });

    expect(tx.lembreteIntervalo.update).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'velho' }, data: expect.objectContaining({ pausaVersao: 2, status: 'PENDENTE' }) }));
    expect(tx.lembreteIntervalo.create).not.toHaveBeenCalled();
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

  it('encaminha a escolha para validação da jornada efetiva', async () => {
    const inicio = new Date(Date.now() - 5 * 60_000);
    const pausa = { id: 20, tipo: 'PAUSA', versao: 1, dataOperacional: inicio, registradoEm: inicio };
    tx.registroPonto.findFirst.mockResolvedValue(pausa);
    tx.pushSubscription.findFirst.mockResolvedValue({ id: 11 });
    espelho.intervaloDaPausa.mockResolvedValue(45);
    tx.lembreteIntervalo.create.mockImplementation(async ({ data }) => ({ id: 'a', ...data }));
    tx.lembreteIntervalo.update.mockResolvedValue({ id: 'a' }); queue.enqueue.mockResolvedValue('a');
    await service.agendar(7, 3, { pausaId: 20, subscriptionId: 11, duracaoMinutos: 45 } as any);
    expect(espelho.intervaloDaPausa).toHaveBeenCalledWith(3, 7, pausa, 45);
    expect(tx.lembreteIntervalo.create).toHaveBeenCalledWith({ data: expect.objectContaining({ dueAt: new Date(inicio.valueOf() + 45 * 60_000) }) });
  });

  it('descarta o job se a pausa já não é a batida corrente', async () => {
    const lembrete = { id: 'a', status: 'PENDENTE', expiresAt: new Date(Date.now() + 60_000), usuarioId: 7, restauranteId: 3, pausaId: 20, pausaVersao: 2, subscriptionId: 11, pausa: { tipo: 'PAUSA', removidoEm: null, versao: 2, dataOperacional: new Date('2026-12-05') }, subscription: { id: 11, usuarioId: 7 }, usuario: { ativo: true, aprovado: true } };
    prisma.lembreteIntervalo.findUnique.mockResolvedValue(lembrete); prisma.registroPonto.findFirst.mockResolvedValue({ id: 21, tipo: 'RETORNO' }); prisma.lembreteIntervalo.updateMany.mockResolvedValue({ count: 1 });
    await service.processar('a');
    expect(push.sendToUser).not.toHaveBeenCalled();
    expect(prisma.lembreteIntervalo.updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: 'CANCELADO' }) }));
  });

  const lembreteAberto = () => ({ id: 'a', status: 'PENDENTE', expiresAt: new Date(Date.now() + 60_000), atualizadoEm: new Date(), processamentoHeartbeatEm: null, usuarioId: 7, restauranteId: 3, pausaId: 20, pausaVersao: 2, subscriptionId: 11, pausa: { tipo: 'PAUSA', removidoEm: null, versao: 2, dataOperacional: new Date('2026-12-05') }, subscription: { id: 11, usuarioId: 7 }, usuario: { ativo: true, aprovado: true } });

  it('não abre transação durante envio após claim', async () => {
    prisma.lembreteIntervalo.findUnique.mockResolvedValue(lembreteAberto());
    prisma.registroPonto.findFirst.mockResolvedValue({ id: 20, tipo: 'PAUSA' });
    prisma.lembreteIntervalo.updateMany.mockResolvedValue({ count: 1 });
    push.sendToUser.mockImplementation(async () => {
      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
      return { status: 'processed', results: [{ subscriptionId: 11, status: 'accepted' }] };
    });
    await service.processar('a');
    expect(push.sendToUser).toHaveBeenCalledTimes(1);
  });

  it('envia apenas à inscrição escolhida e marca aceite do provedor', async () => {
    prisma.lembreteIntervalo.findUnique.mockResolvedValue(lembreteAberto()); prisma.registroPonto.findFirst.mockResolvedValue({ id: 20, tipo: 'PAUSA' }); prisma.lembreteIntervalo.updateMany.mockResolvedValue({ count: 1 });
    push.sendToUser.mockResolvedValue({ status: 'processed', results: [{ subscriptionId: 11, status: 'accepted' }] });
    await service.processar('a');
    expect(push.sendToUser).toHaveBeenCalledWith(7, expect.objectContaining({ silent: false }), expect.objectContaining({ restauranteId: 3, subscriptionIds: [11] }));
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

  it('cancela somente PENDENTE; PROCESSANDO permanece na fronteira irreversível', async () => {
    tx.lembreteIntervalo.findMany.mockResolvedValue([{ id: 'pendente', status: 'PENDENTE' }]);
    tx.lembreteIntervalo.updateMany.mockResolvedValue({ count: 1 });

    await service.cancelarAtivos(tx as any, 7, 3);

    expect(tx.lembreteIntervalo.findMany).toHaveBeenCalledWith({ where: { usuarioId: 7, restauranteId: 3, status: 'PENDENTE' } });
    expect(tx.lembreteIntervalo.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'pendente', status: 'PENDENTE' },
      data: expect.objectContaining({ status: 'CANCELADO' }),
    }));
    expect(queue.cancel).toHaveBeenCalledTimes(1);
  });

  it('não altera nem cancela job PROCESSANDO', async () => {
    tx.lembreteIntervalo.findMany.mockResolvedValue([]);
    await service.cancelarAtivos(tx as any, 7, 3);
    expect(tx.lembreteIntervalo.updateMany).not.toHaveBeenCalled();
    expect(queue.cancel).not.toHaveBeenCalled();
  });

  it('mantém completion fencing pelo token após claim', async () => {
    prisma.lembreteIntervalo.findUnique.mockResolvedValue(lembreteAberto()); prisma.registroPonto.findFirst.mockResolvedValue({ id: 20, tipo: 'PAUSA' }); prisma.lembreteIntervalo.updateMany.mockResolvedValue({ count: 1 });
    push.sendToUser.mockResolvedValue({ status: 'processed', results: [{ subscriptionId: 11, status: 'accepted' }] });
    await service.processar('a');
    expect(prisma.lembreteIntervalo.updateMany).toHaveBeenLastCalledWith(expect.objectContaining({ where: { id: 'a', status: 'PROCESSANDO', processamentoToken: expect.any(String) } }));
  });

  it('revalida um PROCESSANDO recuperado após queda do worker', async () => {
    prisma.lembreteIntervalo.findUnique.mockResolvedValue({ ...lembreteAberto(), status: 'PROCESSANDO', atualizadoEm: new Date(Date.now() - 31_000), processamentoHeartbeatEm: new Date(Date.now() - 31_000) }); prisma.registroPonto.findFirst.mockResolvedValue({ id: 21, tipo: 'RETORNO' }); prisma.lembreteIntervalo.updateMany.mockResolvedValue({ count: 1 });
    await service.processar('a');
    expect(push.sendToUser).not.toHaveBeenCalled();
    expect(prisma.lembreteIntervalo.updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: 'CANCELADO' }) }));
  });
});
describe('Duração escolhida', () => {
  const pausa = { id: 20, tipo: 'PAUSA' as const, dataOperacional: new Date('2026-12-06') };
  const dia = { data: '2026-12-06', intervaloPrevistoMinutos: 45, modalidadeIntervalo: 'DURACAO_FLEXIVEL', intervaloMinimoMinutos: 30, intervaloMaximoMinutos: 60 };
  const resolver = (value: object) => { const service = new EspelhoService({} as any); jest.spyOn(service, 'consultar').mockResolvedValue({ dias: [value] } as any); return service; };
  it.each([30, 45, 60])('aceita limite inclusivo %s', async (escolha) => {
    expect(await (resolver(dia).intervaloDaPausa as any)(3, 7, pausa, escolha)).toBe(escolha);
  });
  it.each([29, 61, 30.5, 0, null, '45'])('recusa escolha inválida %s', async (escolha) => {
    await expect((resolver(dia).intervaloDaPausa as any)(3, 7, pausa, escolha)).rejects.toBeInstanceOf(BadRequestException);
  });
  it('preserva referência omitida e duração fixa', async () => {
    expect(await resolver(dia).intervaloDaPausa(3, 7, pausa)).toBe(45);
    await expect((resolver({ ...dia, modalidadeIntervalo: 'HORARIO_PLANEJADO' }).intervaloDaPausa as any)(3, 7, pausa, 30)).rejects.toBeInstanceOf(BadRequestException);
    expect(await (resolver({ ...dia, intervaloPrevistoMinutos: null }).intervaloDaPausa as any)(3, 7, pausa, 45)).toBeNull();
  });
  it.each([null, 0, -1, 1.5, '30'])('DTO recusa duração %s', (duracaoMinutos) => {
    expect(validateSync(Object.assign(new AgendarIntervaloLembreteDto(), { pausaId: 20, subscriptionId: 11, duracaoMinutos })).length).toBeGreaterThan(0);
  });
  it('DTO aceita omissão e inteiro positivo', () => {
    for (const escolha of [{}, { duracaoMinutos: 30 }]) expect(validateSync(Object.assign(new AgendarIntervaloLembreteDto(), { pausaId: 20, subscriptionId: 11, ...escolha }))).toHaveLength(0);
  });
});
describe('Contrato da jornada efetiva', () => {
  it('expõe snapshot, exceção, folga e ausência sem misturar referências', async () => {
    const base = { trabalha: true, entradaPrevista: '08:00', saidaPrevista: '17:00', modalidadeIntervalo: 'DURACAO_FLEXIVEL', intervaloInicio: null, intervaloFim: null, intervaloMinimoMinutos: 30, intervaloReferenciaMinutos: 45, intervaloMaximoMinutos: 60 };
    const excecao = { ...base, entradaPrevista: '09:00', intervaloMinimoMinutos: 15, intervaloReferenciaMinutos: 20, intervaloMaximoMinutos: 25 };
    const prisma = Object.fromEntries(['registroPonto', 'escalaTrabalho', 'atribuicaoJornada', 'jornadaExcecao', 'atestado', 'classificacaoAusencia', 'lancamentoBancoHoras', 'vinculoPonto', 'pedidoFolga'].map(key => [key, { findMany: jest.fn().mockResolvedValue([]) }])) as any;
    prisma.atribuicaoJornada.findMany.mockResolvedValue([{ usuarioId: 7, modeloId: 1, modeloVersao: 2, vigenciaInicio: new Date('2026-12-01'), vigenciaFim: null, dias: [{ ...base, diaSemana: 0 }, { ...base, diaSemana: 1, trabalha: false }] }]);
    prisma.jornadaExcecao.findMany.mockResolvedValue([{ ...excecao, usuarioId: 7, data: new Date('2026-12-13') }]);
    const service = new EspelhoService(prisma);
    const { dias } = await service.consultar(3, 7, '2026-12');
    const dia = (data: string) => dias.find(d => d.data === data) as any;
    expect(dia('2026-12-06').jornadaEfetiva).toEqual(base);
    expect(dia('2026-12-13').jornadaEfetiva).toEqual(excecao);
    expect(dia('2026-12-07').jornadaEfetiva.trabalha).toBe(false);
    expect(dia('2026-12-08').jornadaEfetiva).toBeNull();
    await expect(service.intervaloDaPausa(3, 7, { id: 1, tipo: 'PAUSA', dataOperacional: new Date('2026-12-13') }, 30)).rejects.toBeInstanceOf(BadRequestException);
    expect(await service.intervaloDaPausa(3, 7, { id: 1, tipo: 'PAUSA', dataOperacional: new Date('2026-12-13') }, 25)).toBe(25);
    expect(prisma.jornadaExcecao.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ restauranteId: 3, usuarioId: 7 }) }));
  });
});
