# #75 — Cancelar submissão pendente

- Colaborador autenticado cancela apenas sua submissão `PENDENTE` em `POST /v1/collaborator/submissoes/:id/cancelar`.
- Cancelamento mantém histórico: `CANCELADO`, data, autor, motivo opcional (trimado, máximo 500) e `AppLog` `CANCELAR_SUBMISSAO`.
- Pedidos ainda `PENDENTE` passam para `REJEITADO`; decisões prévias não são reabertas nem estoque é alterado.
- Cancelamento remove a submissão atual do participante do lote (`recebida=false`, `submissaoAtualId=null`), preserva o participante para histórico e devolve lote aberto a `AGUARDANDO_SUBLISTAS`; reenvio preenche o mesmo participante.
- Transição ocorre sob o mesmo lock PostgreSQL das operações administrativas. Estados cancelados não podem ser aprovados, rejeitados, editados, revertidos, arquivados ou desarquivados.
- UI colaborador mostra `CANCELADO` e cancela somente `PENDENTE`; UI admin mostra o estado sem ações mutáveis.

## Evidência local

- DTO/service: Jest unitário.
- Concorrência PostgreSQL descartável: cancelamento × aprovação; somente um resultado terminal e um log.
- Migration fresh: `prisma migrate deploy`; `prisma migrate diff --exit-code` sem diferença.
- Browser autenticado: BLOCKED (não disponível nesta execução).
