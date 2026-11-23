export type MedicaoNormalizada = { value: number | null | undefined; error?: string };

export function normalizarMedicao(valor: unknown): MedicaoNormalizada {
  if (valor === undefined || valor === null) return { value: undefined };
  if (typeof valor === 'string' && valor.trim() === '') return { value: null };
  const numero = typeof valor === 'number' ? valor : Number(valor);
  return Number.isFinite(numero) ? { value: numero } : { value: null, error: 'Medição inválida' };
}
