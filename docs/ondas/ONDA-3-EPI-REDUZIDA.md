# Onda 3 — EPI reduzida

Commit candidato: `4fad52e245715934071fac50ff946320e739a18f`.

## Evidências executadas

- Banco PostgreSQL novo descartável, container rotulado `owner=kaizen-wave3-epi-reduced`.
- `prisma migrate deploy`: 28 migrations aplicadas.
- `prisma db seed`: concluído.
- `prisma migrate diff --from-migrations ... --to-schema-datamodel ... --shadow-database-url ... --exit-code`: `No difference detected`.
- API Jest com `REQUIRE_DB_INTEGRATION=1`: três execuções, cada uma com 40 suites e 258 testes, zero skipped.
- API `tsc --noEmit`, lint dos arquivos tocados e build: concluídos.
- Shared build, Web `tsc --noEmit`, eslint e Next build: concluídos. ESLint Web reportou 113 warnings preexistentes, zero erros.

## Escopo validado por testes de integração EPI

- `POST /collaborator/entregas-epi/:id/aceitar` retorna 404 e mantém aceite pendente sem PDF.
- `GET /admin/entregas-epi/materiais` restringe tenant, RBAC, flag e `SUPER_ADMIN` com `restauranteId` selecionado.
- Snapshot de R$120 permanece em termo/custódia após catálogo mudar para R$150.
- Snapshot zero bloqueia custódia e termo; migration falha explicitamente para termo assinado com snapshot inválido.

## Inventário Prisma

- `migration_lock.toml` foi adicionado porque Prisma `migrate diff --from-migrations` falhava sem ele.
- Não existe migration `20261117130000`.
