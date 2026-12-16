export type CamposJornada = {
  dias: number;
  entrada: string;
  saida: string;
  modalidadeIntervalo: 'SEM_INTERVALO' | 'HORARIO_PLANEJADO' | 'DURACAO_FLEXIVEL';
  intervaloInicio: string;
  intervaloFim: string;
  intervaloMinimo: string;
  intervaloReferencia: string;
  intervaloMaximo: string;
};

type Previa = { motivo: string } | {
  bruta: number;
  pausa: number;
  diaria: number;
  semanal: number;
  estimativa: boolean;
};

export function formatarDuracao(minutos: number) {
  return Math.floor(minutos / 60) + 'h' + String(minutos % 60).padStart(2, '0');
}

const horario = (valor: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(valor);

export function minutosEntre(entrada: string, saida: string) {
  if (!horario(entrada) || !horario(saida)) return 0;
  const [he, me] = entrada.split(':').map(Number);
  const [hs, ms] = saida.split(':').map(Number);
  return (hs * 60 + ms - he * 60 - me + 1_440) % 1_440;
}

export function calcularPreviaJornada(campos: CamposJornada): Previa {
  const { dias, entrada, saida, modalidadeIntervalo, intervaloInicio, intervaloFim } = campos;
  if (!dias) return { motivo: 'Selecione pelo menos um dia' };
  const bruta = minutosEntre(entrada, saida);
  if (!bruta) return { motivo: 'Informe horários válidos e diferentes para entrada e saída.' };

  let pausa = 0;
  const estimativa = modalidadeIntervalo === 'DURACAO_FLEXIVEL';
  if (modalidadeIntervalo === 'HORARIO_PLANEJADO') {
    if (!horario(intervaloInicio) || !horario(intervaloFim)) return { motivo: 'Informe o início e o fim do intervalo.' };
    // Ambos os horários são relativos à entrada, inclusive se a pausa atravessa a meia-noite.
    const inicio = minutosEntre(entrada, intervaloInicio);
    const fim = minutosEntre(entrada, intervaloFim);
    pausa = fim - inicio;
    if (pausa <= 0 || fim > bruta || pausa >= bruta) return { motivo: 'Escolha uma pausa dentro do turno e menor que a jornada.' };
  } else if (estimativa) {
    const valores = [campos.intervaloMinimo, campos.intervaloReferencia, campos.intervaloMaximo].map(Number);
    const [minimo, referencia, maximo] = valores;
    if (valores.some(v => !Number.isInteger(v) || v < 1) || minimo > referencia || referencia > maximo) {
      return { motivo: 'Informe minutos inteiros positivos em ordem de mínimo, referência e máximo.' };
    }
    if (referencia >= bruta || maximo > bruta) return { motivo: 'A referência deve ser menor que o turno e o máximo deve caber nele.' };
    pausa = referencia;
  }
  const diaria = bruta - pausa;
  return { bruta, pausa, diaria, semanal: diaria * dias, estimativa };
}
