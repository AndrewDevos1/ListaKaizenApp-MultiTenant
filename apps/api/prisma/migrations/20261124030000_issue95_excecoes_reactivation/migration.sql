ALTER TABLE "jornada_excecoes" DROP CONSTRAINT "jornada_excecoes_restaurante_id_usuario_id_data_key";
CREATE UNIQUE INDEX "jornada_excecoes_ativa_por_data_key" ON "jornada_excecoes"("restaurante_id", "usuario_id", "data") WHERE "cancelada_em" IS NULL;
ALTER TABLE "jornada_excecoes" ADD CONSTRAINT "jornada_excecoes_horarios_check" CHECK (
  (NOT "trabalha" AND "entrada_prevista" IS NULL AND "saida_prevista" IS NULL)
  OR ("trabalha" AND "entrada_prevista" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' AND "saida_prevista" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' AND "entrada_prevista" <> "saida_prevista")
);
ALTER TABLE "dias_escala_trabalho" DROP CONSTRAINT IF EXISTS "dias_escala_trabalho_horarios_check";
ALTER TABLE "dias_escala_trabalho" ADD CONSTRAINT "dias_escala_trabalho_horarios_check" CHECK (
  (NOT "trabalha" AND "entrada_prevista" IS NULL AND "saida_prevista" IS NULL)
  OR ("trabalha" AND "entrada_prevista" IS NOT NULL AND "saida_prevista" IS NOT NULL AND "entrada_prevista" <> "saida_prevista")
);
