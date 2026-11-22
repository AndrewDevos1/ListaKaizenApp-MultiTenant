# Onda 3 — EPI reduzida

Commit candidato: `HEAD` deste commit local.

## Evidências executadas

- Banco PostgreSQL novo descartável, container rotulado `owner=kaizen-wave3-epi-reduced`.
- Banco PostgreSQL descartável novo: `prisma migrate deploy` aplicou 30 migrations; `prisma db seed` concluiu; `prisma migrate diff --from-url "$DATABASE_URL" --to-schema-datamodel prisma/schema.prisma --exit-code` retornou `No difference detected`.
- Gate executável: `cd apps/api && npm run test:snapshot-legacy-migration`: exit 0, `OK: snapshot legacy migration PostgreSQL gate`. Cria container PostgreSQL próprio com label `owner=kaizen-wave3-snapshot-test`, porta livre, senha aleatória não impressa e URL com senha percent-encoded, bancos `*_test` e cleanup em `trap`; aplica fresh `prisma migrate deploy` + `migrate diff`, constrói pré-201200 por migrations reais/`migrate resolve`, prova R$120 em entrega/custódia após catálogo R$150, NULL/zero legado sem reidratar, abort explícito para termo assinado inválido, CHECK 201300 por INSERT SQL e os downs 201200/201300 em bancos separados.
- API Jest com `REQUIRE_DB_INTEGRATION=1`: 3 execuções, cada uma com 40 suites, 267 testes, zero skipped.
- API `npx tsc --noEmit`, `npm run lint`, `npm run build`: concluídos.
- A migration `20261120130000_materiais_almoxarifado_valor_referencia_positivo` aborta antes de alterar dados legado `<= 0`, exige saneamento manual auditado, então adiciona `materiais_almoxarifado_valor_referencia_positivo CHECK (valor_referencia > 0)`. Prisma não modela CHECK; a integração prova falha de INSERT SQL direto para zero e negativo.
- Rollback versionado fora de migrations: `docs/rollback/onda-3-epi/down_20261120130000_materiais_almoxarifado_valor_referencia_positivo.sql`; bloqueia dados inválidos, remove somente a constraint nova.
- Gate de migration existente: `cd apps/api && bash scripts/test-migrate-deploy.sh`. Não há gate chamado `npm run test:migrations` na raiz.

## Escopo validado por testes de integração EPI

- `POST /collaborator/entregas-epi/:id/aceitar` retorna 404 e mantém aceite pendente sem PDF.
- `GET /admin/entregas-epi/materiais` restringe tenant, RBAC, flag e `SUPER_ADMIN` com `restauranteId` selecionado.
- Snapshot de R$120 permanece em termo/custódia após catálogo mudar para R$150.
- GET de materiais retorna somente categoria EPI; criação rejeita posição não EPI.
- Snapshot R$120 permanece em termo/custódia após catálogo mudar a R$150.
- NULL/zero legado bloqueia custódia e termo; migration corretiva preserva NULL, nunca usa catálogo atual, aborta termo assinado inválido.

## Inventário Prisma

- `migration_lock.toml` foi adicionado porque Prisma `migrate diff --from-migrations` falhava sem ele.
- Não existe migration `20261117130000`.
