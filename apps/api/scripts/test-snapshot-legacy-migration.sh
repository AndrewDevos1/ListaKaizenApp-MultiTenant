#!/usr/bin/env bash
# Executa migrations reais em PostgreSQL efêmero; não lê SQL como substituto do gate.
set -euo pipefail
cd "$(dirname "$0")/.."

root=$(git rev-parse --show-toplevel)
published=prisma/migrations/20261119120000_custodia_valor_referencia_snapshot/migration.sql
owner=kaizen-wave3-snapshot-test
container="kaizen-wave3-snapshot-${RANDOM}-$$"
password=$(openssl rand -hex 24)
tmp=$(mktemp -d)
cleanup() { rm -rf "$tmp"; docker rm -fv "$container" >/dev/null 2>&1 || true; }
trap cleanup EXIT

fail() { echo "FAIL: $*" >&2; exit 1; }
urlencode() {
  local input=$1 encoded='' char hex i
  LC_ALL=C
  for ((i = 0; i < ${#input}; i++)); do
    char=${input:i:1}
    case "$char" in [a-zA-Z0-9.~_-]) encoded+=$char ;; *) printf -v hex '%%%02X' "'$char"; encoded+=$hex ;; esac
  done
  printf '%s' "$encoded"
}
[[ "$(urlencode 'a:b@c/ d%?')" == 'a%3Ab%40c%2F%20d%25%3F' ]] || fail 'URL encoder self-check failed'
encoded_password=$(urlencode "$password")
base_url() { printf 'postgresql://postgres:%s@127.0.0.1:%s/%s' "$encoded_password" "$port" "$1"; }
url() { printf '%s?schema=public' "$(base_url "$1")"; }
psql_db() { PGPASSWORD="$password" psql "$(base_url "$1")" -v ON_ERROR_STOP=1 "$@"; }
createdb_test() { PGPASSWORD="$password" createdb -h 127.0.0.1 -p "$port" -U postgres "$1"; }
prisma_deploy() { DATABASE_URL="$(url "$1")" npx prisma migrate deploy --schema "$2"; }
assert_sql() {
  local actual
  actual=$(psql_db "$1" -Atqc "$2")
  [[ "$actual" == "$3" ]] || fail "SQL assertion failed in $1: expected '$3', got '$actual'"
}

# Docker escolhe porta livre; senha aleatória nunca é escrita.
docker run -d --name "$container" --label "owner=$owner" \
  -e POSTGRES_PASSWORD="$password" -e POSTGRES_DB=bootstrap_test \
  -p 127.0.0.1::5432 postgres:16-alpine >/dev/null
until docker exec "$container" pg_isready -U postgres -d bootstrap_test >/dev/null 2>&1; do sleep 1; done
port=$(docker port "$container" 5432/tcp | sed -n 's/.*:\([0-9][0-9]*\)$/\1/p')
[[ -n "$port" ]] || fail 'Docker did not publish PostgreSQL port'

# Fresh deploy completo e drift real contra schema atual.
fresh="snapshot_fresh_${$}_test"
createdb_test "$fresh"
prisma_deploy "$fresh" prisma/schema.prisma
fresh_url=$(url "$fresh")
DATABASE_URL="$fresh_url" npx prisma migrate diff --from-url "$fresh_url" --to-schema-datamodel prisma/schema.prisma --exit-code
psql_db "$fresh" -c "INSERT INTO \"restaurantes\" (id, nome) VALUES (1, 'CHECK test');"

# A migration 191200 já publicada permanece idêntica ao commit de publicação.
[[ "$(git show b369460:"apps/api/$published" | sha256sum | cut -d' ' -f1)" == "$(sha256sum "$published" | cut -d' ' -f1)" ]] || fail 'published 191200 migration hash changed'

# Pré-201200 real: cópia isolada omite 191300+; resolves registram apenas os
# históricos omitidos para Prisma aplicar 201200 sem editar migration publicada.
pre_prisma="$tmp/prisma"
cp -a prisma "$pre_prisma"
for migration in 20261119130000_sanear_snapshot_epi_legado 20261119140000_aceite_termo_reautenticacao 20261120100000_aceite_termo_reautenticacao_constraint_name 20261120110000_aceite_termo_reautenticacao_schema_drift_fix 20261120120000_snapshot_legado_null_sem_valor_inventado 20261120130000_materiais_almoxarifado_valor_referencia_positivo; do
  rm -rf "$pre_prisma/migrations/$migration"
done
pre_schema="$pre_prisma/schema.prisma"
deploy_pre() { prisma_deploy "$1" "$pre_schema"; }
resolve_to_201200() {
  local migration
  for migration in 20261119130000_sanear_snapshot_epi_legado 20261119140000_aceite_termo_reautenticacao 20261120100000_aceite_termo_reautenticacao_constraint_name 20261120110000_aceite_termo_reautenticacao_schema_drift_fix; do
    DATABASE_URL="$(url "$1")" npx prisma migrate resolve --applied "$migration" --schema prisma/schema.prisma >/dev/null
done
}
seed_legacy_graph() {
  local db="$1" snapshot="$2" signed="$3"
  psql_db "$db" <<SQL
INSERT INTO "restaurantes" (id, nome) VALUES (91001, 'Snapshot test');
INSERT INTO "usuarios" (id, nome, email, senha, role, aprovado, ativo, restaurante_id)
VALUES (91001, 'Snapshot test', 'snapshot-${db}@test.invalid', 'x', 'ADMIN', true, true, 91001);
INSERT INTO "materiais_almoxarifado" (id, restaurante_id, nome, categoria, retornavel, valor_referencia, ativo, criado_em, atualizado_em)
VALUES (91001, 91001, 'Capacete snapshot', 'EPI', false, 120, true, NOW(), NOW());
INSERT INTO "posicoes_material_almoxarifado" (id, restaurante_id, material_id, saldo, ativo, criado_em, atualizado_em)
VALUES (91001, 91001, 91001, 1, true, NOW(), NOW());
INSERT INTO "entregas_epi" (id, restaurante_id, funcionario_id, criado_por_id, chave_idempotencia, hash_criacao)
VALUES (91001, 91001, 91001, 91001, 'snapshot-${db}', 'snapshot-hash');
INSERT INTO "entregas_epi_itens" (id, entrega_id, posicao_id, material_id, quantidade, material_nome_snapshot, categoria_snapshot, valor_referencia_snapshot, condicao_snapshot, retornavel_snapshot)
VALUES (91001, 91001, 91001, 91001, 1, 'Capacete snapshot', 'EPI', ${snapshot}, 'Conforme entregue', false);
INSERT INTO "custodias_epi_itens" (restaurante_id, entrega_id, entrega_item_id, funcionario_id, material_id, quantidade_em_posse, retornavel, iniciada_em, valor_referencia_snapshot)
VALUES (91001, 91001, 91001, 91001, 91001, 1, false, NOW(), ${snapshot});
UPDATE "materiais_almoxarifado" SET valor_referencia = 150 WHERE id = 91001;
SQL
  if [[ "$signed" == yes ]]; then
    psql_db "$db" <<SQL
INSERT INTO "termos_responsabilidade" (id, restaurante_id, versao, texto, hash_termo, criado_por_id)
VALUES (91001, 91001, 'snapshot-test', 'termo', 'hash', 91001);
INSERT INTO "aceites_termos_epi" (restaurante_id, entrega_id, termo_id, funcionario_id, snapshot, hash_snapshot, hash_assinatura, hash_documento, hash_pdf, storage_key, hash_payload)
VALUES (91001, 91001, 91001, 91001, '{"itens":[{"valorReferencia":${snapshot}}]}'::jsonb, 'hash', 'hash', 'hash', 'hash', 'snapshot/test.pdf', 'hash');
SQL
  fi
}

# R$120 histórico permanece em entrega/termo/custódia quando catálogo passa a R$150.
keep120="snapshot_120_${$}_test"
createdb_test "$keep120"
deploy_pre "$keep120"
seed_legacy_graph "$keep120" 120 yes
resolve_to_201200 "$keep120"
prisma_deploy "$keep120" prisma/schema.prisma
assert_sql "$keep120" 'SELECT valor_referencia_snapshot::text FROM entregas_epi_itens WHERE id = 91001' '120.00'
assert_sql "$keep120" 'SELECT valor_referencia_snapshot::text FROM custodias_epi_itens WHERE entrega_item_id = 91001' '120.00'
assert_sql "$keep120" "SELECT snapshot #>> '{itens,0,valorReferencia}' FROM aceites_termos_epi WHERE entrega_id = 91001" '120'
assert_sql "$keep120" 'SELECT valor_referencia::text FROM materiais_almoxarifado WHERE id = 91001' '150.00'

# NULL/zero legado: 201200 mantém ausência histórica, sem 0 nem preço corrente.
legacy="snapshot_legacy_${$}_test"
createdb_test "$legacy"
deploy_pre "$legacy"
psql_db "$legacy" -c 'ALTER TABLE entregas_epi_itens ALTER COLUMN valor_referencia_snapshot DROP NOT NULL; ALTER TABLE custodias_epi_itens ALTER COLUMN valor_referencia_snapshot DROP NOT NULL;'
seed_legacy_graph "$legacy" 0 no
psql_db "$legacy" -c 'INSERT INTO entregas_epi_itens (id, entrega_id, posicao_id, material_id, quantidade, material_nome_snapshot, categoria_snapshot, valor_referencia_snapshot, condicao_snapshot, retornavel_snapshot) VALUES (91002, 91001, 91001, 91001, 1, $$NULL legado$$, $$EPI$$, NULL, $$Conforme entregue$$, false);'
resolve_to_201200 "$legacy"
prisma_deploy "$legacy" prisma/schema.prisma
assert_sql "$legacy" 'SELECT count(*) FROM entregas_epi_itens WHERE valor_referencia_snapshot IS NULL' '2'
assert_sql "$legacy" 'SELECT count(*) FROM custodias_epi_itens WHERE valor_referencia_snapshot IS NULL' '1'
assert_sql "$legacy" 'SELECT count(*) FROM entregas_epi_itens WHERE valor_referencia_snapshot IN (0, 150)' '0'

# Entrada intencionalmente inválida: termo assinado com zero aborta explicitamente em 201200.
invalid="snapshot_invalid_${$}_test"
createdb_test "$invalid"
deploy_pre "$invalid"
seed_legacy_graph "$invalid" 0 yes
resolve_to_201200 "$invalid"
set +e
invalid_output=$(DATABASE_URL="$(url "$invalid")" npx prisma migrate deploy --schema prisma/schema.prisma 2>&1)
invalid_status=$?
set -e
[[ $invalid_status -ne 0 ]] || fail 'signed invalid snapshot unexpectedly migrated'
[[ "$invalid_output" == *'snapshot EPI inválido em termo assinado requer saneamento manual auditado com fonte histórica imutável'* ]] || fail 'signed invalid snapshot did not abort explicitly in 201200'

# 201300 CHECK por INSERT SQL direto, não inspeção do arquivo.
set +e
check_output=$(psql_db "$fresh" -c "INSERT INTO \"materiais_almoxarifado\" (restaurante_id, nome, categoria, retornavel, valor_referencia, ativo, criado_em, atualizado_em) VALUES (1, 'CHECK-${$}', 'EPI', false, 0, true, NOW(), NOW());" 2>&1)
check_status=$?
set -e
[[ $check_status -ne 0 ]] || fail '201300 CHECK accepted valor_referencia <= 0'
[[ "$check_output" == *'materiais_almoxarifado_valor_referencia_positivo'* ]] || fail '201300 CHECK rejection was not observed'

# Downs em bancos separados: 201200 restaura NOT NULL; 201300 remove somente sua CHECK.
down120="snapshot_down120_${$}_test"
createdb_test "$down120"
prisma_deploy "$down120" prisma/schema.prisma
psql_db "$down120" -f "$root/docs/rollback/onda-3-epi/down_20261120120000_snapshot_legado_null_sem_valor_inventado.sql"
assert_sql "$down120" "SELECT attnotnull::text FROM pg_attribute WHERE attrelid = 'entregas_epi_itens'::regclass AND attname = 'valor_referencia_snapshot'" 'true'

down130="snapshot_down130_${$}_test"
createdb_test "$down130"
prisma_deploy "$down130" prisma/schema.prisma
psql_db "$down130" -f "$root/docs/rollback/onda-3-epi/down_20261120130000_materiais_almoxarifado_valor_referencia_positivo.sql"
assert_sql "$down130" "SELECT count(*) FROM pg_constraint WHERE conname = 'materiais_almoxarifado_valor_referencia_positivo'" '0'

echo 'OK: snapshot legacy migration PostgreSQL gate'
