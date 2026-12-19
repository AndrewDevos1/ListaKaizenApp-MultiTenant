CREATE TABLE "amigo_secreto_envio" (
  "id" SERIAL PRIMARY KEY,
  "restaurante_id" INTEGER NOT NULL REFERENCES "restaurantes"("id") ON DELETE RESTRICT,
  "sorteio_id" INTEGER NOT NULL UNIQUE REFERENCES "amigo_secreto"("id") ON DELETE RESTRICT,
  "actor_id" INTEGER NOT NULL REFERENCES "usuarios"("id") ON DELETE RESTRICT,
  "status" TEXT NOT NULL DEFAULT 'RUNNING' CHECK ("status" IN ('RUNNING','PAUSED','CANCELLED')),
  "interval_seconds" INTEGER NOT NULL DEFAULT 60 CHECK ("interval_seconds" >= 60),
  "next_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "amigo_secreto_envio_due_idx" ON "amigo_secreto_envio"("status", "next_at");
CREATE TABLE "amigo_secreto_envio_item" (
  "id" SERIAL PRIMARY KEY,
  "envio_id" INTEGER NOT NULL REFERENCES "amigo_secreto_envio"("id") ON DELETE RESTRICT,
  "restaurante_id" INTEGER NOT NULL,
  "sorteio_id" INTEGER NOT NULL,
  "giver_id" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'PENDING' CHECK ("status" IN ('PENDING','IN_FLIGHT','SENT','FAILED','AMBIGUOUS','CANCELLED')),
  "attempts" INTEGER NOT NULL DEFAULT 0 CHECK ("attempts" BETWEEN 0 AND 3),
  "claimed_at" TIMESTAMP(3),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE ("sorteio_id", "giver_id")
);
CREATE INDEX "amigo_secreto_envio_item_pending_idx" ON "amigo_secreto_envio_item"("envio_id", "status", "id");
