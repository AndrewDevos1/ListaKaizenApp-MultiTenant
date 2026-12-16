// A busca e a gravação precisam autorizar os mesmos itens, inclusive após uma troca de módulo.
export function fornecedorDisponivel(restauranteId: number) {
  return { restauranteId, ativo: true, restaurante: { moduloCatalogoFornecedor: true } };
}

export function itemDisponivel(restauranteId: number) {
  return {
    restauranteId, ativo: true,
    OR: [{ fornecedorId: null }, { fornecedor: { is: fornecedorDisponivel(restauranteId) } }],
  };
}

/** Search-only normalization: never mutate catalogue names or supplier identity. */
export function normalizarBusca(valor: string): string {
  return valor.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim().replace(/\s+/g, ' ');
}

export function unidadeComparavel(valor: string): string {
  const unidade = normalizarBusca(valor);
  const equivalentes: Record<string, string> = {
    un: 'un', uni: 'un', unidade: 'un', unidades: 'un',
    kg: 'kg', quilo: 'kg', quilograma: 'kg', quilogramas: 'kg',
    dz: 'dz', duzia: 'dz', duzias: 'dz',
    l: 'l', litro: 'l', litros: 'l', g: 'g', grama: 'g', gramas: 'g',
    ml: 'ml', mililitro: 'ml', mililitros: 'ml',
  };
  return Object.prototype.hasOwnProperty.call(equivalentes, unidade) ? equivalentes[unidade] : unidade;
}

export interface ProdutoCatalogo {
  id: number;
  nome: string;
  unidadeMedida: string;
  codigoFornecedor: string | null;
  precoAtual: number | null;
  fornecedor: { id: number; nome: string } | null;
}

export interface FiltroCatalogo {
  q: string;
  origem: 'todos' | 'restaurante' | 'fornecedor';
  fornecedorId?: number;
  unidade: string;
  ordenar: 'relevancia' | 'preco-asc' | 'preco-desc';
  pagina: number;
  tamanho: number;
}

export function paginarCatalogo(produtos: ProdutoCatalogo[], filtro: FiltroCatalogo) {
  const termo = normalizarBusca(filtro.q);
  const unidade = unidadeComparavel(filtro.unidade);
  const relevancia = (produto: ProdutoCatalogo) => {
    const nome = normalizarBusca(produto.nome);
    const codigo = normalizarBusca(produto.codigoFornecedor ?? '');
    return termo === '' ? 0 : nome === termo || codigo === termo ? 0 : nome.startsWith(termo) ? 1 : 2;
  };
  const correspondentes = produtos.filter((produto) => {
    if (filtro.origem === 'restaurante' && produto.fornecedor) return false;
    if (filtro.origem === 'fornecedor' && !produto.fornecedor) return false;
    if (filtro.fornecedorId !== undefined && produto.fornecedor?.id !== filtro.fornecedorId) return false;
    if (unidade && unidadeComparavel(produto.unidadeMedida) !== unidade) return false;
    return normalizarBusca(produto.nome).includes(termo) ||
      normalizarBusca(produto.codigoFornecedor ?? '').includes(termo);
  });
  correspondentes.sort((a, b) => {
    // A price order is meaningful only when a single equivalent unit was requested.
    if (unidade && filtro.ordenar !== 'relevancia') {
      if (a.precoAtual === null && b.precoAtual !== null) return 1;
      if (a.precoAtual !== null && b.precoAtual === null) return -1;
      if (a.precoAtual !== null && b.precoAtual !== null) {
        const diferenca = (a.precoAtual - b.precoAtual) * (filtro.ordenar === 'preco-desc' ? -1 : 1);
        if (diferenca) return diferenca;
      }
    }
    return relevancia(a) - relevancia(b) ||
      a.nome.localeCompare(b.nome, 'pt-BR') || a.id - b.id;
  });
  const total = correspondentes.length;
  const inicio = (filtro.pagina - 1) * filtro.tamanho;
  return { items: correspondentes.slice(inicio, inicio + filtro.tamanho), total, pagina: filtro.pagina, tamanho: filtro.tamanho };
}
