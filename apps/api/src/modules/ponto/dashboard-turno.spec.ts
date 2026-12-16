import { classificarTurno, escolherTurno, DadosTurno } from './dashboard-turno';

const min = 60000;
const zero = Date.parse('2026-12-14T03:00:00Z');
const h = (hora: number, minuto = 0) => zero + (hora * 60 + minuto) * min;
const inicio = h(17, 45);
const turno: DadosTurno = {
  usuarioId: 7, nome: 'Ana Luz', data: '2026-12-14', inicio, fim: h(25), toleranciaMinutos: 0,
  batidas: [], inconsistente: false, intervalo: null,
};
const entrada = { tipo: 'ENTRADA' as const, instante: inicio };
const pausa = { tipo: 'PAUSA' as const, instante: h(20, 7) };
const flexivel = { referencia: 30, maximo: 45, inicio: null, fim: null };
const ler = (dados: Partial<DadosTurno>, agora = h(20, 45)) => classificarTurno({ ...turno, ...dados }, agora)!;

test('o limite é inclusivo e a entrada tardia resolve o alerta sem apagar o atraso', () => {
  const dia = { toleranciaMinutos: 5 };
  expect(ler(dia, h(17, 50)).situacao).toBe('AGUARDANDO');
  expect(ler(dia, h(17, 50) + 1).alerta).toBe('ATRASO');
  expect(ler({ ...dia, batidas: [{ tipo: 'ENTRADA', instante: h(18) }] })).toMatchObject({
    situacao: 'TRABALHANDO', entradaTardia: true, alerta: null,
  });
});
test('pausa flexível usa referência para retorno e máximo estrito para excesso', () => {
  const dia = { intervalo: flexivel, batidas: [entrada, pausa] };
  expect(ler(dia, h(20, 35)).alerta).toBe('RETORNO_PROXIMO');
  expect(ler(dia)).toMatchObject({ situacao: 'INTERVALO', alerta: null,
    pausa: { inicio: h(20, 7), retorno: h(20, 37), limite: h(20, 52) } });
  expect(ler(dia, h(20, 52)).alerta).toBeNull();
  expect(ler(dia, h(20, 52) + 1)).toMatchObject({ situacao: 'INTERVALO', alerta: 'EXCESSO' });
  expect(ler({ ...dia, intervalo: null }).pausa).toEqual({ inicio: h(20, 7), retorno: null, limite: null });
});
test('pausa planejada usa o fim previsto mesmo quando iniciada depois', () => {
  const intervalo = { inicio: h(20), fim: h(20, 30), referencia: 30, maximo: 30 };
  expect(ler({ intervalo, batidas: [entrada] }).alerta).toBe('PAUSA_NAO_INICIADA');
  expect(ler({ intervalo, batidas: [entrada, pausa] })).toMatchObject({
    alerta: 'EXCESSO', pausa: { retorno: h(20, 30), limite: h(20, 30) },
  });
  expect(ler({ intervalo, batidas: [entrada, pausa, { tipo: 'RETORNO', instante: h(20, 42) }] }).alerta).toBeNull();
});
test('mantém o turno noturno e a saída na data da entrada sem contar a pessoa duas vezes', () => {
  const anterior = ler({ batidas: [entrada] }, h(24, 30));
  const proximo = ler({ inicio: h(41), fim: h(49), data: '2026-12-15' }, h(24, 30));
  expect(escolherTurno(anterior, proximo, h(24, 30), h(24))).toEqual(anterior);
  const fim = ler({ batidas: [entrada, { tipo: 'SAIDA', instante: h(24, 40) }] }, h(24, 41));
  expect(escolherTurno(fim, proximo, h(24, 41), h(24))?.situacao).toBe('ENCERRADO');
  expect(escolherTurno(fim, proximo, h(41), h(24))).toBe(proximo);
  expect(ler({ batidas: [entrada] }, h(25, 1)).alerta).toBe('APOS_TURNO');
  expect(ler({ batidas: [entrada] }, h(25, 30)).alerta).toBe('SAIDA_A_CONFERIR');
});
test('não presume atraso sem escala nem trabalho com batida inconsistente', () => {
  const livre = { inicio: null, fim: null };
  expect(ler(livre)).toBeNull();
  expect(ler({ ...livre, batidas: [entrada] }).alerta).toBe('SEM_ESCALA');
  expect(ler({ inconsistente: true, batidas: [pausa] })).toMatchObject({ situacao: 'PENDENTE', alerta: 'INCONSISTENCIA' });
});

test('uma correção após 00h em outra data operacional não deixa o turno como trabalhando', () => {
  const anterior = ler({ batidas: [entrada] }, h(24, 55));
  const correcao = ler({ data: '2026-12-15', inicio: null, fim: null, inconsistente: true,
    batidas: [{ tipo: 'SAIDA', instante: h(24, 45) }] }, h(24, 55));
  expect(escolherTurno(anterior, correcao, h(24, 55), h(24))).toMatchObject({
    data: '2026-12-14', situacao: 'PENDENTE', alerta: 'INCONSISTENCIA', inicio,
  });
});

test('uma segunda pausa após o retorno viola a sequência do registrador', () => {
  const retorno = { tipo: 'RETORNO' as const, instante: h(20, 40) };
  const pessoa = ler({ batidas: [entrada, pausa, retorno, { ...pausa, instante: h(20, 44) }] });
  expect(pessoa).toMatchObject({ situacao: 'PENDENTE', alerta: 'INCONSISTENCIA', pausa: null });
});
