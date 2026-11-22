#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

migration=20261122190200_backfill_checklist_snapshots
container="kaizen-checklist-snapshot-$RANDOM-$$"
password=$(openssl rand -hex 24)
tmp=$(mktemp -d)
cleanup() { rm -rf "$tmp"; docker rm -fv "$container" >/dev/null 2>&1 || true; }
trap cleanup EXIT
fail() { echo "FAIL: $*" >&2; exit 1; }
urlencode() { local input=$1 encoded='' char hex i; for ((i=0; i<${#input};i++)); do char=${input:i:1}; case "$char" in [a-zA-Z0-9.~_-]) encoded+=$char;; *) printf -v hex '%%%02X' "'$char"; encoded+=$hex;; esac; done; printf '%s' "$encoded"; }

docker run -d --name "$container" --label owner=kaizen-checklist-snapshot-test -e POSTGRES_PASSWORD="$password" -e POSTGRES_DB=checklist_snapshot_test -p 127.0.0.1::5432 postgres:16-alpine >/dev/null
until docker exec "$container" pg_isready -U postgres -d checklist_snapshot_test >/dev/null 2>&1; do sleep 1; done
port=$(docker port "$container" 5432/tcp | sed -n 's/.*:\([0-9][0-9]*\)$/\1/p')
url="postgresql://postgres:$(urlencode "$password")@127.0.0.1:$port/checklist_snapshot_test?schema=public"

cp -a prisma "$tmp/prisma"
rm -rf "$tmp/prisma/migrations/$migration"
DATABASE_URL="$url" npx prisma migrate deploy --schema "$tmp/prisma/schema.prisma" >/dev/null
PGPASSWORD="$password" psql "${url%%\?*}" -v ON_ERROR_STOP=1 <<'SQL'
INSERT INTO restaurantes (id, nome) VALUES (121, 'Histórico');
INSERT INTO usuarios (id, nome, email, senha, role, aprovado, ativo, restaurante_id) VALUES (121, 'Admin', '121@test.invalid', 'x', 'ADMIN', true, true, 121);
INSERT INTO listas (id, nome, restaurante_id) VALUES (121, 'Lista histórica', 121);
INSERT INTO itens (id, nome, unidade_medida, restaurante_id) VALUES (121, 'Arroz histórico', 'kg', 121);
INSERT INTO submissoes (id, lista_id, usuario_id, restaurante_id, status, atualizado_em) VALUES (121, 121, 121, 121, 'APROVADO', NOW());
INSERT INTO checklists (id, submissao_id, restaurante_id, atualizado_em) VALUES (121, 121, 121, NOW());
INSERT INTO checklist_itens (id, checklist_id, item_id, nome_snapshot, qtd_pedida) VALUES (121, 121, 121, 'Nome customizado', 7);
INSERT INTO checklist_itens (id, checklist_id, item_id, unidade_snapshot, qtd_pedida) VALUES (122, 121, 121, 'pacote', 8);
SQL
PGPASSWORD="$password" psql "${url%%\?*}" -v ON_ERROR_STOP=1 -f "prisma/migrations/$migration/migration.sql" >/dev/null
actual=$(PGPASSWORD="$password" psql "${url%%\?*}" -Atqc "SELECT c.nome_snapshot || '|' || ci.nome_snapshot || '|' || ci.unidade_snapshot || '|' || ci.qtd_pedida::text FROM checklists c JOIN checklist_itens ci ON ci.checklist_id = c.id WHERE c.id = 121 ORDER BY ci.id")
expected=$'Lista histórica|Nome customizado|kg|7\nLista histórica|Arroz histórico|pacote|8'
[[ "$actual" == "$expected" ]] || fail "snapshot histórico incorreto: $actual"
echo 'OK: checklist legacy snapshots backfilled'
