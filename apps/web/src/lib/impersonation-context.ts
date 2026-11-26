export function resolveRestauranteId(query: string | null, stored: string | null): number | null {
  const value = query ?? stored;
  if (!value || !/^\d+$/.test(value)) return null;
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

export function storeEffectiveTenant(storage: Pick<Storage, 'setItem' | 'removeItem'>, restauranteId: number | null) {
  if (restauranteId) storage.setItem('restauranteId', String(restauranteId));
  else storage.removeItem('restauranteId');
}
