import { normalizarBusca, paginarCatalogo, ProdutoCatalogo, FiltroCatalogo, unidadeComparavel } from './catalogo-listas';
import { parseFiltroCatalogo } from './dto/catalogo-listas-query.dto';

const produtos: ProdutoCatalogo[] = [
  { id: 1, nome: 'Limão Taiti', unidadeMedida: 'kg', codigoFornecedor: '001', precoAtual: 8.5, fornecedor: { id: 10, nome: 'A' } },
  { id: 2, nome: 'LIMAO TAITI', unidadeMedida: 'KG', codigoFornecedor: '002', precoAtual: 0, fornecedor: { id: 11, nome: 'B' } },
  { id: 3, nome: 'LIMÃO', unidadeMedida: 'kg', codigoFornecedor: '003', precoAtual: null, fornecedor: null },
  { id: 4, nome: 'Limão Taiti', unidadeMedida: 'un', codigoFornecedor: '004', precoAtual: 1.5, fornecedor: { id: 12, nome: 'C' } },
  { id: 5, nome: 'Abacaxi', unidadeMedida: 'un', codigoFornecedor: null, precoAtual: 10, fornecedor: null },
  { id: 6, nome: 'Acelga', unidadeMedida: 'un', codigoFornecedor: null, precoAtual: null, fornecedor: null },
];
const filtro: FiltroCatalogo = { q: 'limao', origem: 'todos', unidade: '', ordenar: 'relevancia', pagina: 1, tamanho: 40 };
const ids = (f: Partial<FiltroCatalogo> = {}) => paginarCatalogo(produtos, { ...filtro, ...f }).items.map((p) => p.id);

describe('catálogo para listas', () => {
  it('normaliza apenas a pesquisa e não perde homônimos', () => {
    expect(normalizarBusca('  LIMÃO   Taiti ')).toBe('limao taiti');
    expect(ids()).toEqual(ids({ q: 'limão' }));
    expect(ids()).toEqual(ids({ q: 'LIMÃO' }));
    expect([...ids()].sort()).toEqual([1, 2, 3, 4]);
    expect(produtos[0].nome).toBe('Limão Taiti');
    expect(ids({ q: 'inexistente' })).toEqual([]);
  });
  it('filtra origem, fornecedor e código sem confundir registros', () => {
    expect(ids({ fornecedorId: 11 })).toEqual([2]);
    expect(ids({ origem: 'restaurante' })).toEqual([3]);
    expect(ids({ q: '002' })).toEqual([2]);
  });
  it('pagina sem truncar o total e mantém ordenação estável', () => {
    const a = paginarCatalogo(produtos, { ...filtro, tamanho: 2 });
    const b = paginarCatalogo(produtos, { ...filtro, tamanho: 2, pagina: 2 });
    expect(a.total).toBe(4);
    expect(b.total).toBe(4);
    expect([...a.items, ...b.items].map(p => p.id)).toEqual(ids());
  });
  it('compara somente unidade equivalente, preserva zero e nulo', () => {
    expect(unidadeComparavel('Unidade')).toBe('un');
    expect(unidadeComparavel('KG')).toBe('kg');
    expect(ids({ unidade: 'kg', ordenar: 'preco-asc' })).toEqual([2, 1, 3]);
    expect(ids({ unidade: 'kg', ordenar: 'preco-desc' })).toEqual([1, 2, 3]);
  });
  it('rejeita filtros inválidos e ordenação entre unidades distintas', () => {
    expect(() => parseFiltroCatalogo({ q: ['a', 'b'] })).toThrow();
    expect(() => parseFiltroCatalogo({ pagina: '0' })).toThrow();
    expect(() => parseFiltroCatalogo({ tamanho: '101' })).toThrow();
    expect(() => parseFiltroCatalogo({ ordenar: 'preco-asc' })).toThrow();
    expect(() => parseFiltroCatalogo({ origem: 'restaurante', fornecedorId: '10' })).toThrow();
    expect(parseFiltroCatalogo({ q: 'limão', fornecedorId: '11' })).toMatchObject({ q: 'limão', fornecedorId: 11, pagina: 1 });
  });
});
