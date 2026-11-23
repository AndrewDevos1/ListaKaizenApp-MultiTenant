#!/usr/bin/env bash
# PostgreSQL descartável: migration, seed, schema diff e imutabilidade do audit.
set -euo pipefail
cd "$(dirname "$0")/.."
container="kaizen-ponto-correcoes_test-$$"
password="ponto-correcoes-$RANDOM-$RANDOM"
trap 'docker rm -fv "$container" >/dev/null 2>&1' EXIT
docker run -d --name "$container" --label owner=kaizen-ponto-correcoes-test -e POSTGRES_PASSWORD="$password" -e POSTGRES_DB=ponto_correcoes_test -p 127.0.0.1::5432 postgres:16-alpine >/dev/null
until docker exec "$container" pg_isready -U postgres -d ponto_correcoes_test >/dev/null 2>&1; do sleep 1; done
sleep 2
port="$(docker port "$container" 5432/tcp | sed 's/.*://')"
encoded_password="$(node -p 'encodeURIComponent(process.argv[1])' "$password")"
export DATABASE_URL="postgresql://postgres:${encoded_password}@127.0.0.1:${port}/ponto_correcoes_test?schema=public"
npx prisma migrate deploy
npx ts-node prisma/seed.ts >/dev/null
npx prisma migrate diff --from-url "$DATABASE_URL" --to-schema-datamodel prisma/schema.prisma --exit-code
id="$(docker exec -i -e PGPASSWORD="$password" "$container" psql -U postgres -d ponto_correcoes_test -qAt -v ON_ERROR_STOP=1 <<'SQL'
WITH inserted AS (
  INSERT INTO correcoes_ponto (restaurante_id, ator_id, acao, motivo)
  SELECT r.id, u.id, 'TESTE_TRIGGER', 'prova PostgreSQL real'
  FROM restaurantes r CROSS JOIN usuarios u
  WHERE u.restaurante_id IS NULL
  LIMIT 1
  RETURNING id
)
SELECT id FROM inserted;
SQL
)"
[ -n "$id" ]
if docker exec -e PGPASSWORD="$password" "$container" psql -U postgres -d ponto_correcoes_test -qAt -v ON_ERROR_STOP=1 -c "UPDATE correcoes_ponto SET motivo = 'mutado' WHERE id = $id" >/dev/null 2>&1; then
  echo 'ERRO: trigger permitiu UPDATE de correcoes_ponto' >&2; exit 1
fi
if docker exec -e PGPASSWORD="$password" "$container" psql -U postgres -d ponto_correcoes_test -qAt -v ON_ERROR_STOP=1 -c "DELETE FROM correcoes_ponto WHERE id = $id" >/dev/null 2>&1; then
  echo 'ERRO: trigger permitiu DELETE de correcoes_ponto' >&2; exit 1
fi
echo 'OK: fresh migrate+seed+diff; trigger rejeitou UPDATE e DELETE de correcoes_ponto'
