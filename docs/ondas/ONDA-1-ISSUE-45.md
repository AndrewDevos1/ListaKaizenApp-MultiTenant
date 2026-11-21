# ONDA-1 — Issue #45: serialização de edição de submissão

## Base e delta

- Base canônica: `origin/develop@5e287c0e966bf7a2ccf126d20ebaa8925309ac84`.
- Candidata examinada: `fix/issue-45-submissao-concorrencia@394e98390cc1b524478f8d374c91b941031693b4`.
- Commits-fonte aproveitados somente como delta: `b5aad54` (lock/serialização), `d16ce92` (corridas PostgreSQL), `cba6177` (gate de DB descartável). O recurso administrativo prévio já estava na base (`0a01760`); não foi portado.
- `patch-id` dos três deltas não existe na base. Nenhuma migration: schema inalterado.

## Mudança

`editarSubmissao` e `aprovarSubmissao` executam em transação e bloqueiam a submissão com `FOR UPDATE`; a edição também bloqueia as referências da lista. Ambas exigem o tenant, edição exige `PENDENTE`, e pedidos decididos nunca são recriados. Quantidade atual e pedido permanecem coerentes (`mínimo - atual`, ou fardo).

O spec de corrida usa PostgreSQL real, exige `TEST_DATABASE_URL` local cujo pathname termina em `_test`/`_testN` quando `REQUIRE_DB_INTEGRATION=1`, e cobre edição×edição, edição×aprovação, isolamento de tenant e persistência final. O helper possui testes positivos/negativos.

## Gates sanitizados

- Banco descartável novo, container label `owner=kaizen-wave1-45`, bind `127.0.0.1`, nome `kaizen_wave1_45_test`; URL/senha não registradas.
- `prisma migrate deploy` do zero e seed concluídos. `prisma migrate diff --exit-code` será executado contra a URL aplicada e schema, sem expor URL.
- Negativo comprovado: sem URL segura e `REQUIRE_DB_INTEGRATION=1`, spec falha antes de rodar.

## Rollback, riscos, exclusões

Rollback: `git revert <commit-local>`; sem migration esperada. Risco residual: concorrência depende de PostgreSQL (testada nele), não de mocks. Fora do escopo: compras, EPI, catálogo, flags, governança, alterações HTTP listener.
