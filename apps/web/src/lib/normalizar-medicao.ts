export type MedicaoNormalizada = { value: number | null; error?: string };

export function normalizarMedicao(valor: unknown): MedicaoNormalizada {
  if (typeof valor === 'string' && valor.trim() === '') return { value: null };
  const numero = typeof valor === 'number' ? valor : Number(valor);
  return Number.isFinite(numero) ? { value: numero } : { value: null, error: 'Medição inválida' };
}
