CREATE TABLE "amigo_secreto" (
  "id" SERIAL PRIMARY KEY,
  "restaurante_id" INTEGER NOT NULL REFERENCES "restaurantes"("id") ON DELETE RESTRICT,
  "actor_id" INTEGER NOT NULL REFERENCES "usuarios"("id") ON DELETE RESTRICT,
  "name" TEXT NOT NULL,
  "country_code" TEXT NOT NULL DEFAULT '55',
  "mode" TEXT NOT NULL DEFAULT 'random',
  "status" TEXT NOT NULL DEFAULT 'DRAFT',
  "participants" JSONB NOT NULL,
  "fixed" JSONB NOT NULL,
  "pairs" JSONB,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "finalized_at" TIMESTAMP(3),
  CONSTRAINT "amigo_secreto_mode_check" CHECK ("mode" IN ('random', 'manual', 'secret')),
  CONSTRAINT "amigo_secreto_status_check" CHECK ("status" IN ('DRAFT', 'FINAL'))
);
CREATE INDEX "amigo_secreto_restaurante_id_created_at_idx" ON "amigo_secreto"("restaurante_id", "created_at");
CREATE TABLE "amigo_secreto_revelacao" (
  "id" SERIAL PRIMARY KEY,
  "sorteio_id" INTEGER NOT NULL REFERENCES "amigo_secreto"("id") ON DELETE RESTRICT,
  "restaurante_id" INTEGER NOT NULL,
  "actor_id" INTEGER NOT NULL REFERENCES "usuarios"("id") ON DELETE RESTRICT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "amigo_secreto_revelacao_restaurante_id_created_at_idx" ON "amigo_secreto_revelacao"("restaurante_id", "created_at");
