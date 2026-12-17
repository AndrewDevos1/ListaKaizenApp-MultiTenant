import { duracaoTurno } from './duracao-turno';

const m = 60_000;
test('trabalho líquido e pausa efetiva com saída após meia-noite', () => {
  const batidas = [
    { tipo: 'ENTRADA' as const, instante: 23 * 60 * m },
    { tipo: 'PAUSA' as const, instante: 24 * 60 * m },
    { tipo: 'RETORNO' as const, instante: (24 * 60 + 30) * m },
    { tipo: 'SAIDA' as const, instante: 26 * 60 * m },
  ];
  expect(duracaoTurno(batidas, 27 * 60 * m)).toEqual({ trabalhadoMs: 150 * m, pausaRealMs: 30 * m });
  expect(duracaoTurno(batidas.slice(0, 2), (24 * 60 + 20) * m)).toEqual({ trabalhadoMs: 60 * m, pausaRealMs: 20 * m });
  expect(duracaoTurno([], 27 * 60 * m)).toEqual({ trabalhadoMs: null, pausaRealMs: null });
  expect(duracaoTurno([batidas[1]], 27 * 60 * m)).toEqual({ trabalhadoMs: null, pausaRealMs: null });
  expect(duracaoTurno([batidas[0], batidas[2]], 27 * 60 * m)).toEqual({ trabalhadoMs: null, pausaRealMs: null });
  expect(duracaoTurno([batidas[0], { ...batidas[1], instante: batidas[0].instante - 1 }], 27 * 60 * m))
    .toEqual({ trabalhadoMs: null, pausaRealMs: null });
});
