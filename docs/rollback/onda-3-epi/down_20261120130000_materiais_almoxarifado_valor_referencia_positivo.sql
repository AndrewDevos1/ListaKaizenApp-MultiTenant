BEGIN;
-- Down removes only the forward CHECK. It never converts invalid historical values.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM "materiais_almoxarifado"
    WHERE "valor_referencia" <= 0
  ) THEN
    RAISE EXCEPTION 'rollback 20261120130000 bloqueado: valor_referencia <= 0 requer saneamento manual auditado; nenhum dado foi alterado';
  END IF;
END $$;

ALTER TABLE "materiais_almoxarifado"
  DROP CONSTRAINT "materiais_almoxarifado_valor_referencia_positivo";
COMMIT;
