# ONDA-1 — Issue #45: serialização de submissões

## Inventário concorrente

| Método | Regra |
|---|---|
| `aprovarLoteConsolidado`, `reverterLoteConsolidado` | Escrita decisória. Uma transação: lock tenant-scoped do lote, então locks de submissões por ID crescente; muda pedidos/status/lote. Ordem fixa evita deadlock entre lotes com o mesmo conjunto. |
| `aprovarSubmissao`, `rejeitarSubmissao`, `reverterSubmissao` | Escrita decisória; transação + `lockSubmissaoOrFail`. |
| `updatePedidoStatus` | Escrita decisória; relê pedido após lock, muda pedido e recalcula status na transação. |
| `editarSubmissao` | Concorre com decisão; transação + lock da submissão antes de refs/pedidos. |
| `arquivarSubmissao`, `desarquivarSubmissao` | Escrita de status; transação + lock. Desarquivamento recalcula dentro da transação. |
| `recalcularStatusSubmissao` | Helper privado; os chamadores de escrita o usam sob transação/lock. |
| `findAllAdmin`, `findOneAdmin`, `findAllConsolidadasAdmin`, `findAllColaborador`, `findOneColaborador`, `mergePreview`, `mergeWhatsApp`, `getRecebimentoAdmin`, `getRecebimentoColaborador` | Somente leitura. |
| `confirmarRecebimentoColaborador`, `confirmarRecebimentoAdmin`, `desfazerRecebimentoAdmin` | Agregado `recebimento`; não muda pedido/status. Requer submissão `APROVADO`/`PARCIAL`, enquanto edição só aceita `PENDENTE`; fora da transição de pedidos desta onda. |
| `submeterLista` (`listas.service.ts`) | Cria nova submissão; advisory lock `(listaId, usuarioId)` evita pendente duplicada. Não toca pedidos de submissão existente. |

Todos os locks de submissão incluem `restaurante_id`.

## Prova PostgreSQL

A suíte usa dois `PrismaClient`/conexões. Hook A sinaliza somente após `FOR UPDATE`; antes de liberar A, a suíte observa B no servidor em `pg_stat_activity` com `wait_event_type='Lock'`. O polling de 10ms é observacional (com timeout de deadlock), não sincronização; B fica pendente até liberação explícita de A. Asserts persistidos:

- edição×edição: referência `3`, pedido pendente `7`.
- edição×aprovar: submissão/pedido `APROVADO`.
- edição×updatePedidoStatus: pedido removido; B rejeita; novo pedido/submissão `PENDENTE`.
- edição×rejeitar: submissão/pedido `REJEITADO`.
- edição×reverter: submissão/pedido `PENDENTE`.
- lote×edição: B aguarda; edição rejeita após lote aprovar; pedido/submissão `APROVADO`.
- arquivar×edição: B aguarda; edição rejeita; submissão `ARQUIVADO`, pedido `PENDENTE`.

## Banco descartável

`isDisposableTestDatabaseUrl` exige `postgresql:`/`postgres:`, host `localhost`/`127.0.0.1`, pathname `_test`/`_testN`. Especificação cobre protocolo, host, query e pathname inseguros. `REQUIRE_DB_INTEGRATION=1` falha fechado sem URL descartável local.

## Gates executados

- Container local `kaizen-wave1-45-db`; banco `_test`; URL/senha omitidas.
- `prisma migrate status`: 13 migrations; schema atualizado.
- `prisma migrate diff --from-url "$DATABASE_URL" --to-schema-datamodel prisma/schema.prisma --exit-code`: zero diferenças.
- Focused GREEN: `REQUIRE_DB_INTEGRATION=1 npx jest src/modules/submissoes/submissoes.concorrencia.integration.spec.ts --runInBand`: 1 suíte, 8 testes, 0 skips.
- Full `REQUIRE_DB_INTEGRATION=1 npx jest --runInBand` 3×: 26 suítes, 131 testes, 0 skips em cada execução.
- API: `npx tsc --noEmit`, ESLint dos dois arquivos alterados, `npm run build`: PASS.
- Web: `npx tsc --noEmit`, `npx eslint src`: 0 erros, 112 warnings históricos; `NEXT_PUBLIC_API_URL=http://127.0.0.1:9 npm run build`: PASS.
- Gate Web correto é `npx eslint src`; `eslint .` inclui `next-env.d.ts` gerado, fora de escopo.
- `git diff --check`: PASS.
