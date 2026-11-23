#!/usr/bin/env bash
# Exercita a migration contra histórico duplicado em PostgreSQL efêmero.
set -euo pipefail
cd "$(dirname "$0")/.."

migration=prisma/migrations/20261122210000_notificacoes_submissao_historico/migration.sql
container="kaizen-i83-notificacoes-${RANDOM}-$$"
password=$(openssl rand -hex 24)
cleanup() { docker rm -fv "$container" >/dev/null 2>&1 || true; }
trap cleanup EXIT
fail() { echo "FAIL: $*" >&2; exit 1; }

# Docker escolhe porta livre; credencial efêmera nunca é persistida.
docker run -d --name "$container" --label hermes.task=issue83 --label purpose=migration-gate \
  -e POSTGRES_PASSWORD="$password" -e POSTGRES_DB=notificacoes_test \
  -p 127.0.0.1::5432 postgres:16-alpine >/dev/null
until docker exec "$container" pg_isready -U postgres -d notificacoes_test >/dev/null 2>&1; do sleep 1; done
port=$(docker port "$container" 5432/tcp | sed -n 's/.*:\([0-9][0-9]*\)$/\1/p')
[[ -n "$port" ]] || fail 'Docker não publicou PostgreSQL'
psql() { PGPASSWORD="$password" command psql -h 127.0.0.1 -p "$port" -U postgres -d notificacoes_test -v ON_ERROR_STOP=1 "$@"; }
assert_sql() {
  local actual
  actual=$(psql -Atqc "$1")
  [[ "$actual" == "$2" ]] || fail "esperado '$2', obtido '$actual': $1"
}

# Estado imediatamente anterior à migration #83.
psql <<'SQL'
CREATE TYPE "TipoNotificacao" AS ENUM ('SUBMISSAO_PENDENTE', 'OUTRA');
CREATE TABLE "notificacoes" (
  "id" SERIAL PRIMARY KEY,
  "usuario_id" INTEGER NOT NULL,
  "restaurante_id" INTEGER NOT NULL,
  "tipo" "TipoNotificacao" NOT NULL,
  "mensagem" TEXT NOT NULL,
  "lida" BOOLEAN NOT NULL DEFAULT false,
  "criado_em" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "referencia_id" INTEGER,
  "deep_link" TEXT
);
INSERT INTO "notificacoes" (id, usuario_id, restaurante_id, tipo, mensagem, lida, criado_em, referencia_id) VALUES
  (30, 1, 10, 'SUBMISSAO_PENDENTE', 'newer unread', false, '2026-11-22 12:00:00', 100),
  (20, 1, 10, 'SUBMISSAO_PENDENTE', 'older read', true,  '2026-11-22 10:00:00', 100),
  (10, 1, 10, 'SUBMISSAO_PENDENTE', 'oldest unread', false, '2026-11-22 10:00:00', 100),
  (40, 2, 10, 'SUBMISSAO_PENDENTE', 'other tenant-key', false, '2026-11-22 09:00:00', 100),
  (50, 1, 10, 'SUBMISSAO_PENDENTE', 'null reference one', false, '2026-11-22 08:00:00', NULL),
  (60, 1, 10, 'SUBMISSAO_PENDENTE', 'null reference two', true,  '2026-11-22 07:00:00', NULL);
SELECT setval(pg_get_serial_sequence('"notificacoes"', 'id'), 60, true);
SQL

psql -f "$migration"

# Menor id vence empate em criado_em; qualquer lida=true preserva leitura.
assert_sql "SELECT string_agg(id || ':' || lida::text || ':' || mensagem, ',' ORDER BY id) FROM \"notificacoes\" WHERE usuario_id = 1 AND restaurante_id = 10 AND tipo = 'SUBMISSAO_PENDENTE' AND referencia_id = 100" '10:true:oldest unread'
assert_sql "SELECT count(*) FROM \"notificacoes\" WHERE usuario_id = 2 AND restaurante_id = 10 AND tipo = 'SUBMISSAO_PENDENTE' AND referencia_id = 100" '1'
assert_sql "SELECT count(*) FROM \"notificacoes\" WHERE usuario_id = 1 AND restaurante_id = 10 AND referencia_id IS NULL" '2'
assert_sql "SELECT count(*) FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'notificacoes_usuario_id_restaurante_id_tipo_referencia_id_key'" '1'

set +e
unique_output=$(psql -c "INSERT INTO \"notificacoes\" (usuario_id, restaurante_id, tipo, mensagem, referencia_id) VALUES (1, 10, 'SUBMISSAO_PENDENTE', 'duplicate', 100);" 2>&1)
unique_status=$?
set -e
[[ $unique_status -ne 0 ]] || fail 'índice único aceitou duplicata com referencia_id'
[[ "$unique_output" == *'notificacoes_usuario_id_restaurante_id_tipo_referencia_id_key'* ]] || fail 'rejeição não veio do índice #83'

echo 'OK: notificacoes submissao historico migration PostgreSQL gate'
