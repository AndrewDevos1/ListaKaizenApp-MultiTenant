BEGIN;
-- Semântica irreversível: NULL legado não pode ser convertido novamente em R$0.
-- Reverte apenas a nulabilidade; requer saneamento manual antes se houver NULL.
ALTER TABLE "custodias_epi_itens" ALTER COLUMN "valor_referencia_snapshot" SET NOT NULL;
ALTER TABLE "entregas_epi_itens" ALTER COLUMN "valor_referencia_snapshot" SET NOT NULL;
COMMIT;
