-- Prisma schema cannot express CHECK constraints; this database constraint protects direct SQL too.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM "materiais_almoxarifado"
    WHERE "valor_referencia" <= 0
  ) THEN
    RAISE EXCEPTION 'materiais_almoxarifado.valor_referencia <= 0 requer saneamento manual auditado; nenhum valor foi alterado';
  END IF;
END $$;

ALTER TABLE "materiais_almoxarifado"
  ADD CONSTRAINT "materiais_almoxarifado_valor_referencia_positivo"
  CHECK ("valor_referencia" > 0);
