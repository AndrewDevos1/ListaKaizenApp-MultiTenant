import assert from 'node:assert/strict';
import { payloadCatalogo, precoCatalogo, quantidadeCatalogoValida, selecaoCatalogoValida, CatalogoListaItem } from './catalogo-listas';
const item: CatalogoListaItem = {
  id: 22, nome: 'Limão', unidadeMedida: 'kg', codigoFornecedor: '002',
  precoAtual: 5.5, precoAtualizadoEm: null, fornecedor: { id: 11, nome: 'B' },
};
const outro = { ...item, id: 23, fornecedor: { id: 12, nome: 'C' } };
assert.deepEqual(payloadCatalogo([{ item, quantidadeMinima: '2,5' }, { item: outro, quantidadeMinima: '0' }]), [
  { itemId: 22, quantidadeMinima: 2.5 }, { itemId: 23, quantidadeMinima: 0 },
]);
for (const invalido of ['', ' ', '-1', 'NaN', 'Infinity', '1e4', '1,2,3']) assert.equal(quantidadeCatalogoValida(invalido), false);
assert.equal(selecaoCatalogoValida([{ item, quantidadeMinima: '2' }, { item, quantidadeMinima: '2' }]), false);
assert.equal(selecaoCatalogoValida([]), true);
assert.equal(precoCatalogo(null), 'Preço não informado');
assert.match(precoCatalogo(0), /0,00/);
assert.match(precoCatalogo('5.50'), /5,50/);
console.log('catalogo-listas: payload por ID, quantidade e preço OK');
