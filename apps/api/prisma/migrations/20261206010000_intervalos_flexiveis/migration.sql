CREATE TYPE "ModalidadeIntervalo" AS ENUM ('SEM_INTERVALO', 'HORARIO_PLANEJADO', 'DURACAO_FLEXIVEL');

ALTER TABLE "dias_modelo_jornada"
  ADD COLUMN "modalidade_intervalo" "ModalidadeIntervalo" NOT NULL DEFAULT 'SEM_INTERVALO',
  ADD COLUMN "intervalo_minimo_minutos" INTEGER,
  ADD COLUMN "intervalo_referencia_minutos" INTEGER,
  ADD COLUMN "intervalo_maximo_minutos" INTEGER;

ALTER TABLE "dias_atribuicao_jornada"
  ADD COLUMN "modalidade_intervalo" "ModalidadeIntervalo" NOT NULL DEFAULT 'SEM_INTERVALO',
  ADD COLUMN "intervalo_minimo_minutos" INTEGER,
  ADD COLUMN "intervalo_referencia_minutos" INTEGER,
  ADD COLUMN "intervalo_maximo_minutos" INTEGER;

UPDATE "dias_modelo_jornada" SET "modalidade_intervalo" = 'HORARIO_PLANEJADO' WHERE "intervalo_inicio" IS NOT NULL AND "intervalo_fim" IS NOT NULL;
UPDATE "dias_atribuicao_jornada" SET "modalidade_intervalo" = 'HORARIO_PLANEJADO' WHERE "intervalo_inicio" IS NOT NULL AND "intervalo_fim" IS NOT NULL;
