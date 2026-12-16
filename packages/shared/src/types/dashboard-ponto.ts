export type SituacaoTurno = 'TRABALHANDO' | 'INTERVALO' | 'ATRASADO' | 'AGUARDANDO' | 'ENCERRADO' | 'PENDENTE';

export type AlertaTurno = 'INCONSISTENCIA' | 'ATRASO' | 'EXCESSO' | 'RETORNO_PROXIMO' |
  'PAUSA_NAO_INICIADA' | 'APOS_TURNO' | 'SAIDA_A_CONFERIR' | 'SEM_ESCALA';

// Instantes absolutos em milissegundos. A data operacional é a da entrada.
export type PessoaTurno = {
  usuarioId: number;
  nome: string;
  data: string;
  inicio: number | null;
  fim: number | null;
  entrada: number | null;
  toleranciaMinutos: number;
  entradaTardia: boolean;
  situacao: SituacaoTurno;
  desde: number | null;
  pausa: null | { inicio: number; retorno: number | null; limite: number | null };
  alerta: AlertaTurno | null;
};

export type DashboardPonto = {
  restauranteId: number;
  agora: number;
  fuso: string;
  pessoas: PessoaTurno[];
};
