CREATE EXTENSION IF NOT EXISTS btree_gist;

CREATE TABLE "modelos_jornada" (
  "id" SERIAL NOT NULL,
  "restaurante_id" INTEGER NOT NULL,
  "criado_por_id" INTEGER NOT NULL,
  "nome" VARCHAR(120) NOT NULL,
  "versao" INTEGER NOT NULL DEFAULT 1,
  "ativo" BOOLEAN NOT NULL DEFAULT true,
  "criado_em" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "atualizado_em" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "modelos_jornada_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "dias_modelo_jornada" (
  "id" SERIAL NOT NULL,
  "modelo_id" INTEGER NOT NULL,
  "dia_semana" INTEGER NOT NULL,
  "trabalha" BOOLEAN NOT NULL DEFAULT false,
  "entrada_prevista" VARCHAR(5),
  "saida_prevista" VARCHAR(5),
  "intervalo_inicio" VARCHAR(5),
  "intervalo_fim" VARCHAR(5),
  CONSTRAINT "dias_modelo_jornada_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "dias_modelo_jornada_dia_check" CHECK ("dia_semana" BETWEEN 0 AND 6)
);
CREATE TABLE "atribuicoes_jornada" (
  "id" SERIAL NOT NULL,
  "restaurante_id" INTEGER NOT NULL,
  "usuario_id" INTEGER NOT NULL,
  "modelo_id" INTEGER NOT NULL,
  "modelo_versao" INTEGER NOT NULL,
  "vigencia_inicio" DATE NOT NULL,
  "vigencia_fim" DATE,
  "chave_idempotencia" VARCHAR(120) NOT NULL,
  "criado_por_id" INTEGER NOT NULL,
  "criado_em" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "atribuicoes_jornada_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "atribuicoes_jornada_vigencia_check" CHECK ("vigencia_fim" IS NULL OR "vigencia_fim" >= "vigencia_inicio")
);
CREATE TABLE "dias_atribuicao_jornada" (
  "id" SERIAL NOT NULL,
  "atribuicao_id" INTEGER NOT NULL,
  "dia_semana" INTEGER NOT NULL,
  "trabalha" BOOLEAN NOT NULL DEFAULT false,
  "entrada_prevista" VARCHAR(5),
  "saida_prevista" VARCHAR(5),
  "intervalo_inicio" VARCHAR(5),
  "intervalo_fim" VARCHAR(5),
  CONSTRAINT "dias_atribuicao_jornada_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "dias_atribuicao_jornada_dia_check" CHECK ("dia_semana" BETWEEN 0 AND 6)
);
CREATE INDEX "modelos_jornada_restaurante_id_ativo_idx" ON "modelos_jornada"("restaurante_id", "ativo");
CREATE INDEX "atribuicoes_jornada_restaurante_id_usuario_id_vigencia_inic_idx" ON "atribuicoes_jornada"("restaurante_id", "usuario_id", "vigencia_inicio");
CREATE UNIQUE INDEX "dias_modelo_jornada_modelo_id_dia_semana_key" ON "dias_modelo_jornada"("modelo_id", "dia_semana");
CREATE UNIQUE INDEX "dias_atribuicao_jornada_atribuicao_id_dia_semana_key" ON "dias_atribuicao_jornada"("atribuicao_id", "dia_semana");
CREATE UNIQUE INDEX "atribuicoes_jornada_restaurante_id_usuario_id_chave_idempot_key" ON "atribuicoes_jornada"("restaurante_id", "usuario_id", "chave_idempotencia");
ALTER TABLE "modelos_jornada" ADD CONSTRAINT "modelos_jornada_restaurante_id_fkey" FOREIGN KEY ("restaurante_id") REFERENCES "restaurantes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "modelos_jornada" ADD CONSTRAINT "modelos_jornada_criado_por_id_fkey" FOREIGN KEY ("criado_por_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "dias_modelo_jornada" ADD CONSTRAINT "dias_modelo_jornada_modelo_id_fkey" FOREIGN KEY ("modelo_id") REFERENCES "modelos_jornada"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "atribuicoes_jornada" ADD CONSTRAINT "atribuicoes_jornada_restaurante_id_fkey" FOREIGN KEY ("restaurante_id") REFERENCES "restaurantes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "atribuicoes_jornada" ADD CONSTRAINT "atribuicoes_jornada_usuario_id_fkey" FOREIGN KEY ("usuario_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "atribuicoes_jornada" ADD CONSTRAINT "atribuicoes_jornada_modelo_id_fkey" FOREIGN KEY ("modelo_id") REFERENCES "modelos_jornada"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "atribuicoes_jornada" ADD CONSTRAINT "atribuicoes_jornada_criado_por_id_fkey" FOREIGN KEY ("criado_por_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "dias_atribuicao_jornada" ADD CONSTRAINT "dias_atribuicao_jornada_atribuicao_id_fkey" FOREIGN KEY ("atribuicao_id") REFERENCES "atribuicoes_jornada"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "atribuicoes_jornada" ADD CONSTRAINT "atribuicoes_jornada_sem_sobreposicao" EXCLUDE USING gist (
  "restaurante_id" WITH =,
  "usuario_id" WITH =,
  daterange("vigencia_inicio", COALESCE("vigencia_fim" + 1, 'infinity'::date), '[)') WITH &&
);

CREATE TABLE "lotes_atribuicao_jornada" (
  "id" SERIAL NOT NULL,
  "restaurante_id" INTEGER NOT NULL,
  "chave_idempotencia" VARCHAR(120) NOT NULL,
  "payload_hash" CHAR(64) NOT NULL,
  "criado_em" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "lotes_atribuicao_jornada_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "lotes_atribuicao_jornada_restaurante_id_chave_idempotencia_key" UNIQUE ("restaurante_id", "chave_idempotencia"),
  CONSTRAINT "lotes_atribuicao_jornada_restaurante_id_fkey" FOREIGN KEY ("restaurante_id") REFERENCES "restaurantes"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "modelos_jornada_restaurante_id_nome_versao_key" ON "modelos_jornada"("restaurante_id", "nome", "versao");
CREATE UNIQUE INDEX "modelos_jornada_um_ativo_por_linha" ON "modelos_jornada"("restaurante_id", "nome") WHERE "ativo";
