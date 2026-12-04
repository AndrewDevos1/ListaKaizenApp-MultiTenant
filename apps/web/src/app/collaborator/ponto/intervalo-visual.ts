/** Contagem informativa por instante absoluto, nunca autoridade da batida. */
export function calcularIntervaloVisual(registradoEm: string, minutos: number | null | undefined, agora: number) {
  const inicio = Date.parse(registradoEm);
  if (!Number.isFinite(inicio) || !Number.isFinite(agora) || typeof minutos !== 'number'
    || !Number.isInteger(minutos) || minutos <= 0 || minutos >= 1440) return null;
  const retornoPrevisto = inicio + minutos * 60_000;
  const segundosRestantes = Math.min(minutos * 60, Math.max(0, Math.ceil((retornoPrevisto - agora) / 1000)));
  return { retornoPrevisto, segundosRestantes, minutosPrevistos: minutos };
}

export function formatarContagemIntervalo(segundos: number) {
  return `${String(Math.floor(segundos / 60)).padStart(2, '0')}:${String(segundos % 60).padStart(2, '0')}`;
}
