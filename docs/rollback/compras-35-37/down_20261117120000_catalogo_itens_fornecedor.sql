-- Down da migration 20261117120000_catalogo_itens_fornecedor.
-- Executar por último, após down_20261117135000 e down_20261118200000.
-- Destrutivo: remove prévias de importação e metadados de catálogo; itens existentes permanecem.
BEGIN;
DROP TABLE IF EXISTS "catalogo_importacoes";
DROP TYPE IF EXISTS "StatusCatalogoImportacao";
DROP INDEX IF EXISTS "itens_restaurante_id_fornecedor_id_codigo_fornecedor_key";
DROP INDEX IF EXISTS "itens_restaurante_id_fornecedor_id_ativo_idx";
ALTER TABLE "itens"
  DROP COLUMN IF EXISTS "preco_atual",
  DROP COLUMN IF EXISTS "descricao",
  DROP COLUMN IF EXISTS "marca",
  DROP COLUMN IF EXISTS "codigo_fornecedor";
COMMIT;
