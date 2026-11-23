#!/usr/bin/env bash
# PostgreSQL descartável: migration #73, seed, diff, FKs e comprovante imutável.
set -euo pipefail
cd "$(dirname "$0")/.."
container="kaizen-contagem-sem-compra_test-$$"
password="contagem-sem-compra-$RANDOM-$RANDOM"
trap 'docker rm -fv "$container" >/dev/null 2>&1' EXIT
docker run -d --name "$container" --label owner=kaizen-contagem-sem-compra-test -e POSTGRES_PASSWORD="$password" -e POSTGRES_DB=contagem_sem_compra_test -p 127.0.0.1::5432 postgres:16-alpine >/dev/null
until docker exec "$container" pg_isready -U postgres -d contagem_sem_compra_test >/dev/null 2>&1; do sleep 1; done
port="$(docker port "$container" 5432/tcp | sed 's/.*://')"
encoded_password="$(node -p 'encodeURIComponent(process.argv[1])' "$password")"
export DATABASE_URL="postgresql://postgres:${encoded_password}@127.0.0.1:${port}/contagem_sem_compra_test?schema=public"
npx prisma migrate deploy
npx prisma generate >/dev/null
npx ts-node prisma/seed.ts >/dev/null
npx prisma migrate diff --from-url "$DATABASE_URL" --to-schema-datamodel prisma/schema.prisma --exit-code
docker exec -i -e PGPASSWORD="$password" "$container" psql -U postgres -d contagem_sem_compra_test -qAt -v ON_ERROR_STOP=1 <<'SQL' >/dev/null
DO $$
DECLARE
  expected_constraints text[] := ARRAY[
    'comprovantes_contagem_sem_compra_restaurante_id_fkey|r|r|false',
    'comprovantes_contagem_sem_compra_submissao_id_fkey|r|r|false',
    'comprovantes_contagem_sem_compra_usuario_id_fkey|r|r|false'
  ];
  actual_constraints text[];
  trigger_events text;
BEGIN
  SELECT array_agg(conname || '|' || confdeltype::text || '|' || confupdtype::text || '|' || condeferrable::text ORDER BY conname)
  INTO actual_constraints
  FROM pg_constraint
  WHERE conrelid = 'comprovantes_contagem_sem_compra'::regclass AND contype = 'f';
  IF actual_constraints IS DISTINCT FROM expected_constraints THEN
    RAISE EXCEPTION 'FKs de comprovantes_contagem_sem_compra inesperadas: %', actual_constraints;
  END IF;
  SELECT string_agg(event_manipulation, ',' ORDER BY event_manipulation)
  INTO trigger_events
  FROM information_schema.triggers
  WHERE event_object_schema = 'public'
    AND event_object_table = 'comprovantes_contagem_sem_compra'
    AND trigger_name = 'comprovante_contagem_sem_compra_imutavel';
  IF trigger_events IS DISTINCT FROM 'DELETE,UPDATE' THEN
    RAISE EXCEPTION 'trigger comprovante_contagem_sem_compra_imutavel inesperada: %', trigger_events;
  END IF;
END $$;
SQL
id="$(docker exec -i -e PGPASSWORD="$password" "$container" psql -U postgres -d contagem_sem_compra_test -qAt -v ON_ERROR_STOP=1 <<'SQL'
WITH dados AS (
  SELECT s.id submissao_id, s.restaurante_id, s.usuario_id
  FROM submissoes s
  LIMIT 1
), inserted AS (
  INSERT INTO comprovantes_contagem_sem_compra (submissao_id, restaurante_id, usuario_id, snapshot)
  SELECT submissao_id, restaurante_id, usuario_id, '{"teste":"trigger"}'::jsonb FROM dados
  RETURNING id
)
SELECT id FROM inserted;
SQL
)"
[ -n "$id" ]
if docker exec -e PGPASSWORD="$password" "$container" psql -U postgres -d contagem_sem_compra_test -qAt -v ON_ERROR_STOP=1 -c "UPDATE comprovantes_contagem_sem_compra SET snapshot = '{\"mutado\":true}'::jsonb WHERE id = $id" >/dev/null 2>&1; then
  echo 'ERRO: trigger permitiu UPDATE de comprovante' >&2; exit 1
fi
if docker exec -e PGPASSWORD="$password" "$container" psql -U postgres -d contagem_sem_compra_test -qAt -v ON_ERROR_STOP=1 -c "DELETE FROM comprovantes_contagem_sem_compra WHERE id = $id" >/dev/null 2>&1; then
  echo 'ERRO: trigger permitiu DELETE de comprovante' >&2; exit 1
fi
echo 'OK: fresh migrate+generate+seed+diff; FKs RESTRICT; trigger rejeitou UPDATE e DELETE'
