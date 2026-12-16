export function resolveRestauranteId(query: string | null, stored: string | null): number | null {
  const value = query ?? stored;
  if (!value || !/^\d+$/.test(value)) return null;
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

// Estas telas consultam os dados do restaurante pela seleção da sessão em /v1/admin.
// Telas globais ou que exigem seleção explícita na URL não devem herdar o último nome.
const adminComSelecaoDaSessao = new Set([
  'atestados', 'ausencias', 'calendario-equipe', 'checklists', 'convites', 'cotacoes',
  'entregas-epi', 'fornecedores', 'listas-rapidas', 'ponto', 'pops', 'prontuarios',
  'submissoes', 'usuarios',
]);

export function resolveSidebarRestauranteId(pathname: string, query: string | null, stored: string | null): number | null {
  const [, area, pagina] = pathname.split('/', 3);
  const usaSessao = area === 'admin' && adminComSelecaoDaSessao.has(pagina);
  return resolveRestauranteId(query, usaSessao ? stored : null);
}

export function storeEffectiveTenant(storage: Pick<Storage, 'setItem' | 'removeItem'>, restauranteId: number | null) {
  if (restauranteId) storage.setItem('restauranteId', String(restauranteId));
  else storage.removeItem('restauranteId');
}
