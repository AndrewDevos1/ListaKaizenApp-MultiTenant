import { EspelhoService } from './espelho.service';

describe('EspelhoService', () => {
  const prisma = { area: { findMany: jest.fn() }, pedidoFolga: { findMany: jest.fn() }, vinculoPonto: { findMany: jest.fn() }, usuario: { findMany: jest.fn() }, registroPonto: { findMany: jest.fn() }, escalaTrabalho: { findMany: jest.fn() }, atribuicaoJornada: { findMany: jest.fn() }, jornadaExcecao: { findMany: jest.fn() }, atestado: { findMany: jest.fn() }, classificacaoAusencia: { findMany: jest.fn() }, lancamentoBancoHoras: { findMany: jest.fn() } } as any;
  const service = new EspelhoService(prisma);

  beforeEach(() => {
    jest.resetAllMocks();
    prisma.area.findMany.mockResolvedValue([]);
    prisma.pedidoFolga.findMany.mockResolvedValue([]);
    prisma.vinculoPonto.findMany.mockResolvedValue([]);
    jest.spyOn(Date, 'now').mockReturnValue(new Date('2026-12-01T12:00:00Z').valueOf());
    prisma.atribuicaoJornada.findMany.mockResolvedValue([]);
    prisma.jornadaExcecao.findMany.mockResolvedValue([]);
    prisma.atestado.findMany.mockResolvedValue([]);
    prisma.classificacaoAusencia.findMany.mockResolvedValue([]);
    prisma.lancamentoBancoHoras.findMany.mockResolvedValue([]);
  });

  it('o painel respeita a dispensa aprovada no início do turno, sem expor seu motivo', async () => {
    const data = new Date('2026-12-01');
    prisma.$queryRaw = jest.fn().mockResolvedValue([]);
    prisma.$transaction = (ler: (db: typeof prisma) => unknown) => ler(prisma);
    prisma.usuario.findMany.mockResolvedValue([{ id: 7, nome: 'Bia', areas: [] }]);
    prisma.escalaTrabalho.findMany.mockResolvedValue([]);
    prisma.registroPonto.findMany.mockResolvedValue([]);
    prisma.jornadaExcecao.findMany.mockResolvedValue([{
      usuarioId: 7, data, trabalha: true, entradaPrevista: '08:00', saidaPrevista: '17:00',
    }]);
    prisma.atestado.findMany.mockResolvedValue([{
      usuarioId: 7, inicio: data, fim: data, horaInicio: '07:30', horaFim: '10:00', motivo: 'Privado',
    }]);
    const buscar = async () => (await service.dashboardRh(3)).pessoas[0];
    const antes = await buscar();
    expect(antes).toMatchObject({ situacao: 'AGUARDANDO', alerta: null, inicio: Date.parse('2026-12-01T13:00Z') });
    expect(JSON.stringify(antes)).not.toContain('Privado');
    jest.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-12-01T13:01Z'));
    expect(await buscar()).toMatchObject({ situacao: 'ATRASADO' });
    prisma.registroPonto.findMany.mockResolvedValue([{
      usuarioId: 7, tipo: 'ENTRADA', dataOperacional: data, registradoEm: new Date('2026-12-01T13:00Z'),
    }]);
    expect(await buscar()).toMatchObject({ situacao: 'TRABALHANDO', entradaTardia: false });
    prisma.atestado.findMany.mockResolvedValue([{ usuarioId: 7, inicio: data, fim: data }]);
    prisma.registroPonto.findMany.mockResolvedValue(['ENTRADA', 'PAUSA'].map((tipo, i) => ({
      usuarioId: 7, tipo, dataOperacional: data, registradoEm: new Date('2026-12-01T12:0' + i + 'Z'),
    })));
    expect(await buscar()).toMatchObject({ inicio: null, alerta: 'SEM_ESCALA' });
  });

  it('dispensa que atravessa o almoço não exige entrada nem pausa durante a dispensa', async () => {
    const data = new Date('2026-12-01');
    prisma.$queryRaw = jest.fn().mockResolvedValue([]);
    prisma.$transaction = (ler: (db: typeof prisma) => unknown) => ler(prisma);
    prisma.usuario.findMany.mockResolvedValue([{ id: 7, nome: 'Bia', areas: [] }]);
    prisma.escalaTrabalho.findMany.mockResolvedValue([]);
    prisma.registroPonto.findMany.mockResolvedValue([]);
    prisma.jornadaExcecao.findMany.mockResolvedValue([{
      usuarioId: 7, data, trabalha: true, entradaPrevista: '08:00', saidaPrevista: '17:00',
      modalidadeIntervalo: 'HORARIO_PLANEJADO', intervaloInicio: '12:00', intervaloFim: '13:00',
    }]);
    prisma.atestado.findMany.mockResolvedValue([{
      usuarioId: 7, inicio: data, fim: data, horaInicio: '08:00', horaFim: '14:00',
    }]);
    const buscar = async () => (await service.dashboardRh(3)).pessoas[0];
    jest.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-12-01T15:01Z'));
    expect(await buscar()).toMatchObject({ situacao: 'AGUARDANDO', alerta: null, inicio: Date.parse('2026-12-01T17:00Z') });
    jest.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-12-01T17:00Z'));
    prisma.registroPonto.findMany.mockResolvedValue([{
      usuarioId: 7, tipo: 'ENTRADA', dataOperacional: data, registradoEm: new Date('2026-12-01T17:00Z'),
    }]);
    expect(await buscar()).toMatchObject({ situacao: 'TRABALHANDO', entradaTardia: false, alerta: null });
    const espelho = await service.consultar(3, 7, '2026-12');
    expect(espelho.dias[0]).toMatchObject({ minutosPrevistos: 480, minutosAbonados: 300 });
  });

  it('considera quarta a sexta e atribui o fim do último turno à data de entrada', async () => {
    const ultima = new Date('2026-11-06');
    prisma.vinculoPonto.findMany.mockResolvedValue([{
      usuarioId: 7, admissao: new Date('2026-11-04'), encerramento: ultima, versao: 1,
    }]);
    prisma.escalaTrabalho.findMany.mockResolvedValue([]);
    prisma.atribuicaoJornada.findMany.mockResolvedValue([{
      usuarioId: 7, vigenciaInicio: new Date('2026-10-01'), vigenciaFim: null,
      dias: Array.from({ length: 7 }, (_, diaSemana) => ({
        diaSemana, trabalha: true, entradaPrevista: '17:45', saidaPrevista: '01:00',
        modalidadeIntervalo: 'HORARIO_PLANEJADO', intervaloInicio: '23:45', intervaloFim: '00:15',
      })),
    }]);
    prisma.registroPonto.findMany.mockResolvedValue([
      { tipo: 'ENTRADA', dataOperacional: new Date('2026-11-02'), registradoEm: new Date('2026-11-02T18:00Z') },
      ...[['ENTRADA', '06T20:45'], ['PAUSA', '07T02:45'], ['RETORNO', '07T03:15'], ['SAIDA', '07T04:00']]
        .map(([tipo, hora]) => ({ tipo, dataOperacional: ultima, registradoEm: new Date('2026-11-' + hora + 'Z') })),
    ]);
    prisma.jornadaExcecao.findMany.mockResolvedValue([{ usuarioId: 7, data: new Date('2026-11-02'), trabalha: true, entradaPrevista: '09:00', saidaPrevista: '18:00' }]);
    prisma.lancamentoBancoHoras.findMany.mockResolvedValue([{ usuarioId: 7, dataReferencia: new Date('2026-11-07'), minutosDelta: 60 }]);

    const espelho = await service.consultar(3, 7, '2026-11');
    expect(prisma.vinculoPonto.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { restauranteId: 3, usuarioId: 7 } }));
    expect(espelho.dias[1]).toMatchObject({ foraDoVinculo: true, jornadaEfetiva: null, minutosPrevistos: null, saldoOperacionalMinutos: null });
    expect(espelho.dias[1].batidas).toHaveLength(1);
    expect(espelho.dias[3]).toMatchObject({ foraDoVinculo: false, minutosPrevistos: 405 });
    expect(espelho.dias[5]).toMatchObject({ minutosPrevistos: 405, minutosRealizados: 405, saldoOperacionalMinutos: 0 });
    expect(espelho.dias[6]).toMatchObject({ foraDoVinculo: true, minutosBancoHoras: 60, saldoOperacionalMinutos: null });
    expect(espelho.totais).toMatchObject({ diasPendentes: 0, minutosBancoHoras: 0, minutosRealizados: 405 });
    expect(espelho.semanas[1]).toMatchObject({
      inicio: '2026-11-02', fim: '2026-11-08', minutosPrevistos: 1215, minutosRealizados: 405,
      minutosBancoHoras: 0, saldoOperacionalMinutos: -810, pendente: false,
    });
    expect(espelho.semanas[2]).toMatchObject({ foraDoVinculo: true, minutosPrevistos: null, saldoOperacionalMinutos: null, pendente: false });
  });

  it('respeita vínculo e vigência de escala legada ao cruzar competências e na cobertura do time', async () => {
    prisma.usuario.findMany.mockResolvedValue([{ id: 7, nome: 'Ana', areas: [] }]);
    prisma.vinculoPonto.findMany.mockResolvedValue([{ usuarioId: 7, admissao: new Date('2026-10-28'), encerramento: null, versao: 1 }]);
    prisma.escalaTrabalho.findMany.mockResolvedValue([{
      usuarioId: 7, vigenciaInicio: new Date('2026-10-01'), vigenciaFim: new Date('2026-10-30'),
      dias: Array.from({ length: 7 }, (_, diaSemana) => ({ diaSemana, trabalha: true, entradaPrevista: '08:00', saidaPrevista: '16:00', toleranciaMinutos: 0 })),
    }]);
    prisma.registroPonto.findMany.mockResolvedValue([]);
    const outubro = await service.consultar(3, 7, '2026-10');
    const novembro = await service.consultar(3, 7, '2026-11');
    expect(outubro.semanas.at(-1)).toEqual(novembro.semanas[0]);
    expect(novembro.semanas[0]).toMatchObject({ minutosPrevistos: 1440, saldoOperacionalMinutos: -1440 });
    const calendario = await service.calendarioRh(3, '2026-10');
    expect(calendario.colaboradores[0].dias[26]).toMatchObject({ foraDoVinculo: true, minutosPrevistos: null });
    expect(calendario.colaboradores[0].dias[27].minutosPrevistos).toBe(480);
    const cobertura = await service.coberturaJornadasRh(3, '2026-10-27');
    expect(cobertura.contagens).toMatchObject({ foraDoVinculo: 1, livre: 0, vigente: 0 });
  });

  it('mantém semana corrente pendente na fronteira civil de São Paulo', async () => {
    jest.spyOn(Date, 'now').mockReturnValue(new Date('2026-11-02T02:30:00Z').valueOf());
    prisma.registroPonto.findMany.mockResolvedValue([]);
    prisma.escalaTrabalho.findMany.mockResolvedValue([{ vigenciaInicio: new Date('2026-10-01T00:00:00Z'), vigenciaFim: null, dias: [{ diaSemana: 1, trabalha: true, entradaPrevista: '08:00', saidaPrevista: '16:00', toleranciaMinutos: 0 }] }]);

    const espelho = await service.consultar(3, 7, '2026-11');

    expect(espelho.semanas).toContainEqual(expect.objectContaining({ inicio: '2026-10-26', fim: '2026-11-01', pendente: true, saldoOperacionalMinutos: null }));
  });

  it('agrupa datas civis em São Paulo na fronteira e à meia-noite persistida', async () => {
    prisma.registroPonto.findMany.mockResolvedValue([
      { tipo: 'ENTRADA', registradoEm: new Date('2026-11-03T10:00:00Z'), dataOperacional: new Date('2026-11-03T02:30:00Z') },
      { tipo: 'SAIDA', registradoEm: new Date('2026-11-03T11:00:00Z'), dataOperacional: new Date('2026-11-03T02:30:00Z') },
      { tipo: 'ENTRADA', registradoEm: new Date('2026-11-03T12:00:00Z'), dataOperacional: new Date('2026-11-03T03:00:00Z') },
      { tipo: 'SAIDA', registradoEm: new Date('2026-11-03T13:00:00Z'), dataOperacional: new Date('2026-11-03T03:00:00Z') },
    ]);
    prisma.escalaTrabalho.findMany.mockResolvedValue([{ vigenciaInicio: new Date('2026-11-01T03:00:00Z'), vigenciaFim: null, dias: [
      { diaSemana: 1, trabalha: true, entradaPrevista: '08:00', saidaPrevista: '17:00', toleranciaMinutos: 0 },
      { diaSemana: 2, trabalha: true, entradaPrevista: '08:00', saidaPrevista: '17:00', toleranciaMinutos: 0 },
    ] }]);

    const espelho = await service.consultar(3, 7, '2026-11');

    expect(espelho.dias).toContainEqual(expect.objectContaining({ data: '2026-11-02', minutosRealizados: 60 }));
    expect(espelho.dias).toContainEqual(expect.objectContaining({ data: '2026-11-03', minutosRealizados: 60 }));
  });

  it('calcula horas realizadas, previstas e pendência sem mutar dados', async () => {
    prisma.registroPonto.findMany.mockResolvedValue([
      { tipo: 'ENTRADA', registradoEm: new Date('2026-11-03T11:00:00Z'), dataOperacional: new Date('2026-11-03T00:00:00Z') },
      { tipo: 'SAIDA', registradoEm: new Date('2026-11-03T20:00:00Z'), dataOperacional: new Date('2026-11-03T00:00:00Z') },
    ]);
    prisma.escalaTrabalho.findMany.mockResolvedValue([{ vigenciaInicio: new Date('2026-11-01T00:00:00Z'), vigenciaFim: new Date('2026-11-03'), dias: [{ diaSemana: 2, trabalha: true, entradaPrevista: '08:00', saidaPrevista: '17:00', toleranciaMinutos: 0 }] }]);

    const espelho = await service.consultar(3, 7, '2026-11');
    expect(espelho.totais).toEqual({ minutosRealizados: 540, minutosAbonados: 0, minutosBancoHoras: 0, minutosPrevistos: 540, saldoOperacionalMinutos: 0, diasPendentes: 0 });
    expect(espelho.dias).toContainEqual(expect.objectContaining({ data: '2026-11-03', minutosRealizados: 540, minutosPrevistos: 540, pendente: false }));
    expect(espelho.dias).toContainEqual(expect.objectContaining({ data: '2026-11-04', minutosRealizados: 0, minutosPrevistos: null, pendente: false }));
    expect(prisma.registroPonto.findMany).toHaveBeenCalledTimes(1);
  });

  it('preserva usuarioId e restauranteId nas batidas do espelho', async () => {
    prisma.registroPonto.findMany.mockResolvedValue([{ usuarioId: 7, restauranteId: 3, tipo: 'ENTRADA', registradoEm: new Date('2026-11-03T11:00:00Z'), dataOperacional: new Date('2026-11-03T00:00:00Z') }]);
    prisma.escalaTrabalho.findMany.mockResolvedValue([]);

    const espelho = await service.consultar(3, 7, '2026-11');

    expect(espelho.dias.find((dia) => dia.data === '2026-11-03')?.batidas).toEqual([
      expect.objectContaining({ usuarioId: 7, restauranteId: 3 }),
    ]);
    expect(prisma.registroPonto.findMany).toHaveBeenCalledWith(expect.objectContaining({
      select: expect.objectContaining({ usuarioId: true, restauranteId: true }),
    }));
  });

  it('zera saldo operacional dentro da tolerância da escala', async () => {
    prisma.registroPonto.findMany.mockResolvedValue([
      { tipo: 'ENTRADA', registradoEm: new Date('2026-11-03T11:00:00Z'), dataOperacional: new Date('2026-11-03T00:00:00Z') },
      { tipo: 'SAIDA', registradoEm: new Date('2026-11-03T19:55:00Z'), dataOperacional: new Date('2026-11-03T00:00:00Z') },
    ]);
    prisma.escalaTrabalho.findMany.mockResolvedValue([{ vigenciaInicio: new Date('2026-11-01T00:00:00Z'), vigenciaFim: null, dias: [{ diaSemana: 2, trabalha: true, entradaPrevista: '08:00', saidaPrevista: '17:00', toleranciaMinutos: 5 }] }]);

    const espelho = await service.consultar(3, 7, '2026-11');
    expect(espelho.dias).toContainEqual(expect.objectContaining({ data: '2026-11-03', saldoOperacionalMinutos: 0 }));
  });

  it('abona somente sobreposição aprovada sem criar crédito artificial', async () => {
    prisma.registroPonto.findMany.mockResolvedValue([
      { tipo: 'ENTRADA', registradoEm: new Date('2026-11-03T11:00:00Z'), dataOperacional: new Date('2026-11-03T00:00:00Z') },
      { tipo: 'SAIDA', registradoEm: new Date('2026-11-03T14:00:00Z'), dataOperacional: new Date('2026-11-03T00:00:00Z') },
    ]);
    prisma.escalaTrabalho.findMany.mockResolvedValue([{ vigenciaInicio: new Date('2026-11-01T00:00:00Z'), vigenciaFim: null, dias: [{ diaSemana: 2, trabalha: true, entradaPrevista: '08:00', saidaPrevista: '17:00', toleranciaMinutos: 0 }] }]);
    prisma.atestado.findMany.mockResolvedValue([{ inicio: new Date('2026-11-03T00:00:00Z'), fim: new Date('2026-11-03T00:00:00Z'), horaInicio: '08:00', horaFim: '12:00', situacao: 'APROVADO' }]);

    const espelho = await service.consultar(3, 7, '2026-11');
    expect(espelho.dias).toContainEqual(expect.objectContaining({ data: '2026-11-03', minutosAbonados: 60, saldoOperacionalMinutos: -300 }));
  });

  it('não duplica minutos em atestados parciais sobrepostos', async () => {
    prisma.registroPonto.findMany.mockResolvedValue([]);
    prisma.escalaTrabalho.findMany.mockResolvedValue([{ vigenciaInicio: new Date('2026-11-01T00:00:00Z'), vigenciaFim: null, dias: [{ diaSemana: 2, trabalha: true, entradaPrevista: '08:00', saidaPrevista: '17:00', toleranciaMinutos: 0 }] }]);
    prisma.atestado.findMany.mockResolvedValue([
      { inicio: new Date('2026-11-03T00:00:00Z'), fim: new Date('2026-11-03T00:00:00Z'), horaInicio: '08:00', horaFim: '12:00' },
      { inicio: new Date('2026-11-03T00:00:00Z'), fim: new Date('2026-11-03T00:00:00Z'), horaInicio: '10:00', horaFim: '14:00' },
    ]);
    const espelho = await service.consultar(3, 7, '2026-11');
    expect(espelho.dias).toContainEqual(expect.objectContaining({ data: '2026-11-03', minutosAbonados: 360, saldoOperacionalMinutos: -180 }));
  });

  it('ignora atestado não aprovado', async () => {
    prisma.registroPonto.findMany.mockResolvedValue([]);
    prisma.escalaTrabalho.findMany.mockResolvedValue([{ vigenciaInicio: new Date('2026-11-01T00:00:00Z'), vigenciaFim: null, dias: [{ diaSemana: 2, trabalha: true, entradaPrevista: '08:00', saidaPrevista: '17:00', toleranciaMinutos: 0 }] }]);
    prisma.atestado.findMany.mockResolvedValue([]);

    const espelho = await service.consultar(3, 7, '2026-11');
    expect(espelho.dias).toContainEqual(expect.objectContaining({ data: '2026-11-03', minutosAbonados: 0, saldoOperacionalMinutos: -540 }));
  });

  it('apura 18h–02h sem pausa como 8 horas na data da ENTRADA', async () => {
    const dataOperacional = new Date('2026-10-19T00:00:00.000Z');
    prisma.registroPonto.findMany.mockResolvedValue([
      { tipo: 'ENTRADA', registradoEm: new Date('2026-10-19T21:00:00Z'), dataOperacional },
      { tipo: 'SAIDA', registradoEm: new Date('2026-10-20T05:00:00Z'), dataOperacional },
    ]);
    prisma.escalaTrabalho.findMany.mockResolvedValue([{
      vigenciaInicio: new Date('2026-10-01T00:00:00Z'), vigenciaFim: null,
      dias: [{ diaSemana: 1, trabalha: true, entradaPrevista: '18:00', saidaPrevista: '02:00', toleranciaMinutos: 0 }],
    }]);

    const espelho = await service.consultar(3, 7, '2026-10');
    expect(espelho.dias).toContainEqual(expect.objectContaining({
      data: '2026-10-19', minutosPrevistos: 480, minutosRealizados: 480, saldoOperacionalMinutos: 0, pendente: false,
      batidas: expect.arrayContaining([expect.objectContaining({ tipo: 'SAIDA' })]),
    }));
    expect(espelho.totais.minutosRealizados).toBe(480);
    expect(prisma.registroPonto.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ usuarioId: 7, restauranteId: 3 }),
    }));
  });

  it('desconta somente pausa registrada na jornada noturna', async () => {
    const dataOperacional = new Date('2026-10-19T00:00:00.000Z');
    prisma.registroPonto.findMany.mockResolvedValue([
      { tipo: 'ENTRADA', registradoEm: new Date('2026-10-19T21:00:00Z'), dataOperacional },
      { tipo: 'PAUSA', registradoEm: new Date('2026-10-20T01:30:00Z'), dataOperacional },
      { tipo: 'RETORNO', registradoEm: new Date('2026-10-20T02:00:00Z'), dataOperacional },
      { tipo: 'SAIDA', registradoEm: new Date('2026-10-20T05:00:00Z'), dataOperacional },
    ]);
    prisma.escalaTrabalho.findMany.mockResolvedValue([{
      vigenciaInicio: new Date('2026-10-01T00:00:00Z'), vigenciaFim: null,
      dias: [{ diaSemana: 1, trabalha: true, entradaPrevista: '18:00', saidaPrevista: '02:00', toleranciaMinutos: 0 }],
    }]);
    const espelho = await service.consultar(3, 7, '2026-10');
    expect(espelho.dias).toContainEqual(expect.objectContaining({
      data: '2026-10-19', minutosPrevistos: 480, minutosRealizados: 450, saldoOperacionalMinutos: -30,
    }));
  });

  it('não duplica SAÍDA de 01/11 no espelho de novembro', async () => {
    const dataOperacional = new Date('2026-10-31T00:00:00.000Z');
    const registros = [
      { tipo: 'ENTRADA', registradoEm: new Date('2026-10-31T21:00:00Z'), dataOperacional },
      { tipo: 'SAIDA', registradoEm: new Date('2026-11-01T05:00:00Z'), dataOperacional },
    ];
    prisma.registroPonto.findMany.mockImplementation(async ({ where }: any) =>
      registros.filter((r) => r.dataOperacional >= where.dataOperacional.gte && r.dataOperacional <= where.dataOperacional.lte));
    prisma.escalaTrabalho.findMany.mockResolvedValue([{
      vigenciaInicio: new Date('2026-10-01T00:00:00Z'), vigenciaFim: null,
      dias: [{ diaSemana: 6, trabalha: true, entradaPrevista: '18:00', saidaPrevista: '02:00', toleranciaMinutos: 0 }],
    }]);
    const outubro = await service.consultar(3, 7, '2026-10');
    const novembro = await service.consultar(3, 7, '2026-11');
    expect(outubro.dias).toContainEqual(expect.objectContaining({ data: '2026-10-31', minutosRealizados: 480 }));
    expect(novembro.dias).toContainEqual(expect.objectContaining({ data: '2026-11-01', minutosRealizados: 0, batidas: [] }));
    expect(outubro.totais.minutosRealizados + novembro.totais.minutosRealizados).toBe(480);
  });

  it('mantém sobreposição de atestado aprovado em turno noturno sem crédito além do previsto', async () => {
    prisma.registroPonto.findMany.mockResolvedValue([]);
    prisma.escalaTrabalho.findMany.mockResolvedValue([{
      vigenciaInicio: new Date('2026-10-01T00:00:00Z'), vigenciaFim: null,
      dias: [{ diaSemana: 1, trabalha: true, entradaPrevista: '18:00', saidaPrevista: '02:00', toleranciaMinutos: 0 }],
    }]);
    prisma.atestado.findMany.mockResolvedValue([{
      inicio: new Date('2026-10-19T00:00:00Z'), fim: new Date('2026-10-19T00:00:00Z'),
      horaInicio: '18:00', horaFim: '02:00',
    }]);
    const espelho = await service.consultar(3, 7, '2026-10');
    expect(espelho.dias).toContainEqual(expect.objectContaining({
      data: '2026-10-19', minutosPrevistos: 480, minutosAbonados: 480, saldoOperacionalMinutos: 0,
    }));
  });

  it('exibe falta ou folga e ajuste auditado sem misturar restaurantes', async () => {
    const data = new Date('2026-11-03T00:00:00.000Z');
    prisma.registroPonto.findMany.mockResolvedValue([]);
    prisma.escalaTrabalho.findMany.mockResolvedValue([{
      vigenciaInicio: new Date('2026-11-01T00:00:00Z'), vigenciaFim: null,
      dias: [{ diaSemana: 2, trabalha: true, entradaPrevista: '08:00', saidaPrevista: '17:00', toleranciaMinutos: 0 }],
    }]);
    prisma.classificacaoAusencia.findMany.mockResolvedValue([{ data, tipo: 'FOLGA', motivo: 'Folga autorizada' }]);
    prisma.lancamentoBancoHoras.findMany.mockResolvedValue([{ dataReferencia: data, tipo: 'AJUSTE_MANUAL', minutosDelta: 60, motivo: 'Correção auditada' }]);

    const espelho = await service.consultar(3, 7, '2026-11');
    expect(espelho.dias).toContainEqual(expect.objectContaining({
      data: '2026-11-03',
      classificacao: expect.objectContaining({ tipo: 'FOLGA' }),
      minutosBancoHoras: 60,
      lancamentos: [expect.objectContaining({ motivo: 'Correção auditada' })],
      minutosPrevistos: 0, saldoOperacionalMinutos: 60,
    }));
    expect(espelho.totais.minutosBancoHoras).toBe(60);
    for (const metodo of [
      prisma.registroPonto.findMany,
      prisma.escalaTrabalho.findMany,
      prisma.atestado.findMany,
      prisma.classificacaoAusencia.findMany,
      prisma.lancamentoBancoHoras.findMany,
    ]) {
      expect(metodo).toHaveBeenCalledWith(expect.objectContaining({
        where: expect.objectContaining({ restauranteId: 3, usuarioId: 7 }),
      }));
    }
  });

  it('mantém realizado e ajuste explícito sem apurar saldo quando não há jornada aplicável', async () => {
    const data = new Date('2026-11-03T00:00:00Z');
    prisma.registroPonto.findMany.mockResolvedValue([
      { tipo: 'ENTRADA', registradoEm: new Date('2026-11-03T11:00:00Z'), dataOperacional: data },
      { tipo: 'SAIDA', registradoEm: new Date('2026-11-03T12:00:00Z'), dataOperacional: data },
    ]);
    prisma.escalaTrabalho.findMany.mockResolvedValue([]);
    prisma.lancamentoBancoHoras.findMany.mockResolvedValue([{ dataReferencia: data, tipo: 'AJUSTE_MANUAL', minutosDelta: 30, motivo: 'Ajuste' }]);

    const espelho = await service.consultar(3, 7, '2026-11');

    expect(espelho.dias.find((dia) => dia.data === '2026-11-03')).toMatchObject({ minutosPrevistos: null, minutosRealizados: 60, minutosBancoHoras: 30, saldoOperacionalMinutos: null });
    expect(espelho.semanas.find((semana) => semana.inicio === '2026-11-02')).toMatchObject({ minutosPrevistos: null, minutosRealizados: 60, minutosBancoHoras: 30, saldoOperacionalMinutos: null });
    expect(espelho.totais).toMatchObject({ minutosPrevistos: null, minutosRealizados: 60, minutosBancoHoras: 30, saldoOperacionalMinutos: null });
  });

  it('mantém zero em folga planejada de jornada válida', async () => {
    prisma.registroPonto.findMany.mockResolvedValue([]);
    prisma.escalaTrabalho.findMany.mockResolvedValue([{ vigenciaInicio: new Date('2026-11-01T00:00:00Z'), vigenciaFim: null, dias: [{ diaSemana: 2, trabalha: false, entradaPrevista: null, saidaPrevista: null, toleranciaMinutos: 0 }] }]);

    const espelho = await service.consultar(3, 7, '2026-11');

    expect(espelho.dias.find((dia) => dia.data === '2026-11-03')).toMatchObject({ minutosPrevistos: 0, saldoOperacionalMinutos: 0 });
  });

  it('não soma saldo de outro mês nem altera o banco durante consulta GET', async () => {
    prisma.registroPonto.findMany.mockResolvedValue([]);
    prisma.escalaTrabalho.findMany.mockResolvedValue([]);
    prisma.classificacaoAusencia.findMany.mockResolvedValue([]);
    prisma.lancamentoBancoHoras.findMany.mockResolvedValue([]);
    const espelho = await service.consultar(3, 7, '2026-10');
    expect(espelho.totais.minutosBancoHoras).toBe(0);
    expect(espelho.totais.saldoOperacionalMinutos).toBeNull();
    expect(prisma.lancamentoBancoHoras.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        restauranteId: 3,
        usuarioId: 7,
        dataReferencia: {
          gte: new Date('2026-09-28T00:00:00.000Z'),
          lte: new Date('2026-11-01T00:00:00.000Z'),
        },
      }),
    }));
  });
  it('aguarda o turno de domingo e abona só a parte da madrugada pertencente a ele, inclusive na virada de mês', async () => {
    prisma.registroPonto.findMany.mockResolvedValue([]);
    prisma.escalaTrabalho.findMany.mockResolvedValue([{
      usuarioId: 7, vigenciaInicio: new Date('2026-05-31'), vigenciaFim: new Date('2026-05-31'),
      dias: [{ diaSemana: 0, trabalha: true, entradaPrevista: '18:00', saidaPrevista: '02:00', toleranciaMinutos: 0 }],
    }]);
    prisma.atestado.findMany.mockResolvedValue([{
      usuarioId: 7, inicio: new Date('2026-06-01'), fim: new Date('2026-06-01'), horaInicio: '01:00', horaFim: '03:00',
    }]);
    jest.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-06-01T04:59:59Z'));
    const antes = await service.consultar(3, 7, '2026-05');
    expect(antes.semanas.at(-1)).toMatchObject({ pendente: true, saldoOperacionalMinutos: null });
    expect(antes.totais.saldoOperacionalMinutos).toBeNull();

    jest.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-06-01T05:00:00Z'));
    const maio = await service.consultar(3, 7, '2026-05');
    expect(prisma.atestado.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ restauranteId: 3, usuarioId: 7, situacao: 'APROVADO', inicio: { lte: new Date('2026-06-01') } }),
    }));
    for (const registro of [maio.dias.at(-1), maio.semanas.at(-1), maio.totais]) {
      expect(registro).toMatchObject({ minutosPrevistos: 480, minutosAbonados: 60, saldoOperacionalMinutos: -420 });
    }
    const junho = await service.consultar(3, 7, '2026-06');
    expect(junho.totais).toMatchObject({ minutosAbonados: 0, saldoOperacionalMinutos: null });
  });

  it('não projeta dívida em dias futuros nem no dia corrente ainda sem encerramento', async () => {
    jest.spyOn(Date, 'now').mockReturnValue(new Date('2026-11-17T15:00:00Z').valueOf());
    prisma.registroPonto.findMany.mockResolvedValue([]);
    prisma.escalaTrabalho.findMany.mockResolvedValue([{ vigenciaInicio: new Date('2026-11-01T00:00:00Z'), vigenciaFim: null, dias: [1, 2, 3, 4, 5].map((diaSemana) => ({ diaSemana, trabalha: true, entradaPrevista: '08:00', saidaPrevista: '16:00', toleranciaMinutos: 0 })) }]);
    const espelho = await service.consultar(3, 7, '2026-11');
    for (const data of ['2026-11-17', '2026-11-18', '2026-11-19', '2026-11-30']) {
      expect(espelho.dias).toContainEqual(expect.objectContaining({ data, minutosPrevistos: 480, saldoOperacionalMinutos: null }));
    }
    expect(espelho.dias).toContainEqual(expect.objectContaining({ data: '2026-11-16', saldoOperacionalMinutos: -480 }));
    expect(espelho.totais.saldoOperacionalMinutos).toBe(-11 * 480);
  });

  it('apura banco semanal segunda-domingo pela jornada contratual ativa na segunda, sem duplicar abono', async () => {
    jest.spyOn(Date, 'now').mockReturnValue(new Date('2026-11-16T12:00:00Z').valueOf());
    prisma.registroPonto.findMany.mockResolvedValue([
      { tipo: 'ENTRADA', registradoEm: new Date('2026-11-09T11:00:00Z'), dataOperacional: new Date('2026-11-09T00:00:00Z') },
      { tipo: 'SAIDA', registradoEm: new Date('2026-11-09T19:00:00Z'), dataOperacional: new Date('2026-11-09T00:00:00Z') },
      { tipo: 'ENTRADA', registradoEm: new Date('2026-11-11T11:00:00Z'), dataOperacional: new Date('2026-11-11T00:00:00Z') },
      { tipo: 'SAIDA', registradoEm: new Date('2026-11-11T15:00:00Z'), dataOperacional: new Date('2026-11-11T00:00:00Z') },
    ]);
    prisma.escalaTrabalho.findMany.mockResolvedValue([
      { vigenciaInicio: new Date('2026-11-01T00:00:00Z'), vigenciaFim: new Date('2026-11-10T00:00:00Z'), dias: [1, 2, 3, 4, 5].map((diaSemana) => ({ diaSemana, trabalha: true, entradaPrevista: '08:00', saidaPrevista: '16:00', toleranciaMinutos: 0 })) },
      { vigenciaInicio: new Date('2026-11-11T00:00:00Z'), vigenciaFim: null, dias: [1, 2, 3, 4, 5].map((diaSemana) => ({ diaSemana, trabalha: true, entradaPrevista: '08:00', saidaPrevista: '17:00', toleranciaMinutos: 0 })) },
    ]);
    prisma.atestado.findMany.mockResolvedValue([
      { inicio: new Date('2026-11-11T00:00:00Z'), fim: new Date('2026-11-11T00:00:00Z'), horaInicio: '12:00', horaFim: '16:00' },
      { inicio: new Date('2026-11-11T00:00:00Z'), fim: new Date('2026-11-11T00:00:00Z'), horaInicio: '13:00', horaFim: '17:00' },
    ]);

    const espelho = await service.consultar(3, 7, '2026-11');

    expect(espelho.semanas).toContainEqual(expect.objectContaining({
      inicio: '2026-11-09', fim: '2026-11-15', minutosPrevistos: 2_580, minutosRealizados: 720, minutosAbonados: 300, saldoOperacionalMinutos: -1_560,
    }));
  });

  it('apura semana por jornada atribuída em cada dia quando a atribuição muda no meio da semana', async () => {
    jest.spyOn(Date, 'now').mockReturnValue(new Date('2026-11-16T12:00:00Z').valueOf());
    prisma.registroPonto.findMany.mockResolvedValue([]);
    prisma.escalaTrabalho.findMany.mockResolvedValue([]);
    prisma.atribuicaoJornada.findMany.mockResolvedValue([
      { usuarioId: 7, modeloId: 1, modeloVersao: 1, vigenciaInicio: new Date('2026-11-01T00:00:00Z'), vigenciaFim: new Date('2026-11-11T00:00:00Z'), dias: [1, 2, 3, 4, 5].map((diaSemana) => ({ diaSemana, trabalha: true, entradaPrevista: '08:00', saidaPrevista: '16:00' })) },
      { usuarioId: 7, modeloId: 2, modeloVersao: 1, vigenciaInicio: new Date('2026-11-12T00:00:00Z'), vigenciaFim: null, dias: [1, 2, 3, 4, 5].map((diaSemana) => ({ diaSemana, trabalha: true, entradaPrevista: '08:00', saidaPrevista: '17:00' })) },
    ]);

    const espelho = await service.consultar(3, 7, '2026-11');

    expect(espelho.semanas).toContainEqual(expect.objectContaining({
      inicio: '2026-11-09', fim: '2026-11-15', minutosPrevistos: 2_520, saldoOperacionalMinutos: -2_520,
    }));
  });

  it('atestado de dia inteiro sobre jornada já cumprida não duplica horas (abono limitado ao faltante)', async () => {
    prisma.registroPonto.findMany.mockResolvedValue([
      { tipo: 'ENTRADA', registradoEm: new Date('2026-11-03T11:00:00Z'), dataOperacional: new Date('2026-11-03T00:00:00Z') },
      { tipo: 'SAIDA', registradoEm: new Date('2026-11-03T19:00:00Z'), dataOperacional: new Date('2026-11-03T00:00:00Z') },
    ]);
    prisma.escalaTrabalho.findMany.mockResolvedValue([{ vigenciaInicio: new Date('2026-11-01T00:00:00Z'), vigenciaFim: null, dias: [{ diaSemana: 2, trabalha: true, entradaPrevista: '08:00', saidaPrevista: '16:00', toleranciaMinutos: 0 }] }]);
    prisma.atestado.findMany.mockResolvedValue([{ inicio: new Date('2026-11-03T00:00:00Z'), fim: new Date('2026-11-03T00:00:00Z'), horaInicio: null, horaFim: null }]);
    const espelho = await service.consultar(3, 7, '2026-11');
    expect(espelho.dias).toContainEqual(expect.objectContaining({ data: '2026-11-03', minutosRealizados: 480, minutosAbonados: 0, saldoOperacionalMinutos: 0 }));
  });

  it('inclui a semana civil completa fora da competência com escala vigente na segunda, abono e banco sem duplicação', async () => {
    jest.spyOn(Date, 'now').mockReturnValue(new Date('2026-11-10T12:00:00Z').valueOf());
    const segundaAnterior = new Date('2026-10-26T00:00:00Z');
    prisma.registroPonto.findMany.mockResolvedValue([
      { tipo: 'ENTRADA', registradoEm: new Date('2026-10-26T11:00:00Z'), dataOperacional: segundaAnterior },
      { tipo: 'SAIDA', registradoEm: new Date('2026-10-26T19:00:00Z'), dataOperacional: segundaAnterior },
    ]);
    prisma.escalaTrabalho.findMany.mockResolvedValue([{ vigenciaInicio: new Date('2026-10-01T00:00:00Z'), vigenciaFim: null, dias: [{ diaSemana: 1, trabalha: true, entradaPrevista: '08:00', saidaPrevista: '16:00', toleranciaMinutos: 0 }] }]);
    prisma.atestado.findMany.mockResolvedValue([{ inicio: segundaAnterior, fim: segundaAnterior, horaInicio: '08:00', horaFim: '16:00' }]);
    prisma.lancamentoBancoHoras.findMany.mockResolvedValue([{ dataReferencia: segundaAnterior, tipo: 'AJUSTE_MANUAL', minutosDelta: 30, motivo: 'ajuste' }]);

    const espelho = await service.consultar(3, 7, '2026-11');

    expect(espelho.dias.every((dia) => dia.data.startsWith('2026-11-'))).toBe(true);
    expect(espelho.semanas).toContainEqual(expect.objectContaining({ inicio: '2026-10-26', fim: '2026-11-01', minutosPrevistos: 480, minutosRealizados: 480, minutosAbonados: 0, minutosBancoHoras: 30, saldoOperacionalMinutos: 30 }));
    expect(prisma.registroPonto.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ dataOperacional: { gte: segundaAnterior, lte: new Date('2026-12-06T00:00:00Z') } }) }));
  });

  it('mantém semana corrente e futura pendentes sem saldo deficitário em fronteira civil de segunda', async () => {
    jest.spyOn(Date, 'now').mockReturnValue(new Date('2026-11-02T03:30:00Z').valueOf()); // domingo 01/11 BRT
    prisma.registroPonto.findMany.mockResolvedValue([]);
    prisma.escalaTrabalho.findMany.mockResolvedValue([{ vigenciaInicio: new Date('2026-10-01T00:00:00Z'), vigenciaFim: null, dias: [{ diaSemana: 1, trabalha: true, entradaPrevista: '08:00', saidaPrevista: '16:00', toleranciaMinutos: 0 }] }]);

    const espelho = await service.consultar(3, 7, '2026-11');

    expect(espelho.semanas).toContainEqual(expect.objectContaining({ inicio: '2026-11-02', fim: '2026-11-08', pendente: true, saldoOperacionalMinutos: null }));
  });

  it('prioriza snapshot de atribuição vigente sobre escala legado, inclusive 18h–02h na virada do mês', async () => {
    const dataOperacional = new Date('2026-10-31T00:00:00.000Z');
    prisma.registroPonto.findMany.mockResolvedValue([
      { tipo: 'ENTRADA', registradoEm: new Date('2026-10-31T21:00:00Z'), dataOperacional },
      { tipo: 'SAIDA', registradoEm: new Date('2026-11-01T05:00:00Z'), dataOperacional },
    ]);
    prisma.escalaTrabalho.findMany.mockResolvedValue([{ vigenciaInicio: new Date('2026-10-01T00:00:00Z'), vigenciaFim: null, dias: [{ diaSemana: 6, trabalha: true, entradaPrevista: '08:00', saidaPrevista: '17:00', toleranciaMinutos: 30 }] }]);
    prisma.atribuicaoJornada.findMany.mockResolvedValue([{ usuarioId: 7, modeloId: 12, modeloVersao: 1, vigenciaInicio: new Date('2026-10-01T00:00:00Z'), vigenciaFim: null, dias: [{ diaSemana: 6, trabalha: true, entradaPrevista: '18:00', saidaPrevista: '02:00' }] }]);

    const espelho = await service.consultar(3, 7, '2026-10');

    expect(espelho.dias).toContainEqual(expect.objectContaining({ data: '2026-10-31', minutosPrevistos: 480, minutosRealizados: 480, saldoOperacionalMinutos: 0, fonteJornada: { tipo: 'MODELO', modeloId: 12, versao: 1 } }));
  });

  it('calendário do time filtra área e mantém planejado, realizado, folga e jornada noturna somente para leitura', async () => {
    const data = new Date('2026-11-03T00:00:00Z');
    prisma.usuario.findMany.mockResolvedValue([{ id: 7, nome: 'Ana', areas: [{ area: { id: 4, nome: 'Cozinha' } }] }]);
    prisma.registroPonto.findMany.mockResolvedValue([
      { usuarioId: 7, tipo: 'ENTRADA', registradoEm: new Date('2026-11-03T21:00:00Z'), dataOperacional: data },
      { usuarioId: 7, tipo: 'SAIDA', registradoEm: new Date('2026-11-04T05:00:00Z'), dataOperacional: data },
    ]);
    prisma.escalaTrabalho.findMany.mockResolvedValue([{ usuarioId: 7, vigenciaInicio: new Date('2026-11-01T00:00:00Z'), vigenciaFim: null, dias: [{ diaSemana: 2, trabalha: true, entradaPrevista: '18:00', saidaPrevista: '02:00', toleranciaMinutos: 0 }] }]);
    prisma.classificacaoAusencia.findMany.mockResolvedValue([{ usuarioId: 7, data, tipo: 'FOLGA', motivo: 'Autorizada' }]);

    const calendario = await service.calendarioRh(3, '2026-11', undefined, 4);

    expect(calendario.colaboradores).toContainEqual(expect.objectContaining({ usuarioId: 7, areas: [{ id: 4, nome: 'Cozinha' }], dias: expect.arrayContaining([expect.objectContaining({ data: '2026-11-03', minutosPrevistos: 0, minutosRealizados: 480, saldoOperacionalMinutos: 480, classificacao: expect.objectContaining({ tipo: 'FOLGA' }), conflitos: { ativo: false, motivos: [] } })]) }));
    expect(prisma.usuario.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ restauranteId: 3, areas: expect.any(Object) }) }));
  });

  it('expõe conflitos read-only de atribuições sobrepostas e exceção incompatível', async () => {
    const data = new Date('2026-11-03T00:00:00Z');
    prisma.usuario.findMany.mockResolvedValue([{ id: 7, nome: 'Ana', areas: [] }]);
    prisma.registroPonto.findMany.mockResolvedValue([]);
    prisma.escalaTrabalho.findMany.mockResolvedValue([]);
    prisma.atestado.findMany.mockResolvedValue([]);
    prisma.lancamentoBancoHoras.findMany.mockResolvedValue([]);
    prisma.atribuicaoJornada.findMany.mockResolvedValue([
      { usuarioId: 7, modeloId: 1, modeloVersao: 1, vigenciaInicio: new Date('2026-11-01T00:00:00Z'), vigenciaFim: null, dias: [{ diaSemana: 2, trabalha: true, entradaPrevista: '08:00', saidaPrevista: '17:00' }] },
      { usuarioId: 7, modeloId: 1, modeloVersao: 1, vigenciaInicio: new Date('2026-11-02T00:00:00Z'), vigenciaFim: null, dias: [{ diaSemana: 2, trabalha: true, entradaPrevista: '09:00', saidaPrevista: '18:00' }] },
    ]);
    prisma.jornadaExcecao.findMany.mockResolvedValue([{ usuarioId: 7, data, trabalha: true, entradaPrevista: '09:00', saidaPrevista: '18:00' }]);
    prisma.classificacaoAusencia.findMany.mockResolvedValue([{ usuarioId: 7, data, tipo: 'FOLGA', motivo: 'Folga' }]);

    const calendario = await service.calendarioRh(3, '2026-11');

    expect(calendario.colaboradores[0].dias).toContainEqual(expect.objectContaining({ data: '2026-11-03', conflitos: { ativo: true, motivos: expect.arrayContaining(['ATRIBUICOES_SOBREPOSTAS', 'ATRIBUICOES_DUPLICADAS', 'EXCECAO_INCOMPATIVEL_COM_AUSENCIA']) } }));
  });

  it('resume o RH em consultas fixas por equipe, incluindo jornada noturna e pendência', async () => {
    const data = new Date('2026-11-03T00:00:00Z');
    prisma.usuario.findMany.mockResolvedValue([{ id: 7, nome: 'Ana' }, { id: 8, nome: 'Beto' }]);
    prisma.registroPonto.findMany.mockResolvedValue([
      { usuarioId: 7, tipo: 'ENTRADA', registradoEm: new Date('2026-11-03T21:00:00Z'), dataOperacional: data },
      { usuarioId: 7, tipo: 'SAIDA', registradoEm: new Date('2026-11-04T05:00:00Z'), dataOperacional: data },
      { usuarioId: 8, tipo: 'ENTRADA', registradoEm: new Date('2026-11-03T11:00:00Z'), dataOperacional: data },
    ]);
    prisma.escalaTrabalho.findMany.mockResolvedValue([{ usuarioId: 7, vigenciaInicio: new Date('2026-11-01T00:00:00Z'), vigenciaFim: new Date('2026-11-03'), dias: [{ diaSemana: 2, trabalha: true, entradaPrevista: '18:00', saidaPrevista: '02:00', toleranciaMinutos: 0 }] }]);

    const resumo = await service.resumirRh(3, '2026-11');

    expect(resumo).toEqual(expect.objectContaining({ totalColaboradores: 2, totalPendentes: 1, colaboradores: expect.arrayContaining([
      expect.objectContaining({ usuarioId: 7, minutosRealizados: 480, diasPendentes: 0 }),
      expect.objectContaining({ usuarioId: 8, pendente: true, diasPendentes: 1 }),
    ]) }));
    for (const metodo of [prisma.registroPonto.findMany, prisma.escalaTrabalho.findMany, prisma.atestado.findMany, prisma.classificacaoAusencia.findMany, prisma.lancamentoBancoHoras.findMany]) {
      expect(metodo).toHaveBeenCalledTimes(1);
      expect(metodo).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ restauranteId: 3, usuarioId: { in: [7, 8] } }) }));
    }
  });

  it('expõe intervalo do snapshot vigente sem alterar apuração; exceção, folga e legado não inventam duração', async () => {
    prisma.registroPonto.findMany.mockResolvedValue([]);
    prisma.escalaTrabalho.findMany.mockResolvedValue([
      { usuarioId: 7, vigenciaInicio: new Date('2026-11-01T00:00:00Z'), vigenciaFim: null, dias: [{ diaSemana: 3, trabalha: true, entradaPrevista: '08:00', saidaPrevista: '17:00', toleranciaMinutos: 0 }] },
    ]);
    const dia = { diaSemana: 2, trabalha: true, entradaPrevista: '18:00', saidaPrevista: '02:00', intervaloInicio: '23:50' };
    prisma.atribuicaoJornada.findMany.mockResolvedValue([
      { usuarioId: 7, modeloId: 1, modeloVersao: 2, vigenciaInicio: new Date('2026-11-10T00:00:00Z'), vigenciaFim: null, dias: [{ ...dia, intervaloFim: '00:05' }] },
      { usuarioId: 7, modeloId: 1, modeloVersao: 1, vigenciaInicio: new Date('2026-11-01T00:00:00Z'), vigenciaFim: new Date('2026-11-09T00:00:00Z'), dias: [{ ...dia, intervaloFim: '00:20' }] },
    ]);
    prisma.jornadaExcecao.findMany.mockResolvedValue([{ usuarioId: 7, data: new Date('2026-11-17T00:00:00Z'), trabalha: true, entradaPrevista: '18:00', saidaPrevista: '02:00', modalidadeIntervalo: 'DURACAO_FLEXIVEL', intervaloInicio: null, intervaloFim: null, intervaloMinimoMinutos: 20, intervaloReferenciaMinutos: 40, intervaloMaximoMinutos: 60 }]);
    prisma.classificacaoAusencia.findMany.mockResolvedValue([{ usuarioId: 7, data: new Date('2026-11-24T00:00:00Z'), tipo: 'FOLGA', motivo: 'Folga' }]);
    const espelho = await service.consultar(3, 7, '2026-11');
    expect(espelho.dias.find(d => d.data === '2026-11-03')).toMatchObject({ intervaloPrevistoMinutos: 30, minutosPrevistos: 450, overnight: true });
    expect(espelho.dias.find(d => d.data === '2026-11-10')).toMatchObject({ intervaloPrevistoMinutos: 15, minutosPrevistos: 465 });
    expect(espelho.dias.find(d => d.data === '2026-11-17')).toMatchObject({ intervaloPrevistoMinutos: 40, minutosPrevistos: 440, excecao: true });
    expect(prisma.jornadaExcecao.findMany).toHaveBeenCalledWith(expect.objectContaining({ select: expect.objectContaining({ modalidadeIntervalo: true, intervaloInicio: true, intervaloFim: true, intervaloMinimoMinutos: true, intervaloReferenciaMinutos: true, intervaloMaximoMinutos: true }) }));
    expect(espelho.dias.find(d => d.data === '2026-11-24')).toMatchObject({ intervaloPrevistoMinutos: null });
    expect(espelho.dias.find(d => d.data === '2026-11-04')).toMatchObject({ intervaloPrevistoMinutos: null });
    expect(prisma.atribuicaoJornada.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ restauranteId: 3, usuarioId: 7 }) }));
  });

  it.each(['2026-02-29', '2026-02-31', '2026-04-31'])('rejeita data civil impossível %s sem consultar persistência', async (data) => {
    await expect(service.coberturaJornadasRh(9, data)).rejects.toThrow('Data inválida');
    expect(prisma.usuario.findMany).not.toHaveBeenCalled();
    expect(prisma.escalaTrabalho.findMany).not.toHaveBeenCalled();
    expect(prisma.atribuicaoJornada.findMany).not.toHaveBeenCalled();
  });

  it('aceita data civil bissexta por round-trip sem deslocar São Paulo', async () => {
    prisma.usuario.findMany.mockResolvedValue([]);

    await expect(service.coberturaJornadasRh(9, '2028-02-29')).resolves.toMatchObject({ data: '2028-02-29' });
  });

  it('classifica intervalo somente pelo dia efetivo selecionado', async () => {
    prisma.usuario.findMany.mockResolvedValue([{ id: 1, nome: 'Mista' }]);
    prisma.escalaTrabalho.findMany.mockResolvedValue([]);
    prisma.atribuicaoJornada.findMany.mockResolvedValue([{
      usuarioId: 1, modeloId: 10, modeloVersao: 1, vigenciaInicio: new Date('2026-11-01T00:00:00Z'), vigenciaFim: null,
      dias: [
        { diaSemana: 2, trabalha: true, entradaPrevista: '08:00', saidaPrevista: '17:00', modalidadeIntervalo: 'SEM_INTERVALO', intervaloInicio: null, intervaloFim: null },
        { diaSemana: 3, trabalha: true, entradaPrevista: '08:00', saidaPrevista: '17:00', modalidadeIntervalo: 'HORARIO_PLANEJADO', intervaloInicio: '12:00', intervaloFim: '13:00' },
      ],
    }]);

    const cobertura = await service.coberturaJornadasRh(9, '2026-12-01');

    expect(cobertura.contagens).toEqual({ foraDoVinculo: 0, total: 1, livre: 0, vigente: 1, futura: 0, semIntervalo: 1, folga: 0, ausencia: 0, conflito: 0 });
    expect(cobertura.colaboradores[0]).toMatchObject({ usuarioId: 1, status: 'SEM_INTERVALO' });
  });

  it('distingue folga planejada de trabalho vigente', async () => {
    prisma.usuario.findMany.mockResolvedValue([{ id: 1, nome: 'Folga' }]);
    prisma.escalaTrabalho.findMany.mockResolvedValue([]);
    prisma.atribuicaoJornada.findMany.mockResolvedValue([{
      usuarioId: 1, modeloId: 10, modeloVersao: 1, vigenciaInicio: new Date('2026-11-01T00:00:00Z'), vigenciaFim: null,
      dias: [
        { diaSemana: 2, trabalha: false, entradaPrevista: null, saidaPrevista: null, modalidadeIntervalo: 'SEM_INTERVALO', intervaloInicio: null, intervaloFim: null },
        { diaSemana: 3, trabalha: true, entradaPrevista: '08:00', saidaPrevista: '17:00', modalidadeIntervalo: 'HORARIO_PLANEJADO', intervaloInicio: '12:00', intervaloFim: '13:00' },
      ],
    }]);

    const cobertura = await service.coberturaJornadasRh(9, '2026-12-01');

    expect(cobertura.contagens).toEqual({ foraDoVinculo: 0, total: 1, livre: 0, vigente: 0, futura: 0, semIntervalo: 0, folga: 1, ausencia: 0, conflito: 0 });
    expect(cobertura.colaboradores[0]).toMatchObject({ usuarioId: 1, status: 'FOLGA' });
  });

  it.each([
    ['exceção flexível', 'flexivel', 'VIGENTE'],
    ['exceção sem intervalo', 'semIntervalo', 'SEM_INTERVALO'],
    ['exceção de folga', 'folga', 'FOLGA'],
    ['ausência classificada', 'ausencia', 'AUSENCIA'],
    ['folga classificada', 'folgaClassificada', 'FOLGA'],
    ['sobreposição', 'conflito', 'CONFLITO'],
    ['exceção incompatível', 'incompativel', 'CONFLITO'],
    ['dia sem regra', 'semDia', 'LIVRE'],
  ])('cobertura resolve %s pelo dia efetivo', async (_, caso, status) => {
    const data = new Date('2026-12-01T00:00:00Z');
    const dia = { diaSemana: 2, trabalha: true, entradaPrevista: '18:00', saidaPrevista: '02:00', modalidadeIntervalo: 'HORARIO_PLANEJADO', intervaloInicio: '23:30', intervaloFim: '00:30' };
    const atribuicao = { usuarioId: 1, modeloId: 10, modeloVersao: 1, vigenciaInicio: data, vigenciaFim: data, dias: caso === 'semDia' ? [] : [dia] };
    prisma.usuario.findMany.mockResolvedValue([{ id: 1, nome: 'Ana' }]);
    prisma.escalaTrabalho.findMany.mockResolvedValue([]);
    prisma.atribuicaoJornada.findMany.mockResolvedValue(caso === 'conflito' ? [atribuicao, atribuicao] : [atribuicao]);
    if (['flexivel', 'semIntervalo', 'folga', 'incompativel'].includes(caso)) {
      prisma.jornadaExcecao.findMany.mockResolvedValue([{ ...dia, usuarioId: 1, data, trabalha: caso !== 'folga', modalidadeIntervalo: caso === 'flexivel' ? 'DURACAO_FLEXIVEL' : 'SEM_INTERVALO', intervaloInicio: null, intervaloFim: null, intervaloMinimoMinutos: 20, intervaloReferenciaMinutos: 40, intervaloMaximoMinutos: 60 }]);
    }
    if (['ausencia', 'folgaClassificada', 'incompativel'].includes(caso)) prisma.classificacaoAusencia.findMany.mockResolvedValue([{ usuarioId: 1, data, tipo: caso === 'folgaClassificada' ? 'FOLGA' : 'FALTA', motivo: 'Classificação' }]);

    const resultado = await service.coberturaJornadasRh(9, '2026-12-01');

    expect(resultado.colaboradores[0].status).toBe(status);
    const { total, semIntervalo, ...estados } = resultado.contagens;
    expect(Object.values(estados).reduce((a, b) => a + b, 0)).toBe(total);
    expect(semIntervalo).toBe(status === 'SEM_INTERVALO' ? 1 : 0);
    for (const metodo of [prisma.jornadaExcecao.findMany, prisma.classificacaoAusencia.findMany]) {
      expect(metodo).toHaveBeenCalledTimes(1);
      expect(metodo).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ restauranteId: 9, usuarioId: { in: [1] }, data: { gte: data, lte: data } }) }));
    }
    expect(prisma.jornadaExcecao.findMany.mock.calls[0][0].where.canceladaEm).toBeNull();
  });

  it('resume cobertura tenant-scoped sem duplicar estados', async () => {
    prisma.usuario.findMany.mockResolvedValue([{ id: 1, nome: 'Livre' }, { id: 2, nome: 'Vigente' }, { id: 3, nome: 'Futura' }, { id: 4, nome: 'Sem intervalo' }]);
    prisma.escalaTrabalho.findMany.mockResolvedValue([]);
    prisma.atribuicaoJornada.findMany.mockResolvedValue([
      { usuarioId: 2, modeloId: 10, modeloVersao: 1, vigenciaInicio: new Date('2026-11-01T00:00:00Z'), vigenciaFim: null, dias: [{ diaSemana: 2, trabalha: true, entradaPrevista: '08:00', saidaPrevista: '17:00', modalidadeIntervalo: 'HORARIO_PLANEJADO', intervaloInicio: '12:00', intervaloFim: '13:00' }] },
      { usuarioId: 3, modeloId: 11, modeloVersao: 1, vigenciaInicio: new Date('2026-12-10T00:00:00Z'), vigenciaFim: null, dias: [] },
      { usuarioId: 4, modeloId: 12, modeloVersao: 1, vigenciaInicio: new Date('2026-11-01T00:00:00Z'), vigenciaFim: null, dias: [{ diaSemana: 2, trabalha: true, entradaPrevista: '08:00', saidaPrevista: '17:00', modalidadeIntervalo: 'SEM_INTERVALO', intervaloInicio: null, intervaloFim: null }] },
    ]);

    const cobertura = await service.coberturaJornadasRh(9, '2026-12-01');

    expect(cobertura.contagens).toEqual({ foraDoVinculo: 0, total: 4, livre: 1, vigente: 2, futura: 1, semIntervalo: 1, folga: 0, ausencia: 0, conflito: 0 });
    expect(cobertura.colaboradores.map((item: any) => [item.usuarioId, item.status])).toEqual([[1, 'LIVRE'], [2, 'VIGENTE'], [3, 'FUTURA'], [4, 'SEM_INTERVALO']]);
    expect(prisma.usuario.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ restauranteId: 9 }) }));
  });
});
