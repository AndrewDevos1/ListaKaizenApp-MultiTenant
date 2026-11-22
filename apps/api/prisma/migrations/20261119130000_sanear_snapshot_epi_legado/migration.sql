-- Registro de auditoria para saneamento manual com fonte histórica imutável.
CREATE TABLE "saneamentos_snapshot_valor_epi" (
  "id" SERIAL PRIMARY KEY,
  "entrega_item_id" INTEGER NOT NULL UNIQUE,
  "valor_anterior" DECIMAL(14,2) NOT NULL,
  "valor_saneado" DECIMAL(14,2) NOT NULL,
  "fonte" TEXT NOT NULL,
  "saneado_em" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Nunca reidrate pelo preço atual: snapshot zero assinado requer saneamento manual auditado.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM "entregas_epi_itens" item
    JOIN "entregas_epi" entrega ON entrega."id" = item."entrega_id"
    JOIN "aceites_termos_epi" aceite ON aceite."entrega_id" = entrega."id"
    WHERE item."valor_referencia_snapshot" <= 0
  ) THEN
    RAISE EXCEPTION 'snapshot EPI inválido em termo assinado requer saneamento manual';
  END IF;
END $$;
