-- #81: recebimento com saldo transacional, idempotência e desfazer seguro.
ALTER TABLE "recebimentos"
  ADD COLUMN "chave_idempotencia" TEXT,
  ADD COLUMN "hash_confirmacao" TEXT,
  ADD COLUMN "saldo_aplicado_em" TIMESTAMP(3),
  ADD COLUMN "desfeito_em" TIMESTAMP(3),
  ADD COLUMN "desfeito_por_id" INTEGER;

ALTER TABLE "recebimento_itens"
  ADD COLUMN "lista_item_ref_id" INTEGER,
  ADD COLUMN "qtd_delta" DOUBLE PRECISION,
  ADD COLUMN "saldo_anterior" DOUBLE PRECISION,
  ADD COLUMN "saldo_posterior" DOUBLE PRECISION;

CREATE UNIQUE INDEX "recebimentos_restaurante_id_chave_idempotencia_key"
  ON "recebimentos"("restaurante_id", "chave_idempotencia");
CREATE UNIQUE INDEX "recebimento_itens_recebimento_id_lista_item_ref_id_key"
  ON "recebimento_itens"("recebimento_id", "lista_item_ref_id");

ALTER TABLE "recebimentos"
  ADD CONSTRAINT "recebimentos_desfeito_por_id_fkey"
  FOREIGN KEY ("desfeito_por_id") REFERENCES "usuarios"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "recebimento_itens"
  ADD CONSTRAINT "recebimento_itens_lista_item_ref_id_fkey"
  FOREIGN KEY ("lista_item_ref_id") REFERENCES "lista_item_ref"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Delta é tudo-ou-nada e positivo; recebimentos legados ficam com tudo NULL (sem saldo inventado).
ALTER TABLE "recebimento_itens" ADD CONSTRAINT "recebimento_itens_delta_consistente_check" CHECK (
  ("qtd_delta" IS NULL AND "saldo_anterior" IS NULL AND "saldo_posterior" IS NULL)
  OR ("qtd_delta" > 0 AND "saldo_anterior" IS NOT NULL AND "saldo_posterior" IS NOT NULL)
);

-- Imutabilidade: delta, saldos e marcador de ref não mudam após gravados
-- (a única exceção é o ref virar NULL via ON DELETE SET NULL).
CREATE OR REPLACE FUNCTION recebimento_itens_imutavel() RETURNS trigger AS $$
BEGIN
  IF NEW."qtd_delta" IS DISTINCT FROM OLD."qtd_delta"
     OR NEW."saldo_anterior" IS DISTINCT FROM OLD."saldo_anterior"
     OR NEW."saldo_posterior" IS DISTINCT FROM OLD."saldo_posterior"
     OR NEW."confirmado" IS DISTINCT FROM OLD."confirmado"
     OR NEW."pedido_id" IS DISTINCT FROM OLD."pedido_id"
     OR NEW."recebimento_id" IS DISTINCT FROM OLD."recebimento_id"
     OR (NEW."lista_item_ref_id" IS DISTINCT FROM OLD."lista_item_ref_id" AND NEW."lista_item_ref_id" IS NOT NULL)
  THEN
    RAISE EXCEPTION 'recebimento_itens: campos de delta são imutáveis' USING ERRCODE = '23000';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER recebimento_itens_imutavel_trg
  BEFORE UPDATE ON "recebimento_itens"
  FOR EACH ROW EXECUTE FUNCTION recebimento_itens_imutavel();

CREATE OR REPLACE FUNCTION recebimentos_imutavel() RETURNS trigger AS $$
BEGIN
  IF (OLD."chave_idempotencia" IS NOT NULL AND NEW."chave_idempotencia" IS DISTINCT FROM OLD."chave_idempotencia")
     OR (OLD."hash_confirmacao" IS NOT NULL AND NEW."hash_confirmacao" IS DISTINCT FROM OLD."hash_confirmacao")
     OR (OLD."saldo_aplicado_em" IS NOT NULL AND NEW."saldo_aplicado_em" IS DISTINCT FROM OLD."saldo_aplicado_em")
     OR (OLD."desfeito_em" IS NOT NULL AND NEW."desfeito_em" IS DISTINCT FROM OLD."desfeito_em")
     OR NEW."submissao_id" IS DISTINCT FROM OLD."submissao_id"
  THEN
    RAISE EXCEPTION 'recebimentos: marcadores de idempotência/desfazer são imutáveis' USING ERRCODE = '23000';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER recebimentos_imutavel_trg
  BEFORE UPDATE ON "recebimentos"
  FOR EACH ROW EXECUTE FUNCTION recebimentos_imutavel();
