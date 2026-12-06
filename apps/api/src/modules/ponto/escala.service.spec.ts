import { BadRequestException } from '@nestjs/common';
import { EscalaService } from './escala.service';

describe('EscalaService', () => {
  const prisma = {
    usuario: { findFirst: jest.fn() },
    escalaTrabalho: { findFirst: jest.fn(), findUnique: jest.fn(), create: jest.fn(), update: jest.fn(), delete: jest.fn() },
    appLog: { create: jest.fn() },
    $queryRaw: jest.fn(),
    $executeRaw: jest.fn(),
    $transaction: jest.fn(),
  } as any;
  const service = new EscalaService(prisma);

  beforeEach(() => {
    jest.useFakeTimers().setSystemTime(new Date('2026-01-01T12:00:00.000Z'));
    jest.resetAllMocks();
    prisma.$transaction.mockImplementation((callback: (tx: any) => unknown) => callback({
      usuario: prisma.usuario, escalaTrabalho: prisma.escalaTrabalho, appLog: prisma.appLog, $queryRaw: prisma.$queryRaw, $executeRaw: prisma.$executeRaw,
    }));
  });

  it('rejeita início hoje ou no passado', async () => {
    await expect(service.criar(3, 10, { usuarioId: 7, nome: 'Comercial', vigenciaInicio: '2026-01-01', dias: [] })).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('aceita amanhã em São Paulo quando UTC já é o dia seguinte sem depender de locale', async () => {
    jest.setSystemTime(new Date('2026-01-02T01:30:00.000Z'));
    const locale = jest.spyOn(Date.prototype, 'toLocaleDateString').mockImplementation(() => { throw new Error('locale'); });
    prisma.usuario.findFirst.mockResolvedValue({ id: 7 });
    prisma.escalaTrabalho.findFirst.mockResolvedValue(null);
    prisma.escalaTrabalho.create.mockResolvedValue({ id: 1, usuarioId: 7 });

    await expect(service.criar(3, 10, { usuarioId: 7, nome: 'Comercial', vigenciaInicio: '2026-01-02', dias: [] })).resolves.toMatchObject({ id: 1 });
    expect(locale).not.toHaveBeenCalled();
    locale.mockRestore();
  });

  it('cria escala vigente sem sobrepor outra do mesmo colaborador', async () => {
    prisma.usuario.findFirst.mockResolvedValue({ id: 7 });
    prisma.escalaTrabalho.findFirst.mockResolvedValue(null);
    prisma.escalaTrabalho.create.mockResolvedValue({ id: 1, usuarioId: 7 });

    await expect(service.criar(3, 10, {
      usuarioId: 7, nome: 'Comercial', vigenciaInicio: '2026-11-01',
      dias: [{ diaSemana: 1, trabalha: true, entradaPrevista: '08:00', saidaPrevista: '17:00' }],
    })).resolves.toMatchObject({ id: 1, usuarioId: 7 });
    expect(prisma.escalaTrabalho.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ restauranteId: 3, usuarioId: 7, vigenciaInicio: new Date('2026-11-01T00:00:00.000Z') }),
    }));
    expect(prisma.$executeRaw.mock.calls[0].slice(1)).toEqual([7, 3]);
  });

  it('bloqueia cancelamento na ordem colaborador e tenant', async () => {
    const futura = { id: 10, restauranteId: 3, usuarioId: 7, vigenciaInicio: new Date('2026-12-01T00:00:00.000Z'), vigenciaFim: null };
    prisma.escalaTrabalho.findUnique.mockResolvedValue(futura);
    prisma.escalaTrabalho.findFirst.mockResolvedValue(null);
    prisma.escalaTrabalho.delete.mockResolvedValue(futura);

    await service.cancelar(3, 10, 10);

    expect(prisma.$executeRaw.mock.calls[0].slice(1)).toEqual([7, 3]);
  });

  it('rejeita vigência que se sobrepõe à escala existente', async () => {
    prisma.usuario.findFirst.mockResolvedValue({ id: 7 });
    prisma.escalaTrabalho.findFirst.mockResolvedValue({ id: 9, vigenciaInicio: new Date('2026-11-01T00:00:00.000Z') });

    await expect(service.criar(3, 10, {
      usuarioId: 7, nome: 'Comercial', vigenciaInicio: '2026-11-01',
      dias: [{ diaSemana: 1, trabalha: true, entradaPrevista: '08:00', saidaPrevista: '17:00' }],
    })).rejects.toBeInstanceOf(BadRequestException);
  });

  it('permite escala noturna 18h–02h (+1 dia) no mesmo restaurante', async () => {
    prisma.usuario.findFirst.mockResolvedValue({ id: 7 });
    prisma.escalaTrabalho.findFirst.mockResolvedValue(null);
    prisma.escalaTrabalho.create.mockResolvedValue({ id: 5, usuarioId: 7 });

    await expect(service.criar(3, 10, {
      usuarioId: 7, nome: 'Noturno', vigenciaInicio: '2026-10-19',
      dias: [{ diaSemana: 1, trabalha: true, entradaPrevista: '18:00', saidaPrevista: '02:00' }],
    })).resolves.toMatchObject({ id: 5 });
    expect(prisma.usuario.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ id: 7, restauranteId: 3 }),
    }));
    expect(prisma.escalaTrabalho.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        restauranteId: 3,
        dias: { create: [expect.objectContaining({ entradaPrevista: '18:00', saidaPrevista: '02:00' })] },
      }),
    }));
  });

  it('rejeita entrada e saída iguais em vez de interpretar como 24 horas', async () => {
    await expect(service.criar(3, 10, {
      usuarioId: 7, nome: 'Invalida', vigenciaInicio: '2026-10-19',
      dias: [{ diaSemana: 1, trabalha: true, entradaPrevista: '18:00', saidaPrevista: '18:00' }],
    })).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('substitui somente a vigência futura e fecha a escala anterior no dia precedente', async () => {
    prisma.usuario.findFirst.mockResolvedValue({ id: 7 });
    prisma.escalaTrabalho.findFirst.mockResolvedValue({ id: 9, vigenciaInicio: new Date('2026-11-01T00:00:00.000Z'), vigenciaFim: null });
    prisma.escalaTrabalho.update.mockResolvedValue({ id: 9 });
    prisma.escalaTrabalho.create.mockResolvedValue({ id: 10, usuarioId: 7 });

    await expect(service.criar(3, 10, {
      usuarioId: 7, nome: 'Novo horário', vigenciaInicio: '2026-12-01',
      dias: [{ diaSemana: 1, trabalha: true, entradaPrevista: '09:00', saidaPrevista: '18:00' }],
    })).resolves.toMatchObject({ id: 10 });
    expect(prisma.escalaTrabalho.update).toHaveBeenCalledWith({ where: { id: 9 }, data: { vigenciaFim: new Date('2026-11-30T00:00:00.000Z') } });
  });

  it('preserva cobertura posterior ao inserir intervalo finito B em A', async () => {
    prisma.usuario.findFirst.mockResolvedValue({ id: 7 });
    prisma.escalaTrabalho.findFirst.mockResolvedValue({ id: 9, usuarioId: 7, restauranteId: 3, nome: 'A', vigenciaInicio: new Date('2026-11-01T00:00:00.000Z'), vigenciaFim: null, criadoPorId: 10, dias: [{ diaSemana: 1, trabalha: true, entradaPrevista: '08:00', saidaPrevista: '17:00', toleranciaMinutos: 0 }] });
    prisma.escalaTrabalho.update.mockResolvedValue({ id: 9 });
    prisma.escalaTrabalho.create.mockResolvedValueOnce({ id: 10 }).mockResolvedValueOnce({ id: 11, usuarioId: 7 });

    await expect(service.criar(3, 10, { usuarioId: 7, nome: 'B', vigenciaInicio: '2026-12-01', vigenciaFim: '2026-12-10', dias: [{ diaSemana: 1, trabalha: true, entradaPrevista: '09:00', saidaPrevista: '18:00' }] })).resolves.toMatchObject({ id: 11 });
    expect(prisma.escalaTrabalho.update).toHaveBeenCalledWith({ where: { id: 9 }, data: { vigenciaFim: new Date('2026-11-30T00:00:00.000Z') } });
    expect(prisma.escalaTrabalho.create).toHaveBeenNthCalledWith(1, expect.objectContaining({ data: expect.objectContaining({ nome: 'A', vigenciaInicio: new Date('2026-12-11T00:00:00.000Z'), vigenciaFim: null }) }));
    expect(prisma.escalaTrabalho.create).toHaveBeenNthCalledWith(2, expect.objectContaining({ data: expect.objectContaining({ nome: 'B', vigenciaInicio: new Date('2026-12-01T00:00:00.000Z'), vigenciaFim: new Date('2026-12-10T00:00:00.000Z') }) }));
  });

  it('cancela somente escala futura, restaura a anterior e audita a transação', async () => {
    const futura = { id: 10, restauranteId: 3, usuarioId: 7, vigenciaInicio: new Date('2026-12-01T00:00:00.000Z'), vigenciaFim: null };
    prisma.escalaTrabalho.findUnique.mockResolvedValue(futura);
    prisma.escalaTrabalho.findFirst.mockResolvedValueOnce({ id: 9, vigenciaFim: new Date('2026-11-30T00:00:00.000Z') }).mockResolvedValueOnce(null);
    prisma.escalaTrabalho.delete.mockResolvedValue(futura);

    await expect(service.cancelar(3, 10, 10)).resolves.toMatchObject({ id: 10, restaurada: true });
    expect(prisma.$executeRaw).toHaveBeenCalled();
    expect(prisma.escalaTrabalho.update).toHaveBeenCalledWith({ where: { id: 9 }, data: { vigenciaFim: null } });
    expect(prisma.escalaTrabalho.delete).toHaveBeenCalledWith({ where: { id: 10 } });
    expect(prisma.appLog.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ acao: 'CANCELAR_ESCALA_TRABALHO', entidadeId: 10 }) }));
  });

  it('cancela B finita, preserva sucessora independente e restaura A até ela', async () => {
    const b = { id: 10, restauranteId: 3, usuarioId: 7, vigenciaInicio: new Date('2026-12-01T00:00:00.000Z'), vigenciaFim: new Date('2026-12-10T00:00:00.000Z') };
    prisma.escalaTrabalho.findUnique.mockResolvedValue(b);
    prisma.escalaTrabalho.findFirst.mockResolvedValueOnce({ id: 9, vigenciaFim: new Date('2026-11-30T00:00:00.000Z') }).mockResolvedValueOnce({ id: 11, vigenciaInicio: new Date('2026-12-11T00:00:00.000Z'), vigenciaFim: null });
    prisma.escalaTrabalho.delete.mockResolvedValue(b);
    prisma.escalaTrabalho.update.mockResolvedValue({ id: 9 });

    await service.cancelar(3, 10, 10);
    expect(prisma.escalaTrabalho.delete).toHaveBeenCalledTimes(1);
    expect(prisma.escalaTrabalho.delete).toHaveBeenCalledWith({ where: { id: 10 } });
    expect(prisma.escalaTrabalho.update).toHaveBeenCalledWith({ where: { id: 9 }, data: { vigenciaFim: new Date('2026-12-10T00:00:00.000Z') } });
    expect(prisma.appLog.create).toHaveBeenCalledWith({ data: { acao: 'CANCELAR_ESCALA_TRABALHO', entidade: 'EscalaTrabalho', entidadeId: 10, restauranteId: 3, usuarioId: 10, detalhes: { usuarioId: 7, vigenciaInicio: '2026-12-01', escalaRestauradaId: 9 } } });
  });

  it('audita data civil canônica no limite UTC sem serialização ISO', async () => {
    const b = { id: 10, restauranteId: 3, usuarioId: 7, vigenciaInicio: new Date('2026-12-01T02:30:00.000Z'), vigenciaFim: null };
    prisma.escalaTrabalho.findUnique.mockResolvedValue(b);
    prisma.escalaTrabalho.findFirst.mockResolvedValueOnce(null);
    prisma.escalaTrabalho.delete.mockResolvedValue(b);
    const iso = jest.spyOn(Date.prototype, 'toISOString').mockImplementation(() => { throw new Error('UTC ISO não é data civil'); });

    await service.cancelar(3, 10, 10);
    expect(prisma.appLog.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ detalhes: expect.objectContaining({ vigenciaInicio: '2026-12-01' }) }) }));
    iso.mockRestore();
  });

  it('não cancela escala atual ou passada', async () => {
    prisma.escalaTrabalho.findUnique.mockResolvedValue({ id: 10, restauranteId: 3, usuarioId: 7, vigenciaInicio: new Date('2026-01-01T00:00:00.000Z') });
    await expect(service.cancelar(3, 10, 10)).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.escalaTrabalho.delete).not.toHaveBeenCalled();
    expect(prisma.appLog.create).not.toHaveBeenCalled();
  });
});
