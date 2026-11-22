# ONDA 4 — Legado listas #71/#72

## #71

- Copiar e mover preservam `quantidadeAtual`, `quantidadeMinima`, `usaThreshold` e `qtdFardo`.
- Operações validam tenant, origem, destino, área e IDs repetidos em transação.
- Lock transacional PostgreSQL por lista destino/item serializa criação de refs.
- Resposta informa contagens, ignorados e destino. A tela Lista Mãe exibe esses dados e recarrega origem após a operação.
- E2E PostgreSQL cobre cópia concorrente, movimento concorrente, isolamento de tenant, referência ausente, IDs duplicados e rollback ao falhar após criar nova lista.

## #72

- Exportação usa cabeçalho `nome,unidade,quantidade_atual,quantidade_minima`, CRLF e escaping RFC4180.
- Importação aceita literalmente somente os cabeçalhos legado `nome,unidade,quantidade_atual,quantidade_minima` e moderno `nome,unidade,quantidade_minima`; espaços, caixa ou ordem diferentes são inválidos. Valida todo o CSV antes da transação.
- Campos numéricos obrigatórios rejeitam vazio ou somente espaços. `add` preserva referências existentes; `replace` substitui somente as referências da lista dentro da transação. Itens ausentes são criados no tenant com lock transacional por nome normalizado.
- API cria lista por CSV em `POST /listas/import-csv`; a tela permite modo adicionar/substituir e criar nova lista por CSV.
- E2E PostgreSQL cobre round-trip com vírgula/aspas/quebra de linha, sintaxe CSV inválida, cabeçalhos inválidos, atomicidade e isolamento entre tenants.
- Gates executados: unit service (24 testes) e E2E listas/compras (11 testes) em PostgreSQL descartável `listas_csv72fix_test`.
- Browser autenticado: BLOCKED, indisponível neste ambiente.

