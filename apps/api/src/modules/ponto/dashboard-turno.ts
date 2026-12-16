import type { TipoPonto } from '@prisma/client';
import { proximoTipos } from './sequencia-ponto';
import type { PessoaTurno } from 'shared';

const MIN = 60_000;
export type DadosTurno = Pick<PessoaTurno, 'usuarioId' | 'nome' | 'data' | 'inicio' | 'fim' | 'toleranciaMinutos'> & {
  batidas: { tipo: TipoPonto; instante: number }[];
  inconsistente: boolean;
  intervalo: null | { inicio: number | null; fim: number | null; referencia: number; maximo: number | null };
};

export function classificarTurno(dados: DadosTurno, agora: number): PessoaTurno | null {
  const { batidas, inconsistente, intervalo, ...turno } = dados;
  const { inicio, fim, toleranciaMinutos } = turno;
  const ultima = batidas.at(-1);
  if (!ultima && inicio === null && !inconsistente) return null;
  const entrada = batidas.find(b => b.tipo === 'ENTRADA')?.instante ?? null;
  const limiteEntrada = inicio === null ? null : inicio + toleranciaMinutos * MIN;
  const base = { ...turno, entrada, desde: ultima?.instante ?? null, pausa: null,
    entradaTardia: entrada !== null && limiteEntrada !== null && entrada > limiteEntrada };
  const invalida = batidas.some((batida, i) =>
    !proximoTipos[batidas[i - 1]?.tipo ?? 'INICIAL'].includes(batida.tipo));
  if (inconsistente || invalida || (ultima && ultima.instante > agora)) {
    return { ...base, situacao: 'PENDENTE', alerta: 'INCONSISTENCIA' };
  }
  if (!ultima) {
    const atraso = limiteEntrada !== null && agora > limiteEntrada;
    return atraso
      ? { ...base, desde: limiteEntrada, situacao: 'ATRASADO', alerta: 'ATRASO' }
      : { ...base, situacao: 'AGUARDANDO', alerta: null };
  }
  const alerta = inicio === null ? 'SEM_ESCALA' : null;
  if (ultima.tipo === 'SAIDA') return { ...base, situacao: 'ENCERRADO', alerta };
  if (ultima.tipo === 'PAUSA') {
    const inicioPausa = ultima.instante;
    const retorno = intervalo ? intervalo.fim ?? inicioPausa + intervalo.referencia * MIN : null;
    const limite = intervalo?.fim ?? (intervalo?.maximo ? inicioPausa + intervalo.maximo * MIN : null);
    return { ...base, situacao: 'INTERVALO', pausa: { inicio: inicioPausa, retorno, limite },
      alerta: limite !== null && agora > limite ? 'EXCESSO'
        : retorno !== null && retorno >= agora && retorno - agora <= 2 * MIN ? 'RETORNO_PROXIMO' : alerta };
  }
  const semPausa = intervalo?.inicio != null && agora > intervalo.inicio && !batidas.some(b => b.tipo === 'PAUSA');
  return { ...base, situacao: 'TRABALHANDO',
    alerta: fim !== null && agora > fim ? (agora - fim >= 30 * MIN ? 'SAIDA_A_CONFERIR' : 'APOS_TURNO')
      : semPausa ? 'PAUSA_NAO_INICIADA' : alerta };
}

export function escolherTurno(anterior: PessoaTurno | null, atual: PessoaTurno | null,
  agora: number, meiaNoite: number): PessoaTurno | null {
  if (!anterior) return atual;
  const emAberto = anterior.entrada !== null && anterior.situacao !== 'ENCERRADO';
  if (emAberto && atual && (atual.entrada !== null || atual.situacao === 'PENDENTE')) {
    // Uma correção isolada no dia civil seguinte não comprova o encerramento do turno anterior.
    const origem = atual.entrada === null ? anterior : atual;
    return { ...origem, situacao: 'PENDENTE', alerta: 'INCONSISTENCIA', pausa: null };
  }
  if (emAberto) return anterior;
  if (atual?.situacao === 'PENDENTE') return atual;
  if (atual?.desde != null || (atual?.inicio != null && agora >= atual.inicio)) return atual;
  // A saída depois da meia-noite continua no turno de origem até o próximo turno.
  if ((anterior.fim !== null && anterior.fim > agora) ||
    (anterior.desde !== null && anterior.desde >= meiaNoite)) return anterior;
  return atual;
}
