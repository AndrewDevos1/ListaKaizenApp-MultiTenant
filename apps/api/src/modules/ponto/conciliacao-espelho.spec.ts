import { EspelhoService } from './espelho.service';
import { PrismaService } from '../../prisma/prisma.service';

const data = '2026-11-03';
const dia = (hora: string) => new Date(data + 'T' + hora + ':00-03:00');
const modelo = { diaSemana: 2, trabalha: true, entradaPrevista: '08:00', saidaPrevista: '16:00', toleranciaMinutos: 5 };
const entrada = ['ENTRADA', '08:00'];
const saida = ['SAIDA', '16:00'];

function ambiente(batidas: string[][], opcoes: {
  jornada?: Partial<typeof modelo> | null;
  ajuste?: number;
  estorno?: boolean;
  classificacao?: 'FALTA' | 'FOLGA';
  atestados?: Array<[string | null, string | null]>;
  pausa?: boolean;
} = {}) {
  const registros = batidas.map(([tipo, hora]) => ({ tipo, dataOperacional: new Date(data), registradoEm: dia(hora) }));
  const dias = [{ ...modelo, ...opcoes.jornada, ...(opcoes.pausa && {
    modalidadeIntervalo: 'HORARIO_PLANEJADO', intervaloInicio: '12:00', intervaloFim: '13:00',
  }) }];
  const tabela = (itens: object[]) => ({ findMany: jest.fn().mockResolvedValue(itens.map(item => ({ usuarioId: 7, ...item }))) });
  const escala = opcoes.jornada === null ? [] : [{ vigenciaInicio: new Date(data), vigenciaFim: null, dias }];
  const db = {
    usuario: { findMany: async () => [{ id: 7, nome: 'Teste', areas: [] }], findFirst: async () => ({ id: 7 }) },
    vinculoPonto: tabela([{ admissao: new Date(data), encerramento: new Date(data), versao: 1 }]),
    pedidoFolga: tabela(opcoes.estorno ? [{ data: new Date(data), situacao: 'CANCELADA', estornoId: 42 }] : []),
    registroPonto: tabela(registros),
    escalaTrabalho: tabela(opcoes.pausa ? [] : escala),
    atribuicaoJornada: tabela(opcoes.pausa ? escala : []),
    jornadaExcecao: tabela([]),
    atestado: tabela((opcoes.atestados ?? []).map(([horaInicio, horaFim]) => ({
      inicio: new Date(data), fim: new Date(data), horaInicio, horaFim,
    }))),
    classificacaoAusencia: tabela(opcoes.classificacao ? [{ data: new Date(data), tipo: opcoes.classificacao }] : []),
    lancamentoBancoHoras: tabela(opcoes.ajuste ? [{ dataReferencia: new Date(data), minutosDelta: opcoes.ajuste }] : []),
  };
  return new EspelhoService(db as unknown as PrismaService);
}

async function conferir(service: EspelhoService, esperado: object) {
  const rh = await service.consultarRh(3, 7, '2026-11');
  const espelho = await service.consultar(3, 7, '2026-11');
  const resumo = await service.resumirRh(3, '2026-11');
  const calendario = await service.calendarioRh(3, '2026-11');
  for (const valor of [espelho.dias[2], espelho.semanas[1], espelho.totais, rh.totais, resumo.colaboradores[0], calendario.colaboradores[0].dias[2]]) {
    expect(valor).toMatchObject(esperado);
  }
  return espelho;
}

describe('B2 · dia, semana, mês e RH', () => {
  beforeEach(() => { jest.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-11-10T12:00:00Z')); });
  afterEach(() => jest.restoreAllMocks());

  it('soma os saldos diários com a tolerância já aplicada', async () => {
    await conferir(ambiente([entrada, ['SAIDA', '15:56']]), {
      minutosPrevistos: 480, minutosRealizados: 476, saldoOperacionalMinutos: 0,
    });
  });

  it('aplica um ajuste manual uma única vez e preserva as batidas', async () => {
    await conferir(ambiente([entrada, saida], { ajuste: 30 }), { minutosBancoHoras: 30, minutosRealizados: 480, saldoOperacionalMinutos: 30 });
  });

  it('não conta duas vezes o tempo trabalhado durante o atestado e desconta a pausa planejada', async () => {
    await conferir(ambiente([entrada, ['SAIDA', '10:00']], {
      pausa: true, atestados: [['08:00', '12:00'], ['11:00', '14:00']],
    }), { minutosPrevistos: 420, minutosRealizados: 120, minutosAbonados: 180, saldoOperacionalMinutos: -120 });
  });

  it('preserva o realizado e o ajuste quando ainda falta a saída', async () => {
    const espelho = await conferir(ambiente([entrada, ['PAUSA', '11:00'], ['RETORNO', '12:00']], { ajuste: 30 }), {
      minutosRealizados: 180, minutosBancoHoras: 30, saldoOperacionalMinutos: null,
    });
    expect(espelho.totais.diasPendentes).toBe(1);
    expect(espelho.semanas[1].pendente).toBe(true);
  });

  it.each([[saida], [entrada, ['PAUSA', '12:00'], saida], [entrada, ['ENTRADA', '09:00'], saida]])(
    'não fecha uma sequência incompleta a partir de %j', async (...batidas) => {
      const espelho = await conferir(ambiente(batidas), { saldoOperacionalMinutos: null });
      expect(espelho.totais.diasPendentes).toBe(1);
    },
  );

  it('sem jornada, mantém os minutos reais e o ajuste, sem transformar tudo em crédito', async () => {
    await conferir(ambiente([entrada, saida], { jornada: null, ajuste: 45 }), {
      minutosPrevistos: null, minutosRealizados: 480, minutosBancoHoras: 45, saldoOperacionalMinutos: null,
    });
  });

  it('exclui previsão e ajustes futuros dos totais apurados, sem apagar o lançamento na data', async () => {
    jest.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-11-02T15:00:00Z'));
    const espelho = await ambiente([], { ajuste: 40, atestados: [[null, null]] }).consultar(3, 7, '2026-11');
    expect(espelho.dias[2]).toMatchObject({ minutosPrevistos: 480, minutosBancoHoras: 40, saldoOperacionalMinutos: null });
    for (const valor of [espelho.semanas[1], espelho.totais]) {
      expect(valor).toMatchObject({ minutosBancoHoras: 0, minutosAbonados: 0, saldoOperacionalMinutos: null });
    }
  });

  it('distingue dia sem batidas, falta confirmada, folga e atestado integral', async () => {
    const semRegistro = await conferir(ambiente([]), {
      minutosPrevistos: 480, minutosRealizados: 0, saldoOperacionalMinutos: -480,
    });
    expect(semRegistro.dias[2]).toMatchObject({ pendente: false, classificacao: null });
    expect(semRegistro.semanas[1]).toMatchObject({ pendente: false, diasPendentes: 0 });
    expect(semRegistro.totais.diasPendentes).toBe(0);
    await conferir(ambiente([], { classificacao: 'FALTA' }), { minutosPrevistos: 480, saldoOperacionalMinutos: -480 });
    await conferir(ambiente([], { classificacao: 'FOLGA', atestados: [[null, null]] }), {
      minutosPrevistos: 0, minutosAbonados: 0, saldoOperacionalMinutos: 0,
    });
    await conferir(ambiente([], { atestados: [[null, null]] }), {
      minutosPrevistos: 480, minutosAbonados: 480, saldoOperacionalMinutos: 0,
    });
  });

  it('não perde ajuste pequeno por tolerância e não desconta a carga de uma folga', async () => {
    await conferir(ambiente([entrada, ['SAIDA', '15:56']], { ajuste: 3 }), { saldoOperacionalMinutos: 3 });
    await conferir(ambiente([entrada, ['SAIDA', '10:00']], { classificacao: 'FOLGA', ajuste: -30 }), {
      minutosPrevistos: 0, minutosRealizados: 120, minutosBancoHoras: -30, saldoOperacionalMinutos: 90,
    });
  });

  it('lança a diferença na data da entrada somente ao encerrar o turno noturno', async () => {
    jest.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-11-04T03:30:00Z'));
    const service = ambiente([], { jornada: { entradaPrevista: '17:45', saidaPrevista: '01:00' } });
    const antes = await service.consultar(3, 7, '2026-11');
    expect(antes.dias[2]).toMatchObject({ aguardandoJornada: true, pendente: false, saldoOperacionalMinutos: null });
    jest.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-11-04T04:00:00Z'));
    const depois = await service.consultar(3, 7, '2026-11');
    expect(depois.dias[2]).toMatchObject({ classificacao: null, pendente: false, saldoOperacionalMinutos: -435 });
  });

  it('inclui o saldo do dia no fim da escala local e mantém a semana aberta', async () => {
    const service = ambiente([]);
    jest.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-11-03T18:59:59Z'));
    const antes = await service.consultar(3, 7, '2026-11');
    expect(antes.dias[2]).toMatchObject({ aguardandoJornada: true, saldoOperacionalMinutos: null });
    expect(antes.totais.minutosPrevistos).toBeNull();
    jest.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-11-03T19:00:00Z'));
    const depois = await service.consultar(3, 7, '2026-11');
    expect(depois.dias[2]).toMatchObject({ aguardandoJornada: false, classificacao: null, saldoOperacionalMinutos: -480 });
    expect(depois.totais).toMatchObject({ minutosPrevistos: 480, saldoOperacionalMinutos: -480, diasPendentes: 0 });
    expect(depois.semanas[1]).toMatchObject({ pendente: true, minutosPrevistos: 480, saldoOperacionalMinutos: null });
  });

  it('mantém os ajustes antigos de folga sem escala fora do crédito disponível', async () => {
    const service = ambiente([], { jornada: null, classificacao: 'FOLGA', ajuste: 405 });
    const rh = await service.consultarRh(3, 7, '2026-11');
    expect(rh.acumulado).toMatchObject({ diasSemReferencia: 1, saldoMinutos: null });
    expect(rh.dias[2]).toMatchObject({ minutosPrevistos: null, saldoOperacionalMinutos: null });
  });

  it('preserva a folga comum e ajustes após estorno e remoção da única jornada do dia', async () => {
    const service = ambiente([], { jornada: null, classificacao: 'FOLGA', ajuste: 45, estorno: true });
    const rh = await service.consultarRh(3, 7, '2026-11');
    expect(rh.acumulado).toMatchObject({ diasSemReferencia: 0, saldoMinutos: 45 });
    expect(rh.dias[2]).toMatchObject({ minutosPrevistos: 0, saldoOperacionalMinutos: 45 });
  });

  it('preserva até os minutos trabalhados dentro da tolerância em folga', async () => {
    await conferir(ambiente([entrada, ['SAIDA', '08:03']], { classificacao: 'FOLGA' }), {
      minutosPrevistos: 0, minutosRealizados: 3, saldoOperacionalMinutos: 3,
    });
  });
});
