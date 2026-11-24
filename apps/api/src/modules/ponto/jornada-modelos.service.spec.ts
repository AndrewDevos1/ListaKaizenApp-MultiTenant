import { JornadaModelosService } from './jornada-modelos.service';

describe('JornadaModelosService', () => {
  const prisma = {
    modeloJornada: { create: jest.fn(), findFirst: jest.fn(), update: jest.fn() },
    loteAtribuicaoJornada: { findUnique: jest.fn(), create: jest.fn() },
    atribuicaoJornada: { findFirst: jest.fn(), findMany: jest.fn(), create: jest.fn() },
    usuario: { findMany: jest.fn() },
    appLog: { create: jest.fn() },
    $transaction: jest.fn(),
    $executeRaw: jest.fn(),
  } as any;
  const service = new JornadaModelosService(prisma);

  beforeEach(() => {
    jest.resetAllMocks();
    prisma.$transaction.mockImplementation((callback: (tx: any) => unknown) => callback({
      modeloJornada: prisma.modeloJornada, loteAtribuicaoJornada: prisma.loteAtribuicaoJornada, atribuicaoJornada: prisma.atribuicaoJornada,
      usuario: prisma.usuario, appLog: prisma.appLog, $executeRaw: prisma.$executeRaw,
    }));
  });

  it('cria modelo noturno com intervalo planejado sem descontar horas previstas', async () => {
    prisma.modeloJornada.create.mockResolvedValue({ id: 9, versao: 1 });
    await expect(service.criarModelo(3, 10, {
      nome: 'Noturno', dias: [{ diaSemana: 1, trabalha: true, entradaPrevista: '18:00', saidaPrevista: '02:00', intervaloInicio: '22:00', intervaloFim: '23:00' }],
    })).resolves.toMatchObject({ id: 9 });
    expect(prisma.modeloJornada.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ restauranteId: 3, versao: 1 }) }));
  });

  it('rejeita vigência inicial de hoje ou passada', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-01-01T12:00:00.000Z'));
    for (const vigenciaInicio of ['2026-01-01', '2025-12-31']) await expect(service.atribuir(3, 10, { modeloId: 9, usuarioIds: [7], vigenciaInicio, chaveIdempotencia: vigenciaInicio })).rejects.toThrow('Vigência inicial deve ser futura');
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('aceita amanhã em São Paulo quando UTC já é o dia seguinte sem depender de locale', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-01-02T01:30:00.000Z'));
    const locale = jest.spyOn(Date.prototype, 'toLocaleDateString').mockImplementation(() => { throw new Error('locale'); });
    prisma.modeloJornada.findFirst.mockResolvedValue({ id: 9, restauranteId: 3, ativo: true, versao: 1, dias: [] });
    prisma.usuario.findMany.mockResolvedValue([{ id: 7 }]);
    prisma.atribuicaoJornada.findFirst.mockResolvedValue(null);
    prisma.atribuicaoJornada.create.mockResolvedValue({ id: 1 });

    await expect(service.atribuir(3, 10, { modeloId: 9, usuarioIds: [7], vigenciaInicio: '2026-01-02', chaveIdempotencia: 'brt-tomorrow' })).resolves.toHaveLength(1);
    expect(locale).not.toHaveBeenCalled();
    locale.mockRestore();
  });

  it('rejeita intervalo fora ou cruzando a jornada operacional', async () => {
    for (const [intervaloInicio, intervaloFim] of [['17:00', '18:00'], ['01:00', '03:00']]) await expect(service.criarModelo(3, 10, {
      nome: 'Noturno', dias: [{ diaSemana: 1, trabalha: true, entradaPrevista: '18:00', saidaPrevista: '02:00', intervaloInicio, intervaloFim }],
    })).rejects.toThrow('Intervalo planejado inválido');
    prisma.modeloJornada.create.mockResolvedValue({ id: 9 });
    await expect(service.criarModelo(3, 10, {
      nome: 'Noturno', dias: [{ diaSemana: 1, trabalha: true, entradaPrevista: '18:00', saidaPrevista: '02:00', intervaloInicio: '23:00', intervaloFim: '01:00' }],
    })).resolves.toMatchObject({ id: 9 });
  });

  it('serializa o lote por chaves ordenadas antes de verificar sobreposição', async () => {
    const modelo = { id: 9, restauranteId: 3, ativo: true, versao: 2, dias: [] };
    prisma.modeloJornada.findFirst.mockResolvedValue(modelo);
    prisma.usuario.findMany.mockResolvedValue([{ id: 7 }, { id: 8 }]);
    prisma.atribuicaoJornada.findFirst.mockResolvedValue(null);
    prisma.atribuicaoJornada.create.mockResolvedValue({ id: 1 });
    await service.atribuir(3, 10, { modeloId: 9, usuarioIds: [8, 7], vigenciaInicio: '2099-11-01', chaveIdempotencia: 'lote-lock' });
    expect(prisma.$executeRaw).toHaveBeenCalledTimes(2);
  });

  it('atribui lote idempotente e preserva snapshot do modelo', async () => {
    const modelo = { id: 9, restauranteId: 3, ativo: true, versao: 2, dias: [{ diaSemana: 1, trabalha: true, entradaPrevista: '08:00', saidaPrevista: '17:00', intervaloInicio: '12:00', intervaloFim: '13:00' }] };
    prisma.modeloJornada.findFirst.mockResolvedValue(modelo);
    prisma.usuario.findMany.mockResolvedValue([{ id: 7 }, { id: 8 }, { id: 9 }]);
    prisma.atribuicaoJornada.findFirst.mockResolvedValue(null);
    prisma.atribuicaoJornada.create.mockResolvedValue({ id: 1 });
    await expect(service.atribuir(3, 10, { modeloId: 9, usuarioIds: [7, 8, 9], vigenciaInicio: '2099-11-01', chaveIdempotencia: 'lote-1' })).resolves.toHaveLength(3);
    expect(prisma.atribuicaoJornada.create).toHaveBeenCalledTimes(3);
    expect(prisma.atribuicaoJornada.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ modeloVersao: 2, dias: { create: [expect.objectContaining({ entradaPrevista: '08:00', intervaloInicio: '12:00' })] } }) }));
  });

  it('rejeita replay de chave idempotente com payload diferente', async () => {
    prisma.loteAtribuicaoJornada.findUnique.mockResolvedValue({ payloadHash: 'outro-payload' });
    await expect(service.atribuir(3, 10, { modeloId: 10, usuarioIds: [7], vigenciaInicio: '2099-11-01', chaveIdempotencia: 'lote-1' })).rejects.toThrow('Chave de idempotência');
  });

  it('rejeita lote inteiro quando um colaborador não é elegível', async () => {
    prisma.modeloJornada.findFirst.mockResolvedValue({ id: 9, restauranteId: 3, ativo: true, versao: 1, dias: [] });
    prisma.atribuicaoJornada.findFirst.mockResolvedValue(null);
    prisma.usuario.findMany.mockResolvedValue([{ id: 7 }]);
    await expect(service.atribuir(3, 10, { modeloId: 9, usuarioIds: [7, 8], vigenciaInicio: '2099-11-01', chaveIdempotencia: 'lote-2' })).rejects.toThrow('Colaboradores inválidos');
    expect(prisma.atribuicaoJornada.create).not.toHaveBeenCalled();
  });
});
