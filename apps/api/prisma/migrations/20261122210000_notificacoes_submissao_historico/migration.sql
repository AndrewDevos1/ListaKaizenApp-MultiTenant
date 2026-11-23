-- Mantém a ocorrência histórica canônica por chave: criado_em mais antigo, depois menor id.
-- referencia_id NULL não participa: o índice único do PostgreSQL também permite esses casos.
WITH classificadas AS (
  SELECT
    "id",
    bool_or("lida") OVER (
      PARTITION BY "usuario_id", "restaurante_id", "tipo", "referencia_id"
    ) AS "alguma_lida",
    row_number() OVER (
      PARTITION BY "usuario_id", "restaurante_id", "tipo", "referencia_id"
      ORDER BY "criado_em", "id"
    ) AS "ordem"
  FROM "notificacoes"
  WHERE "referencia_id" IS NOT NULL
)
UPDATE "notificacoes" AS notificacao
SET "lida" = classificadas."alguma_lida"
FROM classificadas
WHERE notificacao."id" = classificadas."id"
  AND classificadas."ordem" = 1;

WITH classificadas AS (
  SELECT
    "id",
    row_number() OVER (
      PARTITION BY "usuario_id", "restaurante_id", "tipo", "referencia_id"
      ORDER BY "criado_em", "id"
    ) AS "ordem"
  FROM "notificacoes"
  WHERE "referencia_id" IS NOT NULL
)
DELETE FROM "notificacoes" AS notificacao
USING classificadas
WHERE notificacao."id" = classificadas."id"
  AND classificadas."ordem" > 1;

CREATE UNIQUE INDEX "notificacoes_usuario_id_restaurante_id_tipo_referencia_id_key"
ON "notificacoes"("usuario_id", "restaurante_id", "tipo", "referencia_id");

CREATE INDEX "notificacoes_usuario_id_restaurante_id_criado_em_id_idx"
ON "notificacoes"("usuario_id", "restaurante_id", "criado_em", "id");
