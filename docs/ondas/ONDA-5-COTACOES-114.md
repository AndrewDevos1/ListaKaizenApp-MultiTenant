# ONDA-5 — Cotações #114

## Escopo

Geração de cotação por déficit de `ListaItemRef` para fornecedor selecionado.

- Déficit: `max(quantidadeMinima - quantidadeAtual, 0)`.
- Soma déficits de todas as referências do mesmo item e fornecedor no tenant.
- Ignora saldo suficiente, fornecedor diferente, `usaThreshold` e `qtdFardo`.
- Sem déficit: responde conflito, não grava cotação.
- Preço grava exclusivamente `CotacaoItem.precoUnitario`; não altera catálogo, histórico ou estoque.
- Criação legado por `submissaoIds` preservada: somente pedidos `APROVADO`, agrupados por item.
- Uma cotação aberta por fornecedor/tenant é a semântica controlada para repetição; referências candidatas são lidas e bloqueadas numa única consulta `FOR UPDATE ORDER BY id`, portanto o déficit usa os valores posteriores a qualquer ajuste concorrente.

## UI

`/admin/cotacoes`: histórico, seleção de fornecedor, geração por déficit.

`/admin/cotacoes/:id`: itens, quantidades, fornecedor, preço unitário persistente.

## Validação local

O ambiente de trabalho não contém `node_modules`; Jest não iniciou: `Module ts-jest in the transform option was not found`. Browser não disponível nesta execução.
