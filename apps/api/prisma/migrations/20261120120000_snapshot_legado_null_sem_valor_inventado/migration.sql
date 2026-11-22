-- Snapshot legado sem fonte imutável não recebe preço inventado nem preço atual de catálogo.
ALTER TABLE "entregas_epi_itens" ALTER COLUMN "valor_referencia_snapshot" DROP NOT NULL;
UPDATE "entregas_epi_itens" SET "valor_referencia_snapshot" = NULL WHERE "valor_referencia_snapshot" = 0;

ALTER TABLE "custodias_epi_itens" ALTER COLUMN "valor_referencia_snapshot" DROP NOT NULL;
UPDATE "custodias_epi_itens" custodia
SET "valor_referencia_snapshot" = NULL
FROM "entregas_epi_itens" item
WHERE item."id" = custodia."entrega_item_id"
  AND item."valor_referencia_snapshot" IS NULL;

-- Termos já assinados exigem saneamento manual auditado antes do deploy.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM "entregas_epi_itens" item
    JOIN "entregas_epi" entrega ON entrega."id" = item."entrega_id"
    JOIN "aceites_termos_epi" aceite ON aceite."entrega_id" = entrega."id"
    WHERE item."valor_referencia_snapshot" IS NULL
       OR item."valor_referencia_snapshot" <= 0
  ) THEN
    RAISE EXCEPTION 'snapshot EPI inválido em termo assinado requer saneamento manual';
  END IF;
END $$;
