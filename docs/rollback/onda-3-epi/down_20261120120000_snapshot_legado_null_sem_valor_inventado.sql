BEGIN;
-- Não converte nem descarta NULL/zero histórico. Down só é seguro após saneamento manual auditado.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM "entregas_epi_itens"
    WHERE "valor_referencia_snapshot" IS NULL OR "valor_referencia_snapshot" <= 0
  ) OR EXISTS (
    SELECT 1 FROM "custodias_epi_itens"
    WHERE "valor_referencia_snapshot" IS NULL OR "valor_referencia_snapshot" <= 0
  ) THEN
    RAISE EXCEPTION 'rollback 20261120120000 bloqueado: snapshots NULL/zero exigem saneamento manual auditado; nenhum dado foi convertido';
  END IF;
END $$;
ALTER TABLE "custodias_epi_itens" ALTER COLUMN "valor_referencia_snapshot" SET NOT NULL;
ALTER TABLE "entregas_epi_itens" ALTER COLUMN "valor_referencia_snapshot" SET NOT NULL;
COMMIT;
