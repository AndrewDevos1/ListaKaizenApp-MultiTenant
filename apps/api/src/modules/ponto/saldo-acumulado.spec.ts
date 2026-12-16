import { EspelhoService } from './espelho.service';
import { PrismaService } from '../../prisma/prisma.service';

const usuarioId = 7;
const restauranteId = 3;
const entrada = '08:00';
const saida = '16:00';
const admissao = '2026-09-30';
const encerramento = '2026-10-02';

function batidas(dia: string, fim?: string) {
  return [entrada, ...(fim ? [fim] : [])].map((hora, i) => ({
    usuarioId, tipo: i ? 'SAIDA' : 'ENTRADA', dataOperacional: new Date(dia),
    registradoEm: new Date(dia + 'T' + hora + ':00-03:00'),
  }));
}

function ambiente() {
  const tabela = (itens: object[]) => ({ findMany: jest.fn().mockResolvedValue(itens) });
  const db = {
    pedidoFolga: tabela([]),
    usuario: { findFirst: jest.fn().mockResolvedValue({ id: usuarioId }) },
    vinculoPonto: tabela([{ usuarioId, admissao: new Date(admissao), encerramento: new Date(encerramento), versao: 1 }]),
    escalaTrabalho: tabela([{
      usuarioId, vigenciaInicio: new Date('2026-09-01'), vigenciaFim: null,
      dias: [1, 2, 3, 4, 5].map(diaSemana => ({
        diaSemana, trabalha: true, entradaPrevista: entrada, saidaPrevista: saida, toleranciaMinutos: 5,
      })),
    }]),
    atribuicaoJornada: tabela([]), jornadaExcecao: tabela([]), classificacaoAusencia: tabela([]), atestado: tabela([]),
    registroPonto: tabela([
      ...batidas('2026-09-29', '18:00'), ...batidas(admissao, '18:00'),
      ...batidas('2026-10-01', '15:00'), ...batidas(encerramento, '15:56'), ...batidas('2026-10-05', '20:00'),
    ]),
    lancamentoBancoHoras: tabela([
      { usuarioId, dataReferencia: new Date(admissao), minutosDelta: -30 },
      { usuarioId, dataReferencia: new Date(encerramento), minutosDelta: 3 },
      { usuarioId, dataReferencia: new Date('2026-10-05'), minutosDelta: 300 },
    ]),
  };
  const service = new EspelhoService(db as unknown as PrismaService);
  const consultar = (mes = '2026-10') => service.consultarRh(restauranteId, usuarioId, mes);
  return { db, consultar, service };
}

describe('B3 · saldo acumulado desde a admissão', () => {
  beforeEach(() => { jest.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-12-16T15:00Z')); });
  afterEach(() => jest.restoreAllMocks());

  it('recorta o mês, preserva tolerância e separa a jornada dos ajustes sem duplicar a semana na virada', async () => {
    const { consultar } = ambiente();
    const setembro = await consultar('2026-09');
    expect(setembro).toMatchObject({ acumulado: {
      inicio: admissao, fim: admissao, diasApurados: 1, minutosPositivos: 120, minutosNegativos: 0, minutosAjustes: -30, saldoMinutos: 90,
    } });
    const outubro = await consultar();
    expect(outubro.totais.saldoOperacionalMinutos).toBe(-57);
    expect(outubro.dias).toHaveLength(31);
    expect(outubro.semanas[0].saldoOperacionalMinutos).toBe(33);
    expect(outubro).toMatchObject({ acumulado: {
      inicio: admissao, fim: encerramento, diasApurados: 3, diasPendentes: 0, diasSemReferencia: 0,
      minutosPositivos: 120, minutosNegativos: -60, minutosAjustes: -27, saldoMinutos: 33,
    } });
  });

  it('não desconta dias aprovados em espera e mantém os ajustes entre competências', async () => {
    const { db, consultar } = ambiente();
    db.registroPonto.findMany.mockResolvedValue([]);
    db.pedidoFolga.findMany.mockResolvedValue([admissao, '2026-10-01'].map(data => ({
      usuarioId, data: new Date(data), situacao: 'APROVADA',
    })));
    // O terceiro dia sem pedido continua devendo as oito horas previstas.
    const r = await consultar();
    expect(r.acumulado).toMatchObject({ minutosNegativos: -480, minutosAjustes: -27, saldoMinutos: -507 });
    expect(r.dias[0]).toMatchObject({ folga: 'APROVADA', minutosPrevistos: 480, saldoOperacionalMinutos: 0 });
    expect(r.semanas[0].saldoOperacionalMinutos).toBe(-507);
  });

  it('mantém o saldo após o encerramento sem carregar um mês por vez, nem ampliar o extrato mensal', async () => {
    const { db, consultar } = ambiente();
    const r = await consultar('2026-12');
    expect(r).toMatchObject({ acumulado: { fim: encerramento, saldoMinutos: 33 } });
    expect(r.totais.saldoOperacionalMinutos).toBeNull();
    expect(r.dias.every(d => d.batidas.length === 0)).toBe(true);
    for (const tabela of [db.vinculoPonto, db.registroPonto, db.lancamentoBancoHoras, db.escalaTrabalho]) {
      expect(tabela.findMany).toHaveBeenCalledTimes(1);
      expect(tabela.findMany).toHaveBeenCalledWith(expect.objectContaining({
        where: expect.objectContaining({ restauranteId, usuarioId }),
      }));
    }
    expect(db.registroPonto.findMany.mock.calls[0][0].where.dataOperacional.gte).toEqual(new Date(admissao));
  });

  it('mantém o espelho mensal e o histórico sem inventar uma admissão', async () => {
    const { db, consultar } = ambiente();
    db.vinculoPonto.findMany.mockResolvedValue([]);
    const r = await consultar();
    expect(r).toMatchObject({ acumulado: null });
    expect(r.dias[0].saldoOperacionalMinutos).toBe(-60);
  });

  it('não mostra dívida antes do vínculo nem inclui uma data futura', async () => {
    const { consultar } = ambiente();
    expect(await consultar('2026-08')).toMatchObject({ acumulado: { fim: null, saldoMinutos: null } });
    jest.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-10-01T23:00Z'));
    expect(await consultar('2026-12')).toMatchObject({ acumulado: { fim: '2026-10-01', saldoMinutos: 30 } });
  });

  it('mostra a parte apurada sem converter dias incompletos ou sem jornada em crédito', async () => {
    const { db, consultar } = ambiente();
    db.registroPonto.findMany.mockResolvedValue([...batidas(admissao, '18:00'), ...batidas('2026-10-01'), ...batidas(encerramento, '16:00')]);
    db.escalaTrabalho.findMany.mockResolvedValue([{
      usuarioId, vigenciaInicio: new Date(admissao), vigenciaFim: new Date('2026-10-01'),
      dias: [3, 4].map(diaSemana => ({ diaSemana, trabalha: true, entradaPrevista: entrada, saidaPrevista: saida })),
    }]);
    expect(await consultar()).toMatchObject({ acumulado: {
      diasApurados: 1, diasPendentes: 1, diasSemReferencia: 1, primeiraPendencia: '2026-10-01', primeiroSemReferencia: encerramento,
      minutosPositivos: 120, minutosNegativos: 0, minutosAjustes: -30, saldoMinutos: 90,
    } });
    db.escalaTrabalho.findMany.mockResolvedValue([]);
    expect(await consultar()).toMatchObject({ acumulado: { diasApurados: 0, saldoMinutos: null } });
  });

  it('distingue saldo zerado de período ainda sem apuração e inclui um turno fechado na semana atual', async () => {
    const { db, consultar } = ambiente();
    db.registroPonto.findMany.mockResolvedValue([]);
    db.lancamentoBancoHoras.findMany.mockResolvedValue([]);
    jest.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-09-30T18:59:59Z'));
    expect(await consultar('2026-09')).toMatchObject({ acumulado: { diasApurados: 0, saldoMinutos: null } });
    jest.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-09-30T19:00:00Z'));
    expect(await consultar('2026-09')).toMatchObject({ acumulado: { diasApurados: 1, saldoMinutos: -480 } });
    db.registroPonto.findMany.mockResolvedValue(batidas(admissao, '16:00'));
    const atualizado = await consultar('2026-09');
    expect(atualizado).toMatchObject({ acumulado: { diasApurados: 1, saldoMinutos: 0 } });
    expect(atualizado.semanas.at(-1)).toMatchObject({ pendente: true, saldoOperacionalMinutos: null });
  });

  it('mantém a consulta usada pelo lembrete restrita às semanas do mês', async () => {
    const { service, db } = ambiente();
    const r = await service.consultar(restauranteId, usuarioId, '2026-12');
    expect(r).not.toHaveProperty('acumulado');
    expect(db.registroPonto.findMany.mock.calls[0][0].where.dataOperacional.gte).toEqual(new Date('2026-11-30'));
  });
});
