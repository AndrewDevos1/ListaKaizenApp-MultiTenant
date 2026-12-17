import type { TipoPonto } from '@prisma/client';

export function duracaoTurno(batidas: { tipo: TipoPonto; instante: number }[], agora: number) {
  let trabalho: number | null = null;
  let pausa: number | null = null;
  let trabalhadoMs = 0;
  let pausaRealMs = 0;
  let anterior: TipoPonto | null = null;
  let instanteAnterior = -Infinity;
  for (const batida of batidas) {
    const valido = anterior === null ? batida.tipo === 'ENTRADA'
      : anterior === 'ENTRADA' || anterior === 'RETORNO' ? batida.tipo === 'PAUSA' || batida.tipo === 'SAIDA'
        : anterior === 'PAUSA' && batida.tipo === 'RETORNO';
    if (!valido || batida.instante < instanteAnterior || batida.instante > agora) return { trabalhadoMs: null, pausaRealMs: null };
    if (batida.tipo === 'ENTRADA' || batida.tipo === 'RETORNO') trabalho = batida.instante;
    if (batida.tipo === 'PAUSA' || batida.tipo === 'SAIDA') {
      if (trabalho !== null) trabalhadoMs += batida.instante - trabalho;
      trabalho = null;
    }
    if (batida.tipo === 'PAUSA') pausa = batida.instante;
    if (batida.tipo === 'RETORNO' && pausa !== null) {
      pausaRealMs += batida.instante - pausa;
      pausa = null;
    }
    anterior = batida.tipo;
    instanteAnterior = batida.instante;
  }
  // Tempo aberto é parcial, nunca um lançamento concluído no espelho.
  if (trabalho !== null) trabalhadoMs += Math.max(0, agora - trabalho);
  if (pausa !== null) pausaRealMs += Math.max(0, agora - pausa);
  return {
    trabalhadoMs: batidas.length ? trabalhadoMs : null,
    pausaRealMs: batidas.some(b => b.tipo === 'PAUSA') ? pausaRealMs : null,
  };
}
