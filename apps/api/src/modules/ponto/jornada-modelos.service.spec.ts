import { JornadaModelosService } from './jornada-modelos.service';

describe('JornadaModelosService', () => {
  const prisma = {
    modeloJornada: { create: jest.fn(), findFirst: jest.fn(), update: jest.fn() },
    loteAtribuicaoJornada: { findUnique: jest.fn(), create: jest.fn() },
    atribuicaoJornada: { findFirst: jest.fn(), findMany: jest.fn(), create: jest.fn(), update: jest.fn(), delete: jest.fn() },
    usuario: { findMany: jest.fn() },
    registroPonto: { findFirst: jest.fn() },
    appLog: { create: jest.fn() },
    $transaction: jest.fn(),
    $executeRaw: jest.fn(),
  } as any;
  const service = new JornadaModelosService(prisma);

  beforeEach(() => {
    jest.resetAllMocks();
    prisma.$transaction.mockImplementation((callback: (tx: any) => unknown) => callback({
      modeloJornada: prisma.modeloJornada, loteAtribuicaoJornada: prisma.loteAtribuicaoJornada, atribuicaoJornada: prisma.atribuicaoJornada,
      usuario: prisma.usuario, registroPonto: prisma.registroPonto, appLog: prisma.appLog, $executeRaw: prisma.$executeRaw,
    }));
  });

  describe.each(['criar', 'evoluir'])('limite flexível ao %s modelo', (operacao) => {
    it.each([
      ['08:00', '09:00', 90, 120, 150],
      ['23:30', '00:30', 90, 120, 150],
      ['08:00', '09:00', 30, 45, 61],
      ['23:30', '00:30', 30, 45, 61],
    ])('rejeita %s–%s com duração %i/%i/%i', async (entradaPrevista, saidaPrevista, intervaloMinimoMinutos, intervaloReferenciaMinutos, intervaloMaximoMinutos) => {
      prisma.modeloJornada.findFirst.mockResolvedValue({ id: 9, versao: 1 });
      const dto = { nome: 'Limite', dias: [{ diaSemana: 1, trabalha: true, entradaPrevista, saidaPrevista, modalidadeIntervalo: 'DURACAO_FLEXIVEL' as const, intervaloMinimoMinutos, intervaloReferenciaMinutos, intervaloMaximoMinutos }] };
      const resultado = operacao === 'criar' ? service.criarModelo(3, 10, dto) : service.evoluirModelo(3, 10, 9, dto);
      await expect(resultado).rejects.toThrow('Intervalo flexível inválido');
      expect(prisma.$transaction).not.toHaveBeenCalled();
      expect(prisma.modeloJornada.create).not.toHaveBeenCalled();
      expect(prisma.modeloJornada.update).not.toHaveBeenCalled();
    });

    it.each([['08:00', '09:00', 59], ['08:00', '09:00', 60], ['23:30', '00:30', 59], ['23:30', '00:30', 60]])('aceita %s–%s com máximo %i', async (entradaPrevista, saidaPrevista, intervaloMaximoMinutos) => {
      prisma.modeloJornada.findFirst.mockResolvedValue({ id: 9, versao: 1 });
      prisma.modeloJornada.create.mockResolvedValue({ id: 10 });
      const dia = { diaSemana: 1, trabalha: true, entradaPrevista, saidaPrevista, modalidadeIntervalo: 'DURACAO_FLEXIVEL' as const, intervaloMinimoMinutos: 30, intervaloReferenciaMinutos: intervaloMaximoMinutos, intervaloMaximoMinutos };
      const dto = { nome: 'Limite', dias: [dia] };
      await expect(operacao === 'criar' ? service.criarModelo(3, 10, dto) : service.evoluirModelo(3, 10, 9, dto)).resolves.toEqual({ id: 10 });
      expect(prisma.modeloJornada.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ dias: { create: [expect.objectContaining(dia)] } }) }));
    });
  });

  it('substitui vigência aberta no futuro sem alterar snapshots, com auditoria e replay', async () => {
    const anterior = { id: 4, usuarioId: 7, vigenciaInicio: new Date('2025-01-01'), vigenciaFim: null };
    prisma.modeloJornada.findFirst.mockResolvedValue({ id: 9, versao: 2, dias: [] });
    prisma.usuario.findMany.mockResolvedValue([{ id: 7 }]);
    prisma.atribuicaoJornada.findMany.mockResolvedValue([anterior]);
    prisma.atribuicaoJornada.findFirst.mockResolvedValue(anterior);
    prisma.atribuicaoJornada.create.mockResolvedValue({ id: 5 });
    const dto = { modeloId: 9, usuarioIds: [7], vigenciaInicio: '2099-11-01', chaveIdempotencia: 'troca', substituirVigente: true };
    await expect(service.atribuir(3, 10, dto)).resolves.toEqual([{ id: 5 }]);
    expect(prisma.atribuicaoJornada.update).toHaveBeenCalledWith({ where: { id: 4, restauranteId: 3 }, data: { vigenciaFim: new Date('2099-10-31') } });
    expect(prisma.appLog.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ acao: 'SUBSTITUIR_MODELO_JORNADA', detalhes: expect.objectContaining({ encerradas: [{ id: 4, vigenciaFimAnterior: null, vigenciaFim: '2099-10-31' }] }) }) }));
    expect(prisma.$executeRaw.mock.calls[0].slice(1)).toEqual([7, 3]);
    const payloadHash = prisma.loteAtribuicaoJornada.create.mock.calls[0][0].data.payloadHash;
    prisma.loteAtribuicaoJornada.findUnique.mockResolvedValue({ payloadHash });
    prisma.atribuicaoJornada.findMany.mockResolvedValue([{ id: 5 }]);
    await expect(service.atribuir(3, 10, dto)).resolves.toEqual([{ id: 5 }]);
    expect(prisma.atribuicaoJornada.update).toHaveBeenCalledTimes(1);
  });

  it('recusa substituição quando existem batidas no trecho afetado', async () => {
    prisma.modeloJornada.findFirst.mockResolvedValue({ id: 9, versao: 2, dias: [] });
    prisma.usuario.findMany.mockResolvedValue([{ id: 7 }]);
    prisma.atribuicaoJornada.findMany.mockResolvedValue([{ id: 4, usuarioId: 7, vigenciaInicio: new Date('2025-01-01'), vigenciaFim: null }]);
    prisma.registroPonto.findFirst.mockResolvedValue({ id: 99 });
    prisma.atribuicaoJornada.create.mockResolvedValue({ id: 5 });
    const dto = { modeloId: 9, usuarioIds: [7], vigenciaInicio: '2099-11-01', chaveIdempotencia: 'batida-futura', substituirVigente: true };
    await expect(service.atribuir(3, 10, dto)).rejects.toThrow('Existem batidas na vigência afetada');
    expect(prisma.atribuicaoJornada.update).not.toHaveBeenCalled();
  });

  it('substitui hoje, encerra vigente ontem, ignora batidas e audita', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-01-01T12:00:00Z'));
    const anterior = { id: 4, usuarioId: 7, vigenciaInicio: new Date('2025-01-01'), vigenciaFim: null };
    prisma.modeloJornada.findFirst.mockResolvedValue({ id: 9, versao: 2, dias: [] });
    prisma.usuario.findMany.mockResolvedValue([{ id: 7 }]);
    prisma.atribuicaoJornada.findMany.mockResolvedValue([anterior]);
    prisma.registroPonto.findFirst.mockResolvedValue({ id: 99, tipo: 'RETORNO' });
    prisma.atribuicaoJornada.create.mockResolvedValue({ id: 5 });

    await expect(service.atribuir(3, 10, { modeloId: 9, usuarioIds: [7], vigenciaInicio: '2026-01-01', chaveIdempotencia: 'troca-hoje', substituirVigente: true })).resolves.toEqual([{ id: 5 }]);

    expect(prisma.registroPonto.findFirst).not.toHaveBeenCalled();
    expect(prisma.atribuicaoJornada.update).toHaveBeenCalledWith({ where: { id: 4, restauranteId: 3 }, data: { vigenciaFim: new Date('2025-12-31') } });
    expect(prisma.appLog.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ acao: 'SUBSTITUIR_MODELO_JORNADA', detalhes: expect.objectContaining({ encerradas: [{ id: 4, vigenciaFimAnterior: null, vigenciaFim: '2025-12-31' }] }) }) }));
  });

  it('substituição imediata com fim curto remove futura posterior e registra snapshot FUTURA', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-01-01T12:00:00Z'));
    const futura = { id: 6, restauranteId: 3, usuarioId: 7, modeloId: 8, modeloVersao: 1, vigenciaInicio: new Date('2026-02-01'), vigenciaFim: null, criadoEm: new Date('2025-12-01'), dias: [] };
    prisma.modeloJornada.findFirst.mockResolvedValue({ id: 9, versao: 2, dias: [] });
    prisma.usuario.findMany.mockResolvedValue([{ id: 7 }]);
    prisma.atribuicaoJornada.findMany.mockResolvedValue([futura]);
    prisma.atribuicaoJornada.create.mockResolvedValue({ id: 7 });
    const input = { modeloId: 9, usuarioIds: [7], vigenciaInicio: '2026-01-01', vigenciaFim: '2026-01-02', chaveIdempotencia: 'fim-curto', substituirVigente: true };

    await expect(service.atribuir(3, 10, input)).resolves.toEqual([{ id: 7 }]);

    expect(prisma.atribuicaoJornada.findMany).toHaveBeenCalledWith({ where: { restauranteId: 3, usuarioId: { in: [7] } }, include: { dias: { orderBy: { diaSemana: 'asc' } } } });
    expect(prisma.atribuicaoJornada.delete).toHaveBeenCalledWith({ where: { id: 6, restauranteId: 3 } });
    expect(prisma.appLog.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ detalhes: expect.objectContaining({ removidas: [expect.objectContaining({ categoria: 'FUTURA', snapshot: expect.objectContaining({ id: 6, vigenciaInicio: '2026-02-01' }) })] }) }) }));
  });

  it('recusa substituição passada', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-01-01T12:00:00Z'));
    await expect(service.atribuir(3, 10, { modeloId: 9, usuarioIds: [7], vigenciaInicio: '2025-12-31', chaveIdempotencia: 'passado-troca', substituirVigente: true })).rejects.toThrow('Vigência inicial não pode estar no passado');
    expect(prisma.atribuicaoJornada.update).not.toHaveBeenCalled();
  });

  it('recusa atribuição futura conflitante antes de encerrar qualquer membro do lote', async () => {
    prisma.modeloJornada.findFirst.mockResolvedValue({ id: 9, versao: 2, dias: [] });
    prisma.usuario.findMany.mockResolvedValue([{ id: 7 }, { id: 8 }]);
    prisma.atribuicaoJornada.findMany.mockResolvedValue([
      { id: 4, usuarioId: 7, vigenciaInicio: new Date('2025-01-01'), vigenciaFim: null },
      { id: 5, usuarioId: 8, vigenciaInicio: new Date('2099-11-01'), vigenciaFim: null },
    ]);
    await expect(service.atribuir(3, 10, { modeloId: 9, usuarioIds: [8, 7], vigenciaInicio: '2099-11-01', chaveIdempotencia: 'conflito-troca', substituirVigente: true })).rejects.toThrow('Já existe atribuição futura');
    expect(prisma.atribuicaoJornada.update).not.toHaveBeenCalled();
    expect(prisma.loteAtribuicaoJornada.create).not.toHaveBeenCalled();
    expect(prisma.atribuicaoJornada.findMany.mock.calls[0][0].where.restauranteId).toBe(3);
  });

  it('recusa modelo de outro tenant antes de encerrar vigências', async () => {
    prisma.modeloJornada.findFirst.mockResolvedValue(null);
    await expect(service.atribuir(3, 10, { modeloId: 9, usuarioIds: [7], vigenciaInicio: '2099-11-01', chaveIdempotencia: 'tenant-troca', substituirVigente: true })).rejects.toThrow('Modelo de jornada não encontrado');
    expect(prisma.modeloJornada.findFirst.mock.calls[0][0].where).toEqual({ id: 9, restauranteId: 3, ativo: true });
    expect(prisma.atribuicaoJornada.update).not.toHaveBeenCalled();
  });

  it('evolui somente modelo ativo do tenant sem escrever atribuições ou batidas', async () => {
    prisma.modeloJornada.findFirst.mockResolvedValue({ id: 9, versao: 1 });
    prisma.modeloJornada.create.mockResolvedValue({ id: 10, versao: 2 });
    await expect(service.evoluirModelo(3, 10, 9, { nome: 'Revisado', dias: [{ diaSemana: 0, trabalha: false }] })).resolves.toEqual({ id: 10, versao: 2 });
    expect(prisma.modeloJornada.findFirst).toHaveBeenCalledWith({ where: { id: 9, restauranteId: 3, ativo: true } });
    expect(prisma.modeloJornada.update).toHaveBeenCalledWith({ where: { id: 9 }, data: { ativo: false } });
    expect(prisma.atribuicaoJornada.update).not.toHaveBeenCalled();
    expect(prisma.atribuicaoJornada.create).not.toHaveBeenCalled();
    expect(prisma.registroPonto.findFirst).not.toHaveBeenCalled();
  });

  it('cria modelo noturno com intervalo planejado sem descontar horas previstas', async () => {
    prisma.modeloJornada.create.mockResolvedValue({ id: 9, versao: 1 });
    await expect(service.criarModelo(3, 10, {
      nome: 'Noturno', dias: [{ diaSemana: 1, trabalha: true, entradaPrevista: '18:00', saidaPrevista: '02:00', intervaloInicio: '22:00', intervaloFim: '23:00' }],
    })).resolves.toMatchObject({ id: 9 });
    expect(prisma.modeloJornada.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ restauranteId: 3, versao: 1 }) }));
  });

  it.each(['ENTRADA', 'PAUSA', 'RETORNO', 'SAIDA'])('atribui vigência hoje sem consultar nem alterar batidas, inclusive com último tipo %s', async (tipo) => {
    jest.useFakeTimers().setSystemTime(new Date('2026-01-01T12:00:00.000Z'));
    prisma.modeloJornada.findFirst.mockResolvedValue({ id: 9, restauranteId: 3, ativo: true, versao: 1, dias: [] });
    prisma.usuario.findMany.mockResolvedValue([{ id: 7 }]);
    prisma.registroPonto.findFirst.mockResolvedValue({ id: 99, tipo });
    prisma.atribuicaoJornada.findFirst.mockResolvedValue(null);
    prisma.atribuicaoJornada.create.mockResolvedValue({ id: 1 });

    await expect(service.atribuir(3, 10, { modeloId: 9, usuarioIds: [7], vigenciaInicio: '2026-01-01', chaveIdempotencia: `hoje-${tipo}` })).resolves.toHaveLength(1);
    expect(prisma.registroPonto.findFirst).not.toHaveBeenCalled();
    expect(prisma.$executeRaw.mock.calls[0].slice(1)).toEqual([7, 3]);
  });

  it('mantém locks ordenados na atribuição imediata em lote', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-01-01T12:00:00.000Z'));
    prisma.modeloJornada.findFirst.mockResolvedValue({ id: 9, versao: 1, dias: [] });
    prisma.usuario.findMany.mockResolvedValue([{ id: 7 }, { id: 8 }]);
    prisma.atribuicaoJornada.findFirst.mockResolvedValue(null);
    prisma.atribuicaoJornada.create.mockResolvedValue({ id: 1 });

    await service.atribuir(3, 10, { modeloId: 9, usuarioIds: [8, 7], vigenciaInicio: '2026-01-01', chaveIdempotencia: 'lock-imediato' });

    expect(prisma.$executeRaw.mock.calls.map((call: any[]) => call.slice(1))).toEqual([[7, 3], [8, 3]]);
    expect(prisma.registroPonto.findFirst).not.toHaveBeenCalled();
  });

  afterEach(() => jest.useRealTimers());

  it('rejeita vigência inicial passada', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-01-01T12:00:00.000Z'));
    await expect(service.atribuir(3, 10, { modeloId: 9, usuarioIds: [7], vigenciaInicio: '2025-12-31', chaveIdempotencia: 'passado' })).rejects.toThrow('Vigência inicial não pode estar no passado');
    expect(prisma.$executeRaw.mock.calls[0].slice(1)).toEqual([7, 3]);
    expect(prisma.loteAtribuicaoJornada.create).not.toHaveBeenCalled();
    expect(prisma.atribuicaoJornada.create).not.toHaveBeenCalled();
  });

  it('aceita amanhã em São Paulo quando UTC já é o dia seguinte sem depender de locale', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-01-02T01:30:00.000Z'));
    const locale = jest.spyOn(Date.prototype, 'toLocaleDateString').mockImplementation(() => { throw new Error('locale'); });
    prisma.modeloJornada.findFirst.mockResolvedValue({ id: 9, restauranteId: 3, ativo: true, versao: 1, dias: [] });
    prisma.usuario.findMany.mockResolvedValue([{ id: 7 }]);
    prisma.atribuicaoJornada.findFirst.mockResolvedValue(null);
    prisma.atribuicaoJornada.create.mockResolvedValue({ id: 1 });

    await expect(service.atribuir(3, 10, { modeloId: 9, usuarioIds: [7], vigenciaInicio: '2026-01-02', chaveIdempotencia: 'brt-tomorrow' })).resolves.toHaveLength(1);
    expect(prisma.registroPonto.findFirst).not.toHaveBeenCalled();
    expect(locale).not.toHaveBeenCalled();
    locale.mockRestore();
  });

  it('valida modalidades e preserva intervalo flexível no snapshot', async () => {
    prisma.modeloJornada.create.mockResolvedValue({ id: 9 });
    const flexivel = { diaSemana: 1, trabalha: true, entradaPrevista: '08:00', saidaPrevista: '17:00', modalidadeIntervalo: 'DURACAO_FLEXIVEL' as const, intervaloMinimoMinutos: 30, intervaloReferenciaMinutos: 45, intervaloMaximoMinutos: 60 };
    await service.criarModelo(3, 10, { nome: 'Flexível', dias: [flexivel] });
    expect(prisma.modeloJornada.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ dias: { create: [expect.objectContaining({ modalidadeIntervalo: 'DURACAO_FLEXIVEL', intervaloReferenciaMinutos: 45 })] } }) }));
    for (const dia of [
      { ...flexivel, intervaloReferenciaMinutos: 20 },
      { ...flexivel, intervaloInicio: '12:00', intervaloFim: '13:00' },
      { ...flexivel, modalidadeIntervalo: 'SEM_INTERVALO' as const, intervaloMinimoMinutos: undefined, intervaloReferenciaMinutos: undefined, intervaloMaximoMinutos: undefined },
    ]) {
      if (dia.modalidadeIntervalo === 'SEM_INTERVALO') await expect(service.criarModelo(3, 10, { nome: 'Sem', dias: [dia] })).resolves.toBeDefined();
      else await expect(service.criarModelo(3, 10, { nome: 'Inválido', dias: [dia] })).rejects.toThrow('Intervalo flexível inválido');
    }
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

  it('repete atribuição imediata após virar o dia sem escrita nem validação temporal', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-01-01T12:00:00.000Z'));
    const input = { modeloId: 9, usuarioIds: [7], vigenciaInicio: '2026-01-01', chaveIdempotencia: 'replay-virada' };
    prisma.modeloJornada.findFirst.mockResolvedValue({ id: 9, versao: 1, dias: [] });
    prisma.usuario.findMany.mockResolvedValue([{ id: 7 }]);
    prisma.atribuicaoJornada.findFirst.mockResolvedValue(null);
    prisma.atribuicaoJornada.create.mockResolvedValue({ id: 42 });
    await expect(service.atribuir(3, 10, input)).resolves.toEqual([{ id: 42 }]);
    const payloadHash = prisma.loteAtribuicaoJornada.create.mock.calls[0][0].data.payloadHash;
    jest.setSystemTime(new Date('2026-01-02T12:00:00.000Z'));
    prisma.loteAtribuicaoJornada.findUnique.mockResolvedValue({ payloadHash });
    prisma.atribuicaoJornada.findMany.mockResolvedValue([{ id: 42 }]);

    await expect(service.atribuir(3, 10, input)).resolves.toEqual([{ id: 42 }]);

    expect(prisma.$executeRaw).toHaveBeenCalledTimes(2);
    expect(prisma.modeloJornada.findFirst).toHaveBeenCalledTimes(1);
    expect(prisma.loteAtribuicaoJornada.create).toHaveBeenCalledTimes(1);
    expect(prisma.atribuicaoJornada.create).toHaveBeenCalledTimes(1);
    expect(prisma.appLog.create).toHaveBeenCalledTimes(1);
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
