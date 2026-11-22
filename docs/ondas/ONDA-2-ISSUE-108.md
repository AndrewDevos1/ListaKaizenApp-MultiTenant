# Onda 2 — catálogo por fornecedor, histórico de preços e flag

Base canônica: `da63f17` (Onda 1 / issue #45). Candidata: commits abaixo, sem merge, push, Railway, produção ou banco real.

## Deltas preservados

| Delta | Commit | Escopo |
|---|---:|---|
| Catálogo por fornecedor | `1816ad2`, `4e896a2` | CRUD, preview/importação idempotente, páginas admin |
| Histórico de preços | `3545d38`, `aea6b92`, `907cd66` | eventos append-only em criação, atualização e confirmação de importação |
| Flag do módulo | `a0c265e`, `b673ed4`, `97a2ce2` | `moduloCatalogoFornecedor`, guard, seed, isolamento SUPER_ADMIN |

Excluído deliberadamente: almoxarifado; não faz parte desta onda. A regressão Onda 1 #45 permanece no histórico da candidata.

## Migrations

| Migration | Efeito | Down versionado |
|---|---|---|
| `20261117120000_catalogo_itens_fornecedor` | metadados em `itens`, `catalogo_importacoes`, enum e índices | `docs/rollback/compras-35-37/down_20261117120000_catalogo_itens_fornecedor.sql` |
| `20261117135000_historico_precos` | `historico_precos_item`, enum, índice, check e trigger append-only | `docs/rollback/compras-35-37/down_20261117135000_historico_precos.sql` |
| `20261118200000_modulo_catalogo_fornecedor` | flag por restaurante, default `false` | `docs/rollback/compras-35-37/down_20261118200000_modulo_catalogo_fornecedor.sql` |

Rollback: executar os downs em ordem inversa (`18200000`, `17135000`, `17120000`) em transação, somente em banco descartável. É destrutivo para dados introduzidos pela onda. Após prova e autorização operacional, usar `prisma migrate resolve --rolled-back` para cada migration; nunca editar `_prisma_migrations`.

## Gates reais

| Gate | Evidência |
|---|---|
| API/Web TypeScript | `npx tsc --noEmit --pretty false` nos dois apps |
| Helper DB | `disposable-test-db.spec.ts`: aceita local `_test`; rejeita protocolo/host/nome/query inseguros |
| Integração requerida | `REQUIRE_DB_INTEGRATION=1` falha fechado sem `TEST_DATABASE_URL` local com nome `_test` |
| API Jest | três execuções `--runInBand`: 34 suites, 198 testes, zero skips; inclui #45 e catálogo/histórico |
| Banco novo | Postgres local label `owner=kaizen-wave2-catalogo`; `migrate deploy`, seed duas vezes, `migrate diff --exit-code` zero |
| Downs | banco novo separado: deploy, downs inversos, `migrate diff` contra schema `da63f17`: `No difference detected` |
| Lint/build | API lint tocado zero erros; Web `eslint src`: 112 warnings legados, zero erros; shared/API/Web build concluídos |
| Diff | `git diff --check da63f17 HEAD` zero; varredura de deltas sem controller/migration/toggle EPI, backup/restauração ou redirect |

### Reprodução executada

Worktree: `/home/devos/Codigos-vscode/ListaKaizenApp-MultiTenant-worktrees/wave2-catalogo-canonical`. DBs PostgreSQL descartáveis locais, labels sanitizados: `kaizen_wave2_test` e `kaizen_wave2rollback_test`, host `127.0.0.1:55501`.

- `apps/api`: `DATABASE_URL=.../kaizen_wave2_test?schema=public npx prisma migrate deploy`; seed duas vezes; `npx prisma migrate diff --from-url "$DATABASE_URL" --to-schema-datamodel prisma/schema.prisma --exit-code`: zero diff.
- `apps/api`: `REQUIRE_DB_INTEGRATION=1 TEST_DATABASE_URL="$DATABASE_URL" DATABASE_URL="$DATABASE_URL" npx jest --runInBand`, três execuções: cada uma `34 passed`, `198 passed`, `0 skipped`.
- Raiz: `npm --workspace=shared run build && npm --workspace=api run build && npm --workspace=web run build`: OK. API: ESLint tocado e `npx tsc --noEmit --pretty false`: OK. Web: `npx eslint src` zero erros, 112 warnings legados; `npx tsc --noEmit --pretty false`: OK.
- Rollback em `kaizen_wave2rollback_test`: deploy, executar `docs/rollback/compras-35-37/down_20261118200000_modulo_catalogo_fornecedor.sql`, `down_20261117135000_historico_precos.sql`, `down_20261117120000_catalogo_itens_fornecedor.sql`; `prisma migrate diff --from-url "$DATABASE_URL" --to-schema-datamodel /home/devos/.hermes/cache/scratch/wave2-base-schema.prisma --exit-code`: `No difference detected` contra `da63f17`.

O Web não possui runner Jest/transform TypeScript. `catalogoHabilitado.spec.ts` foi removido para não permanecer um spec não executável. O helper e hook permanecem cobertos por `tsc`, ESLint, build e aceite browser humano pendente; isso não é gate automatizado.
