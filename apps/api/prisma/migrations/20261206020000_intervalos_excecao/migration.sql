ALTER TABLE "jornada_excecoes"
  ADD COLUMN "modalidade_intervalo" "ModalidadeIntervalo" NOT NULL DEFAULT 'SEM_INTERVALO',
  ADD COLUMN "intervalo_inicio" VARCHAR(5),
  ADD COLUMN "intervalo_fim" VARCHAR(5),
  ADD COLUMN "intervalo_minimo_minutos" INTEGER,
  ADD COLUMN "intervalo_referencia_minutos" INTEGER,
  ADD COLUMN "intervalo_maximo_minutos" INTEGER;
