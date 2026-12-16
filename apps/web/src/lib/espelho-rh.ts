export type VinculoPonto = { admissao: string; encerramento: string | null; versao: number };
export type AcumuladoPonto = {
  inicio: string;
  fim: string | null;
  saldoMinutos: number | null;
  minutosPositivos: number;
  minutosNegativos: number;
  minutosAjustes: number;
  diasApurados: number;
  diasPendentes: number;
  primeiraPendencia: string | null;
  diasSemReferencia: number;
  primeiroSemReferencia: string | null;
};

type Totais = { minutosRealizados: number; minutosPrevistos: number | null; saldoOperacionalMinutos: number | null; diasPendentes: number };
export type EspelhoIndividual = {
  usuarioId: number;
  competencia: string;
  vinculo: VinculoPonto | null;
  totais: Totais;
  acumulado?: AcumuladoPonto | null;
  dias?: { data: string; pendente: boolean; fonteJornada?: { tipo: string; modeloId?: number; versao?: number } | null }[];
};
type Resumo = Totais & { usuarioId: number; nome: string; pendente: boolean };
type Resposta<T> = { data: T };
type Get = <T>(url: string) => Promise<Resposta<T>>;

export async function consultarEspelhoRh(get: Get, competencia: string, usuarioId?: number) {
  try {
    const espelho = usuarioId ? await get<EspelhoIndividual>(`/v1/admin/espelho-ponto?competencia=${competencia}&usuarioId=${usuarioId}`) : undefined;
    const resumo = await get<{ colaboradores: Resumo[] }>(`/v1/admin/espelho-ponto/resumo?competencia=${competencia}`);
    return { espelho: espelho?.data, resumo: resumo.data.colaboradores };
  } catch {
    return { espelho: undefined, resumo: [], erro: 'Não foi possível consultar o espelho do período.' };
  }
}
