import { normalizarMedicao } from './normalizar-medicao';

type Item = { concluido: boolean; medicao?: number | null; unidade?: string | null; desvio?: string | null; acaoCorretiva?: string | null };
type Patch = Omit<Partial<Item>, 'medicao'> & { medicao?: string };
type AtualizacaoPreparada = { payload: Omit<Partial<Item>, 'medicao'> & { medicao?: number | null } } | { error: string };

export function montarAtualizacaoItemExecucaoPop(item: Item, patch: Patch): AtualizacaoPreparada {
  const medicao = patch.medicao === undefined ? undefined : normalizarMedicao(patch.medicao);
  if (medicao?.error) return { error: medicao.error };
  return { payload: {
    concluido: patch.concluido ?? item.concluido,
    ...(medicao ? { medicao: medicao.value } : {}),
    unidade: patch.unidade ?? item.unidade,
    desvio: patch.desvio ?? item.desvio,
    acaoCorretiva: patch.acaoCorretiva ?? item.acaoCorretiva,
  } };
}
