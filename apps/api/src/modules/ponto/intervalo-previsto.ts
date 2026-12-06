type JornadaComIntervalo = {
  trabalha: boolean;
  entradaPrevista?: string | null;
  saidaPrevista?: string | null;
  intervaloInicio?: string | null;
  intervaloFim?: string | null;
  modalidadeIntervalo?: 'SEM_INTERVALO' | 'HORARIO_PLANEJADO' | 'DURACAO_FLEXIVEL' | null;
  intervaloMinimoMinutos?: number | null;
  intervaloReferenciaMinutos?: number | null;
  intervaloMaximoMinutos?: number | null;
};

function minutosDoDia(hora?: string | null): number | null {
  if (typeof hora !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(hora)) return null;
  const [h, m] = hora.split(':').map(Number);
  return h * 60 + m;
}

/** Previsão informativa; não altera a apuração oficial nem resolve vigências. */
export function calcularIntervaloPrevistoMinutos(jornada?: JornadaComIntervalo | null): number | null {
  if (!jornada?.trabalha || jornada.modalidadeIntervalo === 'SEM_INTERVALO') return null;
  if (jornada.modalidadeIntervalo === 'DURACAO_FLEXIVEL') return jornada.intervaloReferenciaMinutos && jornada.intervaloReferenciaMinutos > 0 ? jornada.intervaloReferenciaMinutos : null;
  const entrada = minutosDoDia(jornada.entradaPrevista);
  const saida = minutosDoDia(jornada.saidaPrevista);
  const inicio = minutosDoDia(jornada.intervaloInicio);
  const fim = minutosDoDia(jornada.intervaloFim);
  if (entrada === null || saida === null || inicio === null || fim === null) return null;
  const deslocamento = (hora: number) => (hora - entrada + 1440) % 1440;
  const carga = deslocamento(saida);
  const pausaInicio = deslocamento(inicio);
  const pausaFim = deslocamento(fim);
  return carga > 0 && pausaFim > pausaInicio && pausaFim <= carga ? pausaFim - pausaInicio : null;
}
