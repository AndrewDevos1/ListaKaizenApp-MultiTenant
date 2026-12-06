import { calcularIntervaloPrevistoMinutos as calcular } from './intervalo-previsto';

const dia = { trabalha: true, entradaPrevista: '08:00', saidaPrevista: '17:00', intervaloInicio: '12:00', intervaloFim: '12:30' };

describe('intervalo previsto (informativo)', () => {
  it.each([['12:15', 15], ['12:30', 30], ['13:00', 60]] as const)('usa a duração configurada %s', (fim, minutos) => {
    expect(calcular({ ...dia, intervaloFim: fim })).toBe(minutos);
  });

  it('resolve pausa atravessando meia-noite dentro da jornada noturna', () => {
    expect(calcular({ ...dia, entradaPrevista: '18:00', saidaPrevista: '02:00', intervaloInicio: '23:50', intervaloFim: '00:20' })).toBe(30);
  });

  it('usa a referência explícita do intervalo flexível', () => {
    expect(calcular({ trabalha: true, modalidadeIntervalo: 'DURACAO_FLEXIVEL', intervaloMinimoMinutos: 30, intervaloReferenciaMinutos: 45, intervaloMaximoMinutos: 60 })).toBe(45);
  });

  it('não inventa duração para modalidade sem intervalo', () => {
    expect(calcular({ ...dia, modalidadeIntervalo: 'SEM_INTERVALO' })).toBeNull();
  });

  it('não inventa duração sem jornada, folga, intervalo parcial, inválido, zero ou fora do turno', () => {
    const casos = [null, { ...dia, trabalha: false }, { ...dia, intervaloFim: null }, { ...dia, intervaloFim: '25:00' }, { ...dia, intervaloFim: '12:00' }, { ...dia, intervaloInicio: '16:30', intervaloFim: '17:30' }, { ...dia, intervaloInicio: '07:00', intervaloFim: '08:00' }, { ...dia, saidaPrevista: '08:00' }];
    for (const caso of casos) expect(calcular(caso)).toBeNull();
  });
});
