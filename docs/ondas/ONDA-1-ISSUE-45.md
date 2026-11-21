# ONDA-1 — Issue #45: serialização de submissões

## Escopo concorrente

`editarSubmissao`, `aprovarSubmissao`, `rejeitarSubmissao`, `updatePedidoStatus` e `reverterSubmissao` alteram pedidos/status da mesma submissão. Todos executam transação e o mesmo `SELECT ... FROM submissoes WHERE id AND restaurante_id FOR UPDATE`; toda decisão ocorre após o lock. `editarSubmissao` também bloqueia referências da lista antes de recalcular pedidos.

`submeterLista` cria outra submissão: usa lock advisory por `(lista, usuário)` para impedir pendente duplicada, não concorre sobre pedidos de submissão existente. Não existe `cancelarSubmissao` neste serviço. `arquivarSubmissao`/`desarquivarSubmissao` alteram somente a submissão e ficam fora desta matriz pedidos/status. Operações de lote consolidado são fluxo distinto, não o endpoint de submissão individual desta issue.

## Prova PostgreSQL

Cada corrida usa dois `PrismaClient`/conexões. Hook A confirma aquisição real do `FOR UPDATE`; hook B confirma que sua operação chegou à tentativa do mesmo lock. Sem `sleep`/100ms como sincronização: B permanece não finalizada até a liberação explícita de A. Após liberar A, os asserts leem status, pedidos e referência:

- editar×editar: referência `3`, pedido pendente `7`.
- editar×aprovar: submissão/pedido `APROVADO`.
- editar×updatePedidoStatus: pedido pré-edição removido, B rejeita; novo pedido/submissão `PENDENTE`.
- editar×rejeitar: submissão/pedido `REJEITADO`.
- editar×reverter: submissão/pedido `PENDENTE`.

## Banco descartável

`isDisposableTestDatabaseUrl` exige `postgresql:`/`postgres:`, host `localhost`/`127.0.0.1`, pathname com nome `_test`/`_testN`. Negativos incluem `http://localhost/foo_test`, HTTPS, MySQL, query suffix e host remoto. Com `REQUIRE_DB_INTEGRATION=1`, ausência/URL insegura falha antes de pular integração.

## Evidência executada

- Container local `kaizen-wave1-45-db`; banco `_test`; URL e senha omitidas.
- `prisma migrate status`: 13 migrations, schema atualizado.
- `prisma migrate diff --exit-code`: diferença zero.
- Jest API completo `REQUIRE_DB_INTEGRATION=1 npx jest --runInBand` 3×: 26 suítes, 129 testes, zero skips.
- `apps/api`: `tsc --noEmit`, ESLint dos arquivos tocados e build: PASS. `apps/web`: `tsc --noEmit` e build: PASS. `npx eslint .` retornou 1 erro e 113 warnings preexistentes fora do delta; não é apresentado como PASS.

Integração só executa com URL descartável local válida. Gate obrigatório usa `REQUIRE_DB_INTEGRATION=1`; sem ambiente válido, falha fechado.
