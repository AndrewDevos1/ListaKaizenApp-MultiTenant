import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { calcularPreviaJornada, formatarDuracao, type CamposJornada } from './previa-jornada';

const noite: CamposJornada = {
  entrada: '17:45', saida: '01:00', dias: 5, modalidadeIntervalo: 'SEM_INTERVALO',
  intervaloInicio: '23:45', intervaloFim: '00:15',
  intervaloMinimo: '15', intervaloReferencia: '30', intervaloMaximo: '45',
};
const planejado = { ...noite, modalidadeIntervalo: 'HORARIO_PLANEJADO' } as const;
const flexivel = { ...noite, modalidadeIntervalo: 'DURACAO_FLEXIVEL' } as const;

function verificar(campos: CamposJornada, total: string, desconto = 0) {
  const previa = calcularPreviaJornada(campos);
  assert.ok('semanal' in previa);
  assert.equal(formatarDuracao(previa.semanal), total);
  assert.equal(previa.pausa, desconto);
  assert.equal(previa.diaria, previa.bruta - desconto);
  assert.equal(previa.estimativa, campos.modalidadeIntervalo === 'DURACAO_FLEXIVEL');
}

test('varia dias, mantém o turno de domingo na data de entrada e acumula mais de 24h', () => {
  verificar(noite, '36h15');
  verificar({ ...noite, dias: 4 }, '29h00');
  verificar({ ...noite, dias: 6 }, '43h30');
  verificar({ ...noite, dias: 1 }, '7h15');
  verificar({ ...noite, dias: 7, entrada: '18:00', saida: '02:00' }, '56h00');
});

test('desconta uma única pausa diurna, na virada ou após meia-noite', () => {
  verificar(planejado, '33h45', 30);
  verificar({ ...planejado, intervaloInicio: '00:15', intervaloFim: '00:45' }, '33h45', 30);
  verificar({ ...planejado, entrada: '08:00', saida: '17:00', intervaloInicio: '12:00', intervaloFim: '13:00' }, '40h00', 60);
});

test('somente a modalidade visível altera a estimativa', () => {
  verificar({ ...flexivel, intervaloInicio: '' }, '33h45', 30);
  verificar({ ...planejado, intervaloReferencia: '' }, '33h45', 30);
  verificar({ ...noite, intervaloInicio: '', intervaloMinimo: '' }, '36h15');
});

test('remove totais quando faltam dias ou os horários e intervalos são inválidos', () => {
  assert.deepEqual(calcularPreviaJornada({ ...noite, dias: 0 }), { motivo: 'Selecione pelo menos um dia' });
  for (const campos of [
    { ...noite, entrada: '' }, { ...noite, saida: '24:00' }, { ...noite, saida: noite.entrada },
    { ...planejado, intervaloInicio: '' }, { ...planejado, intervaloFim: '02:30' },
    { ...planejado, intervaloInicio: '00:45' }, { ...planejado, intervaloInicio: '00:15' },
    { ...planejado, intervaloInicio: '17:45', intervaloFim: '01:00' },
    { ...flexivel, intervaloReferencia: '' }, { ...flexivel, intervaloMinimo: '0' },
    { ...flexivel, intervaloReferencia: '14' }, { ...flexivel, intervaloMaximo: '29' },
    { ...flexivel, intervaloReferencia: '23.5' }, { ...flexivel, intervaloMaximo: '436' },
    { ...flexivel, intervaloReferencia: '435', intervaloMaximo: '435' },
  ]) {
    const resultado = calcularPreviaJornada(campos);
    assert.ok('motivo' in resultado && !('semanal' in resultado), JSON.stringify(campos));
  }
});
