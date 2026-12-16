export interface CatalogoListaItem {
  id: number;
  nome: string;
  unidadeMedida: string;
  codigoFornecedor: string | null;
  precoAtual: number | null;
  precoAtualizadoEm: string | null;
  fornecedor: { id: number; nome: string } | null;
}

export interface SelecaoCatalogo {
  item: CatalogoListaItem;
  quantidadeMinima: string;
}

export const MAX_SELECAO_CATALOGO = 200;

export function quantidadeCatalogoValida(valor: string): boolean {
  return /^\d+(?:[.,]\d+)?$/.test(valor.trim()) &&
    Number.isFinite(Number(valor.trim().replace(',', '.')));
}

export function selecaoCatalogoValida(selecao: SelecaoCatalogo[]) {
  return selecao.length <= MAX_SELECAO_CATALOGO &&
    new Set(selecao.map(s => s.item.id)).size === selecao.length &&
    selecao.every(s => Number.isSafeInteger(s.item.id) && s.item.id > 0 && quantidadeCatalogoValida(s.quantidadeMinima));
}

export function payloadCatalogo(selecao: SelecaoCatalogo[]) {
  if (!selecaoCatalogoValida(selecao)) throw new Error('Revise as quantidades e a seleção.');
  return selecao.map(({ item, quantidadeMinima }) => ({
    itemId: item.id, quantidadeMinima: Number(quantidadeMinima.trim().replace(',', '.')),
  }));
}

export function precoCatalogo(preco: number | string | null | undefined): string {
  if (preco == null || preco === '' || !Number.isFinite(Number(preco))) return 'Preço não informado';
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(Number(preco));
}
