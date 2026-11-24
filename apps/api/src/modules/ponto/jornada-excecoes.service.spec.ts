import { BadRequestException } from '@nestjs/common';
import { JornadaExcecoesService } from './jornada-excecoes.service';

describe('JornadaExcecoesService', () => {
  const prisma = { usuario: { findFirst: jest.fn() }, jornadaExcecao: { findUnique: jest.fn(), upsert: jest.fn(), update: jest.fn() }, appLog: { create: jest.fn() }, $transaction: jest.fn() } as any;
  const service = new JornadaExcecoesService(prisma);
  beforeEach(() => { jest.resetAllMocks(); prisma.$transaction.mockImplementation((fn: any) => fn(prisma)); });

  it('persiste folga de um dia e mantém a operação idempotente', async () => {
    prisma.usuario.findFirst.mockResolvedValue({ id: 7 });
    prisma.jornadaExcecao.findUnique.mockResolvedValue(null);
    prisma.jornadaExcecao.upsert.mockResolvedValue({ id: 4, trabalha: false, data: new Date('2026-12-03T00:00:00.000Z') });
    await expect(service.salvar(3, 10, { usuarioId: 7, data: '2026-12-03', trabalha: false, chaveIdempotencia: 'folga-1' })).resolves.toMatchObject({ id: 4, trabalha: false });
    expect(prisma.jornadaExcecao.upsert).toHaveBeenCalledWith(expect.objectContaining({ where: { restauranteId_usuarioId_chaveIdempotencia: { restauranteId: 3, usuarioId: 7, chaveIdempotencia: 'folga-1' } } }));
  });

  it('rejeita horário incompleto para exceção de trabalho', async () => {
    await expect(service.salvar(3, 10, { usuarioId: 7, data: '2026-12-03', trabalha: true, entradaPrevista: '09:00', chaveIdempotencia: 'x' })).rejects.toBeInstanceOf(BadRequestException);
  });

  it('cancela e informa que a jornada aplicável será restaurada', async () => {
    prisma.jornadaExcecao.findUnique.mockResolvedValue({ id: 4, restauranteId: 3, usuarioId: 7, data: new Date('2026-12-03T00:00:00.000Z'), canceladaEm: null });
    prisma.jornadaExcecao.update.mockResolvedValue({ id: 4, canceladaEm: new Date() });
    await expect(service.cancelar(3, 10, 4)).resolves.toMatchObject({ restaurada: true });
  });
});
