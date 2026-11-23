export type MedicaoNormalizada = { value: number | null | undefined; error?: string };

export function normalizarMedicao(valor: unknown): MedicaoNormalizada {
  if (valor === undefined) return { value: undefined };
  if (valor === null) return { value: null };
  if (typeof valor === 'number') return Number.isFinite(valor) ? { value: valor } : { value: null, error: 'Medição inválida' };
  if (typeof valor !== 'string') return { value: null, error: 'Medição inválida' };
  if (valor.trim() === '') return { value: null };
  const numero = Number(valor);
  return Number.isFinite(numero) ? { value: numero } : { value: null, error: 'Medição inválida' };
}
