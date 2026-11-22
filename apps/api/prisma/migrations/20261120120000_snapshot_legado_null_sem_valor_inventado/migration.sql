-- Snapshot legado sem fonte histórica imutável permanece NULL; nunca use catálogo atual nem R$0.
ALTER TABLE "entregas_epi_itens" ALTER COLUMN "valor_referencia_snapshot" DROP NOT NULL;
ALTER TABLE "custodias_epi_itens" ALTER COLUMN "valor_referencia_snapshot" DROP NOT NULL;

-- Zero era o sentinela da migration histórica; torná-lo NULL evita valor inventado.
UPDATE "entregas_epi_itens"
SET "valor_referencia_snapshot" = NULL
WHERE "valor_referencia_snapshot" = 0;
UPDATE "custodias_epi_itens"
SET "valor_referencia_snapshot" = NULL
WHERE "valor_referencia_snapshot" = 0;

-- Termo/documento assinado não pode continuar com snapshot ausente ou inválido.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM "entregas_epi_itens" item
    JOIN "aceites_termos_epi" aceite ON aceite."entrega_id" = item."entrega_id"
    WHERE item."valor_referencia_snapshot" IS NULL
       OR item."valor_referencia_snapshot" <= 0
  ) THEN
    RAISE EXCEPTION 'snapshot EPI inválido em termo assinado requer saneamento manual auditado com fonte histórica imutável';
  END IF;
END $$;

-- Custódia não assinada só recebe o snapshot histórico positivo da própria entrega.
UPDATE "custodias_epi_itens" custodia
SET "valor_referencia_snapshot" = item."valor_referencia_snapshot"
FROM "entregas_epi_itens" item
WHERE item."id" = custodia."entrega_item_id"
  AND custodia."valor_referencia_snapshot" IS NULL
  AND item."valor_referencia_snapshot" > 0
  AND NOT EXISTS (
    SELECT 1
    FROM "aceites_termos_epi" aceite
    WHERE aceite."entrega_id" = item."entrega_id"
  );
