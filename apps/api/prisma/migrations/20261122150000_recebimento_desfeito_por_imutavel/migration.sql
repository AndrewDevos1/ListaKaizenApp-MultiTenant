-- #81 follow-up: após desfazer, data e autor do desfazimento são auditáveis e imutáveis.
CREATE OR REPLACE FUNCTION recebimentos_imutavel() RETURNS trigger AS $$
BEGIN
  IF (OLD."chave_idempotencia" IS NOT NULL AND NEW."chave_idempotencia" IS DISTINCT FROM OLD."chave_idempotencia")
     OR (OLD."hash_confirmacao" IS NOT NULL AND NEW."hash_confirmacao" IS DISTINCT FROM OLD."hash_confirmacao")
     OR (OLD."saldo_aplicado_em" IS NOT NULL AND NEW."saldo_aplicado_em" IS DISTINCT FROM OLD."saldo_aplicado_em")
     OR (OLD."desfeito_em" IS NOT NULL AND (
       NEW."desfeito_em" IS DISTINCT FROM OLD."desfeito_em"
       OR NEW."desfeito_por_id" IS DISTINCT FROM OLD."desfeito_por_id"
     ))
     OR NEW."submissao_id" IS DISTINCT FROM OLD."submissao_id"
  THEN
    RAISE EXCEPTION 'recebimentos: marcadores de idempotência/desfazer são imutáveis' USING ERRCODE = '23000';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
