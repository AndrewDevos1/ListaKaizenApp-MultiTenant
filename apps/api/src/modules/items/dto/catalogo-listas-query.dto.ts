import { BadRequestException } from '@nestjs/common';
import { FiltroCatalogo } from '../catalogo-listas';

/** Accept scalar query parameters only. The tenant is provided by the existing guard/decorator. */
export function parseFiltroCatalogo(query: Record<string, unknown>): FiltroCatalogo {
  const texto = (chave: string, padrao = '', max = 200): string => {
    const valor = query[chave];
    if (valor === undefined) return padrao;
    if (typeof valor !== 'string' || valor.length > max) throw new BadRequestException('Filtro de catálogo inválido: ' + chave);
    return valor.trim();
  };
  const inteiro = (chave: string, padrao: number, max: number): number => {
    const valor = texto(chave, String(padrao), 16);
    if (!/^[1-9]\d*$/.test(valor)) throw new BadRequestException('Filtro de catálogo inválido: ' + chave);
    const numero = Number(valor);
    if (!Number.isSafeInteger(numero) || numero > max) throw new BadRequestException('Filtro de catálogo inválido: ' + chave);
    return numero;
  };
  const origem = texto('origem', 'todos');
  const ordenar = texto('ordenar', 'relevancia');
  const unidade = texto('unidade', '', 60);
  if (origem !== 'todos' && origem !== 'restaurante' && origem !== 'fornecedor') throw new BadRequestException('Origem inválida');
  if (ordenar !== 'relevancia' && ordenar !== 'preco-asc' && ordenar !== 'preco-desc') throw new BadRequestException('Ordenação inválida');
  if (ordenar !== 'relevancia' && !unidade) throw new BadRequestException('Escolha uma unidade para ordenar por preço');
  const fornecedorId = query.fornecedorId === undefined || query.fornecedorId === '' ? undefined : inteiro('fornecedorId', 0, 2147483647);
  if (origem === 'restaurante' && fornecedorId !== undefined) throw new BadRequestException('Origem e fornecedor incompatíveis');
  return { q: texto('q'), origem, fornecedorId, unidade, ordenar, pagina: inteiro('pagina', 1, 1000000), tamanho: inteiro('tamanho', 40, 100) };
}
