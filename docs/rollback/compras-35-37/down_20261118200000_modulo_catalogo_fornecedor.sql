-- Down da migration 20261118200000_modulo_catalogo_fornecedor.
-- Perde apenas o valor da flag por restaurante; catálogo/histórico permanecem intactos.
-- Executar ANTES dos demais down de compras-35-37 (ordem inversa). Depois: prisma migrate resolve --rolled-back 20261118200000_modulo_catalogo_fornecedor
BEGIN;
ALTER TABLE "restaurantes" DROP COLUMN "modulo_catalogo_fornecedor";
COMMIT;
