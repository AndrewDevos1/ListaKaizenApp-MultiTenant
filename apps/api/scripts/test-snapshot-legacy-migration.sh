#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
root=$(git rev-parse --show-toplevel)
published=apps/api/prisma/migrations/20261119120000_custodia_valor_referencia_snapshot/migration.sql
candidate=apps/api/prisma/migrations/20261120120000_snapshot_legado_null_sem_valor_inventado/migration.sql
down=docs/rollback/onda-3-epi/down_20261120120000_snapshot_legado_null_sem_valor_inventado.sql
expected=$(mktemp)
trap 'rm -f "$expected"' EXIT
git show b369460:"$published" > "$expected"
cmp -s "$expected" "$root/$published" || { echo 'FAIL: published migration differs from b369460'; exit 1; }
! grep -Fq 'materiais_almoxarifado' "$root/$candidate" || { echo 'FAIL: corrective migration reads current catalogue'; exit 1; }
! grep -Eq 'SET[[:space:]]+"valor_referencia_snapshot"[[:space:]]*=[[:space:]]*0' "$root/$candidate" || { echo 'FAIL: corrective migration invents R$0'; exit 1; }
grep -Fq 'DROP NOT NULL' "$root/$candidate" || { echo 'FAIL: snapshots must become nullable'; exit 1; }
grep -Fq 'snapshot EPI inválido em termo assinado requer saneamento manual auditado com fonte histórica imutável' "$root/$candidate" || { echo 'FAIL: signed invalid snapshot must abort explicitly'; exit 1; }
grep -Eq 'valor_referencia_snapshot" > 0' "$root/$candidate" || { echo 'FAIL: unsigned custody may only copy a positive snapshot'; exit 1; }
grep -Fq 'RAISE EXCEPTION' "$root/$down" || { echo 'FAIL: down must fail explicitly before SET NOT NULL'; exit 1; }

echo 'OK: snapshot migration invariants'
