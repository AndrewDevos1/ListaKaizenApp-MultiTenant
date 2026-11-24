CREATE TABLE "jornada_excecoes" (
  "id" SERIAL NOT NULL,
  "restaurante_id" INTEGER NOT NULL,
  "usuario_id" INTEGER NOT NULL,
  "data" DATE NOT NULL,
  "trabalha" BOOLEAN NOT NULL,
  "entrada_prevista" VARCHAR(5),
  "saida_prevista" VARCHAR(5),
  "chave_idempotencia" VARCHAR(120) NOT NULL,
  "criado_por_id" INTEGER NOT NULL,
  "cancelada_em" TIMESTAMP(3),
  "cancelada_por_id" INTEGER,
  "criado_em" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "jornada_excecoes_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "jornada_excecoes_restaurante_id_usuario_id_chave_idempotencia_key" UNIQUE ("restaurante_id", "usuario_id", "chave_idempotencia"),
  CONSTRAINT "jornada_excecoes_restaurante_id_usuario_id_data_key" UNIQUE ("restaurante_id", "usuario_id", "data")
);
CREATE INDEX "jornada_excecoes_restaurante_id_usuario_id_data_idx" ON "jornada_excecoes"("restaurante_id", "usuario_id", "data");
ALTER TABLE "jornada_excecoes" ADD CONSTRAINT "jornada_excecoes_restaurante_id_fkey" FOREIGN KEY ("restaurante_id") REFERENCES "restaurantes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "jornada_excecoes" ADD CONSTRAINT "jornada_excecoes_usuario_id_fkey" FOREIGN KEY ("usuario_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "jornada_excecoes" ADD CONSTRAINT "jornada_excecoes_criado_por_id_fkey" FOREIGN KEY ("criado_por_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "jornada_excecoes" ADD CONSTRAINT "jornada_excecoes_cancelada_por_id_fkey" FOREIGN KEY ("cancelada_por_id") REFERENCES "usuarios"("id") ON DELETE SET NULL ON UPDATE CASCADE;
