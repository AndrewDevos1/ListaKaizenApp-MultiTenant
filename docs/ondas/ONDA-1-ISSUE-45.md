# ONDA-1 — Issue #45: serialização de edição de submissão

## Base e delta

- Base canônica: `origin/develop@5e287c0e966bf7a2ccf126d20ebaa8925309ac84`.
- Candidata examinada: `fix/issue-45-submissao-concorrencia@394e98390cc1b524478f8d374c91b941031693b4`.
- Commits-fonte aproveitados somente como delta: `b5aad54` (lock/serialização), `d16ce92` (corridas PostgreSQL), `cba6177` (gate de DB descartável). O recurso administrativo prévio já estava na base (`0a01760`); não foi portado.
- `patch-id` dos três deltas não existe na base. Nenhuma migration: schema inalterado.

## Mudança

`editarSubmissao`, `aprovarSubmissao`, `rejeitarSubmissao` e `updatePedidoStatus` executam em transação e usam o mesmo lock tenant-scoped `FOR UPDATE` da submissão; a edição também bloqueia as referências da lista. Edição exige `PENDENTE`, revalida pedidos decididos antes de apagar e não recria/substitui decisão. Quantidade atual e pedido permanecem coerentes (`mínimo - atual`, ou fardo). Não há cancelamento que altere decisão/pedidos neste serviço.

O spec de corrida usa PostgreSQL real, duas conexões e barreira determinística após aquisição de `FOR UPDATE` (sem `sleep` como sincronização): cobre edição×edição, edição×aprovação, edição×atualização individual, edição×rejeição, isolamento de tenant e persistência final. `TEST_DATABASE_URL` deve ser local e pathname terminar em `_test`/`_testN` quando `REQUIRE_DB_INTEGRATION=1`; helper cobre positivos/negativos.

## Gates sanitizados

- Banco descartável existente do container `kaizen-wave1-45-db`, bind `127.0.0.1`, nome `kaizen_wave1_45_test`; URL/senha não registradas, banco não removido.
- `prisma migrate status`: 13 migrations, schema atualizado. `prisma migrate diff --exit-code`: sem diferença.
- Negativo comprovado: sem URL segura e `REQUIRE_DB_INTEGRATION=1`, spec falha antes de rodar.
- Focused unit+integração: 2 suítes, 11 testes, zero skips. Jest API completo `--runInBand` 3×: 26 suítes, 125 testes, zero skips em cada execução.

## Rollback, riscos, exclusões

Rollback: `git revert <commit-local>`; sem migration esperada. Risco residual: concorrência depende de PostgreSQL (testada nele), não de mocks. Fora do escopo: compras, EPI, catálogo, flags, governança, alterações HTTP listener.
