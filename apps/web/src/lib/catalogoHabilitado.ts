export type FlagsTenant = { moduloCatalogoFornecedor?: boolean } | null | undefined;

// SUPER_ADMIN: vale a flag do tenant selecionado; flag desconhecida => false (falha segura).
export function catalogoHabilitado(
  user: { role?: string; modulos?: { moduloCatalogoFornecedor?: boolean } | null } | null | undefined,
  flagsDoTenant: FlagsTenant,
): boolean {
  if (!user) return false;
  if (user.role === 'SUPER_ADMIN') return flagsDoTenant?.moduloCatalogoFornecedor === true;
  return user.modulos?.moduloCatalogoFornecedor === true;
}
