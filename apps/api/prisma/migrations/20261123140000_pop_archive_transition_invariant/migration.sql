CREATE OR REPLACE FUNCTION guard_pop_execution_update() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD."arquivada" IS DISTINCT FROM NEW."arquivada" THEN
    IF (to_jsonb(NEW) - ARRAY['arquivada', 'arquivada_em', 'atualizado_em'])
         IS DISTINCT FROM (to_jsonb(OLD) - ARRAY['arquivada', 'arquivada_em', 'atualizado_em'])
       OR NEW."status" NOT IN ('CONCLUIDO', 'CANCELADO')
       OR (NEW."arquivada" AND NEW."arquivada_em" IS NULL)
       OR (NOT NEW."arquivada" AND NEW."arquivada_em" IS NOT NULL) THEN
      RAISE EXCEPTION 'POP execution archive transition is invalid';
    END IF;
    RETURN NEW;
  END IF;
  IF OLD."arquivada_em" IS DISTINCT FROM NEW."arquivada_em" THEN
    RAISE EXCEPTION 'POP execution archive metadata is immutable';
  END IF;
  IF OLD."status" = 'EM_ANDAMENTO'
     AND NEW."status" IN ('CONCLUIDO', 'CANCELADO')
     AND (to_jsonb(NEW) - ARRAY['status', 'concluido_em', 'atualizado_em'])
         IS NOT DISTINCT FROM (to_jsonb(OLD) - ARRAY['status', 'concluido_em', 'atualizado_em']) THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'POP execution evidence is immutable';
END;
$$;
