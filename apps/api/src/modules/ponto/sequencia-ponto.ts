import { TipoPonto } from '@prisma/client';

export const proximoTipos: Record<TipoPonto | 'INICIAL', TipoPonto[]> = {
  INICIAL: [TipoPonto.ENTRADA],
  ENTRADA: [TipoPonto.PAUSA, TipoPonto.SAIDA],
  PAUSA: [TipoPonto.RETORNO],
  RETORNO: [TipoPonto.SAIDA],
  SAIDA: [],
};
