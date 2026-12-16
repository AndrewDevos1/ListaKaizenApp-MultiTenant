import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import * as crypto from 'crypto';
import { JornadaExcecoesService } from './jornada-excecoes.service';


describe('JornadaExcecoesService', () => {
  it('persiste intervalo específico da exceção e inclui no hash auditável', async () => {
    const prisma: any = { $transaction: (fn: any) => fn(prisma), $executeRaw: jest.fn(), usuario: { findFirst: jest.fn().mockResolvedValue({ id: 7 }) }, jornadaExcecao: { findUnique: jest.fn().mockResolvedValue(null), findFirst: jest.fn().mockResolvedValue(null), create: jest.fn().mockImplementation(({ data }) => ({ id: 1, ...data })) }, appLog: { create: jest.fn() } };
    const service = new JornadaExcecoesService(prisma);
    await service.salvar(3, 1, { usuarioId: 7, data: '2026-12-10', trabalha: true, entradaPrevista: '08:00', saidaPrevista: '17:00', modalidadeIntervalo: 'DURACAO_FLEXIVEL', intervaloMinimoMinutos: 30, intervaloReferenciaMinutos: 45, intervaloMaximoMinutos: 60, chaveIdempotencia: 'cal-1' });
    expect(prisma.jornadaExcecao.create).toHaveBeenCalledWith({ data: expect.objectContaining({ modalidadeIntervalo: 'DURACAO_FLEXIVEL', intervaloMinimoMinutos: 30, intervaloReferenciaMinutos: 45, intervaloMaximoMinutos: 60 }) });
  });
  const prisma = { usuario: { findFirst: jest.fn() }, jornadaExcecao: { findUnique: jest.fn(), findFirst: jest.fn(), create: jest.fn(), updateMany: jest.fn() }, appLog: { create: jest.fn() }, $queryRaw: jest.fn(), $executeRaw: jest.fn(), $transaction: jest.fn() } as any;
  const service = new JornadaExcecoesService(prisma);
  beforeEach(() => { jest.resetAllMocks(); prisma.$transaction.mockImplementation((fn: any) => fn(prisma)); });

  it.each([
    ['08:00', '09:00', 90, 120, 150],
    ['23:30', '00:30', 90, 120, 150],
    ['08:00', '09:00', 30, 45, 61],
    ['23:30', '00:30', 30, 45, 61],
  ])('rejeita exceção %s–%s com duração %i/%i/%i', async (entradaPrevista, saidaPrevista, intervaloMinimoMinutos, intervaloReferenciaMinutos, intervaloMaximoMinutos) => {
    prisma.usuario.findFirst.mockResolvedValue({ id: 7 });
    prisma.jornadaExcecao.create.mockResolvedValue({ id: 4 });
    await expect(service.salvar(3, 10, { usuarioId: 7, data: '2026-12-03', trabalha: true, entradaPrevista, saidaPrevista, modalidadeIntervalo: 'DURACAO_FLEXIVEL', intervaloMinimoMinutos, intervaloReferenciaMinutos, intervaloMaximoMinutos, chaveIdempotencia: 'limite' })).rejects.toThrow('Intervalo flexível inválido');
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(prisma.jornadaExcecao.create).not.toHaveBeenCalled();
  });

  it.each([['08:00', '09:00', 59], ['08:00', '09:00', 60], ['23:30', '00:30', 59], ['23:30', '00:30', 60]])('aceita exceção %s–%s com máximo %i', async (entradaPrevista, saidaPrevista, intervaloMaximoMinutos) => {
    prisma.usuario.findFirst.mockResolvedValue({ id: 7 });
    prisma.jornadaExcecao.create.mockResolvedValue({ id: 4 });
    const intervalo = { modalidadeIntervalo: 'DURACAO_FLEXIVEL' as const, intervaloMinimoMinutos: 30, intervaloReferenciaMinutos: intervaloMaximoMinutos, intervaloMaximoMinutos };
    await expect(service.salvar(3, 10, { usuarioId: 7, data: '2026-12-03', trabalha: true, entradaPrevista, saidaPrevista, ...intervalo, chaveIdempotencia: 'limite' })).resolves.toEqual({ id: 4 });
    expect(prisma.jornadaExcecao.create).toHaveBeenCalledWith({ data: expect.objectContaining(intervalo) });
  });

  it('usa a ordem global do lock por colaborador e tenant', async () => {
    prisma.usuario.findFirst.mockResolvedValue({ id: 7 });
    prisma.jornadaExcecao.findUnique.mockResolvedValue(null);
    prisma.jornadaExcecao.findFirst.mockResolvedValue(null);
    prisma.jornadaExcecao.create.mockResolvedValue({ id: 4 });

    await service.salvar(3, 10, { usuarioId: 7, data: '2026-12-03', trabalha: false, chaveIdempotencia: 'lock-1' });

    const strings = prisma.$executeRaw.mock.calls[0][0] as TemplateStringsArray;
    expect(strings.join('?')).toContain('pg_advisory_xact_lock(?::int, ?::int)');
    expect(prisma.$executeRaw.mock.calls[0].slice(1)).toEqual([7, 3]);
  });

  it('persiste folga e repete a mesma chave/payload sem nova auditoria', async () => {
    prisma.usuario.findFirst.mockResolvedValue({ id: 7 });
    prisma.jornadaExcecao.findUnique.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: 4, payloadHash: '943ad4ac7dd4e77fe40373b716588f1b5e3f6e78f980eb67a894dd8acbe47b0e' });
    prisma.jornadaExcecao.findFirst.mockResolvedValue(null);
    prisma.jornadaExcecao.create.mockResolvedValue({ id: 4, trabalha: false, data: new Date('2026-12-03T00:00:00.000Z') });
    const dto = { usuarioId: 7, data: '2026-12-03', trabalha: false, chaveIdempotencia: 'folga-1' };
    await expect(service.salvar(3, 10, dto)).resolves.toMatchObject({ id: 4, trabalha: false });
    await expect(service.salvar(3, 10, dto)).resolves.toMatchObject({ id: 4 });
    expect(prisma.appLog.create).toHaveBeenCalledTimes(1);
  });

  it('reproduz somente o mesmo hash canônico de payload', async () => {
    prisma.usuario.findFirst.mockResolvedValue({ id: 7 });
    prisma.jornadaExcecao.findUnique.mockResolvedValue({ id: 4, payloadHash: 'outro-payload' });
    await expect(service.salvar(3, 10, { usuarioId: 7, data: '2026-12-04', trabalha: false, chaveIdempotencia: 'folga-1' })).rejects.toBeInstanceOf(ConflictException);
  });

  it('rejeita horário incompleto para exceção de trabalho', async () => {
    await expect(service.salvar(3, 10, { usuarioId: 7, data: '2026-12-03', trabalha: true, entradaPrevista: '09:00', chaveIdempotencia: 'x' })).rejects.toBeInstanceOf(BadRequestException);
  });

  it.each([
    ['SEM_INTERVALO com horário planejado', { modalidadeIntervalo: 'SEM_INTERVALO' as const, intervaloInicio: '12:00', intervaloFim: '13:00' }],
    ['SEM_INTERVALO com duração flexível', { modalidadeIntervalo: 'SEM_INTERVALO' as const, intervaloMinimoMinutos: 30, intervaloReferenciaMinutos: 45, intervaloMaximoMinutos: 60 }],
    ['HORARIO_PLANEJADO com duração flexível', { modalidadeIntervalo: 'HORARIO_PLANEJADO' as const, intervaloInicio: '12:00', intervaloFim: '13:00', intervaloMinimoMinutos: 30 }],
    ['DURACAO_FLEXIVEL com horário planejado', { modalidadeIntervalo: 'DURACAO_FLEXIVEL' as const, intervaloInicio: '12:00', intervaloFim: '13:00', intervaloMinimoMinutos: 30, intervaloReferenciaMinutos: 45, intervaloMaximoMinutos: 60 }],
  ])('rejeita configuração contraditória: %s antes de hash e persistência', async (_caso, intervalo) => {
    const hash = jest.spyOn(crypto, 'createHash');
    try {
      await expect(service.salvar(3, 10, { usuarioId: 7, data: '2026-12-03', trabalha: true, entradaPrevista: '08:00', saidaPrevista: '17:00', ...intervalo, chaveIdempotencia: `contraditorio-${_caso}` })).rejects.toThrow('Configuração de intervalo contraditória');

      expect(hash).not.toHaveBeenCalled();
      expect(prisma.$transaction).not.toHaveBeenCalled();
      expect(prisma.jornadaExcecao.create).not.toHaveBeenCalled();
    } finally {
      hash.mockRestore();
    }
  });

  it.each([
    ['antes da jornada', '08:00', '17:00', '07:30', '08:30'],
    ['além da jornada', '08:00', '17:00', '16:30', '17:30'],
    ['além da jornada noturna', '18:00', '02:00', '01:00', '03:00'],
  ])('rejeita intervalo planejado %s', async (_caso, entradaPrevista, saidaPrevista, intervaloInicio, intervaloFim) => {
    await expect(service.salvar(3, 10, { usuarioId: 7, data: '2026-12-03', trabalha: true, entradaPrevista, saidaPrevista, modalidadeIntervalo: 'HORARIO_PLANEJADO', intervaloInicio, intervaloFim, chaveIdempotencia: `invalido-${_caso}` })).rejects.toThrow('Intervalo planejado inválido');
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('aceita intervalo planejado contido na jornada noturna', async () => {
    prisma.usuario.findFirst.mockResolvedValue({ id: 7 });
    prisma.jornadaExcecao.findUnique.mockResolvedValue(null);
    prisma.jornadaExcecao.findFirst.mockResolvedValue(null);
    prisma.jornadaExcecao.create.mockResolvedValue({ id: 4 });

    await expect(service.salvar(3, 10, { usuarioId: 7, data: '2026-12-03', trabalha: true, entradaPrevista: '18:00', saidaPrevista: '02:00', modalidadeIntervalo: 'HORARIO_PLANEJADO', intervaloInicio: '23:50', intervaloFim: '00:20', chaveIdempotencia: 'noturno-valido' })).resolves.toMatchObject({ id: 4 });
  });

  it('cancela condicionalmente e audita somente a transição', async () => {
    prisma.jornadaExcecao.findFirst.mockResolvedValue({ usuarioId: 7 });
    prisma.jornadaExcecao.updateMany.mockResolvedValue({ count: 1 });
    prisma.jornadaExcecao.findUnique.mockResolvedValue({ id: 4, restauranteId: 3, usuarioId: 7, data: new Date('2026-12-03T00:00:00.000Z'), canceladaEm: new Date() });
    await expect(service.cancelar(3, 10, 4)).resolves.toMatchObject({ restaurada: true });
    expect(prisma.$executeRaw).toHaveBeenCalledWith(expect.anything(), 7, 3);
    expect(prisma.$executeRaw.mock.invocationCallOrder[0]).toBeLessThan(prisma.jornadaExcecao.updateMany.mock.invocationCallOrder[0]);
    expect(prisma.jornadaExcecao.updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 4, restauranteId: 3, canceladaEm: null } }));
    expect(prisma.appLog.create).toHaveBeenCalledTimes(1);
  });

  it('audita data civil canônica no limite UTC sem serialização ISO', async () => {
    prisma.jornadaExcecao.findFirst.mockResolvedValue({ usuarioId: 7 });
    prisma.jornadaExcecao.updateMany.mockResolvedValue({ count: 1 });
    prisma.jornadaExcecao.findUnique.mockResolvedValue({ id: 4, restauranteId: 3, usuarioId: 7, data: new Date('2026-12-03T02:30:00.000Z'), canceladaEm: new Date() });
    const iso = jest.spyOn(Date.prototype, 'toISOString').mockImplementation(() => { throw new Error('UTC ISO não é data civil'); });

    await service.cancelar(3, 10, 4);
    expect(prisma.appLog.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ detalhes: { usuarioId: 7, data: '2026-12-03' } }) }));
    iso.mockRestore();
  });

  it('não audita cancelamento já concorrente', async () => {
    prisma.jornadaExcecao.findFirst.mockResolvedValue({ usuarioId: 7 });
    prisma.jornadaExcecao.updateMany.mockResolvedValue({ count: 0 });
    await expect(service.cancelar(3, 10, 4)).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.appLog.create).not.toHaveBeenCalled();
  });
});
