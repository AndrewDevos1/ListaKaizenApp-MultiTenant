-- Flag própria por restaurante para catálogo por fornecedor + histórico de preços (#35/#36).
-- Desligada por padrão: restaurantes existentes ficam com o catálogo bloqueado até habilitação explícita.
ALTER TABLE "restaurantes"
  ADD COLUMN "modulo_catalogo_fornecedor" BOOLEAN NOT NULL DEFAULT false;
