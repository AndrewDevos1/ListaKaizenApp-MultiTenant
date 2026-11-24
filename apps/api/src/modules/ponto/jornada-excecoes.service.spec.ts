import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { JornadaExcecoesService } from './jornada-excecoes.service';

describe('JornadaExcecoesService', () => {
  const prisma = { usuario: { findFirst: jest.fn() }, jornadaExcecao: { findUnique: jest.fn(), findFirst: jest.fn(), create: jest.fn(), updateMany: jest.fn() }, appLog: { create: jest.fn() }, $queryRaw: jest.fn(), $executeRaw: jest.fn(), $transaction: jest.fn() } as any;
  const service = new JornadaExcecoesService(prisma);
  beforeEach(() => { jest.resetAllMocks(); prisma.$transaction.mockImplementation((fn: any) => fn(prisma)); });

  it('persiste folga e repete a mesma chave/payload sem nova auditoria', async () => {
    prisma.usuario.findFirst.mockResolvedValue({ id: 7 });
    prisma.jornadaExcecao.findUnique.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: 4, payloadHash: 'cc2400ea1c868c0a1c30633821a010d1b2ed0e4fde5b8b31856b40cc6f6fb375' });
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

  it('cancela condicionalmente e audita somente a transição', async () => {
    prisma.jornadaExcecao.updateMany.mockResolvedValue({ count: 1 });
    prisma.jornadaExcecao.findUnique.mockResolvedValue({ id: 4, restauranteId: 3, usuarioId: 7, data: new Date('2026-12-03T00:00:00.000Z'), canceladaEm: new Date() });
    await expect(service.cancelar(3, 10, 4)).resolves.toMatchObject({ restaurada: true });
    expect(prisma.jornadaExcecao.updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 4, restauranteId: 3, canceladaEm: null } }));
    expect(prisma.appLog.create).toHaveBeenCalledTimes(1);
  });

  it('audita data civil canônica no limite UTC sem serialização ISO', async () => {
    prisma.jornadaExcecao.updateMany.mockResolvedValue({ count: 1 });
    prisma.jornadaExcecao.findUnique.mockResolvedValue({ id: 4, restauranteId: 3, usuarioId: 7, data: new Date('2026-12-03T02:30:00.000Z'), canceladaEm: new Date() });
    const iso = jest.spyOn(Date.prototype, 'toISOString').mockImplementation(() => { throw new Error('UTC ISO não é data civil'); });

    await service.cancelar(3, 10, 4);
    expect(prisma.appLog.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ detalhes: { usuarioId: 7, data: '2026-12-03' } }) }));
    iso.mockRestore();
  });

  it('não audita cancelamento já concorrente', async () => {
    prisma.jornadaExcecao.updateMany.mockResolvedValue({ count: 0 });
    await expect(service.cancelar(3, 10, 4)).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.appLog.create).not.toHaveBeenCalled();
  });
});
