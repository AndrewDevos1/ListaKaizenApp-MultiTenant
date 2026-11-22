# ONDA 4 — Legado listas #71/#72

## #71

- Copiar e mover preservam `quantidadeAtual`, `quantidadeMinima`, `usaThreshold` e `qtdFardo`.
- Operações validam tenant, origem, destino, área e IDs repetidos em transação.
- Lock transacional PostgreSQL por lista destino/item serializa criação de refs.
- Resposta informa contagens, ignorados e destino. A tela Lista Mãe exibe esses dados e recarrega origem após a operação.
- E2E PostgreSQL cobre cópia concorrente, movimento concorrente, isolamento de tenant, referência ausente, IDs duplicados e rollback ao falhar após criar nova lista.

