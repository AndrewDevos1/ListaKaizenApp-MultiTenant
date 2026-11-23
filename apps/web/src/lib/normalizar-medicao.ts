export function normalizarMedicao(valor: unknown): number | undefined {
  if (typeof valor !== 'string' || valor.trim() === '') return undefined;
  const numero = Number(valor);
  return Number.isFinite(numero) ? numero : undefined;
}
