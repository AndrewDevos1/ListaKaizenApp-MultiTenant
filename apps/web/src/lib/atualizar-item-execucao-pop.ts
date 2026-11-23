import { normalizarMedicao } from './normalizar-medicao';

type Item = { concluido: boolean; medicao?: number | null; unidade?: string | null; desvio?: string | null; acaoCorretiva?: string | null };
type Patch = Omit<Partial<Item>, 'medicao'> & { medicao?: string };

export function montarAtualizacaoItemExecucaoPop(item: Item, patch: Patch) {
  const medicao = patch.medicao === undefined ? undefined : normalizarMedicao(patch.medicao);
  if (medicao?.error) throw new Error(medicao.error);
  return {
    concluido: patch.concluido ?? item.concluido,
    ...(medicao ? { medicao: medicao.value } : {}),
    unidade: patch.unidade ?? item.unidade,
    desvio: patch.desvio ?? item.desvio,
    acaoCorretiva: patch.acaoCorretiva ?? item.acaoCorretiva,
  };
}
