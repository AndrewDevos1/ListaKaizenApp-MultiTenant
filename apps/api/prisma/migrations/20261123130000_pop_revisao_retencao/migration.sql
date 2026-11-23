ALTER TABLE "pop_lista_execucoes"
  ADD COLUMN "arquivada" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "arquivada_em" TIMESTAMP(3);

CREATE TABLE "pop_lista_execucao_historico" (
  "id" SERIAL NOT NULL,
  "execucao_id" INTEGER NOT NULL,
  "restaurante_id" INTEGER NOT NULL,
  "administrador_id" INTEGER NOT NULL,
  "acao" TEXT NOT NULL,
  "observacao" TEXT,
  "criado_em" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "pop_lista_execucao_historico_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "pop_lista_execucao_historico_execucao_id_criado_em_idx"
  ON "pop_lista_execucao_historico"("execucao_id", "criado_em");

ALTER TABLE "pop_lista_execucao_historico"
  ADD CONSTRAINT "pop_lista_execucao_historico_execucao_id_fkey"
  FOREIGN KEY ("execucao_id") REFERENCES "pop_lista_execucoes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "pop_lista_execucao_historico"
  ADD CONSTRAINT "pop_lista_execucao_historico_administrador_id_fkey"
  FOREIGN KEY ("administrador_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "pop_lista_execucao_itens"
  DROP CONSTRAINT "pop_lista_execucao_itens_execucao_id_fkey",
  ADD CONSTRAINT "pop_lista_execucao_itens_execucao_id_fkey"
    FOREIGN KEY ("execucao_id") REFERENCES "pop_lista_execucoes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "pop_lista_execucao_item_historico"
  DROP CONSTRAINT "pop_lista_execucao_item_historico_item_id_fkey",
  ADD CONSTRAINT "pop_lista_execucao_item_historico_item_id_fkey"
    FOREIGN KEY ("item_id") REFERENCES "pop_lista_execucao_itens"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE FUNCTION prevent_pop_execution_delete() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'POP execution evidence cannot be deleted';
END;
$$;

CREATE FUNCTION guard_pop_execution_update() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF current_setting('app.pop_archive_transition', true) = 'on'
     AND (to_jsonb(NEW) - ARRAY['arquivada', 'arquivada_em', 'atualizado_em'])
       IS NOT DISTINCT FROM (to_jsonb(OLD) - ARRAY['arquivada', 'arquivada_em', 'atualizado_em']) THEN
    RETURN NEW;
  END IF;
  IF OLD."arquivada" OR OLD."status" <> 'EM_ANDAMENTO' THEN
    RAISE EXCEPTION 'POP execution evidence is immutable';
  END IF;
  IF NEW."status" IN ('CONCLUIDO', 'CANCELADO') AND OLD."status" = 'EM_ANDAMENTO' THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'POP execution update is invalid';
END;
$$;

CREATE FUNCTION guard_pop_execution_item_update() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE execution_status "StatusPOPExecucao"; execution_archived BOOLEAN;
BEGIN
  SELECT "status", "arquivada" INTO execution_status, execution_archived
  FROM "pop_lista_execucoes" WHERE "id" = OLD."execucao_id";
  IF execution_status <> 'EM_ANDAMENTO' OR execution_archived THEN
    RAISE EXCEPTION 'POP execution item evidence is immutable';
  END IF;
  RETURN NEW;
END;
$$;

CREATE FUNCTION prevent_pop_history_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'POP execution history is immutable';
END;
$$;

CREATE TRIGGER prevent_pop_execution_delete BEFORE DELETE ON "pop_lista_execucoes"
  FOR EACH ROW EXECUTE FUNCTION prevent_pop_execution_delete();
CREATE TRIGGER guard_pop_execution_update BEFORE UPDATE ON "pop_lista_execucoes"
  FOR EACH ROW EXECUTE FUNCTION guard_pop_execution_update();
CREATE TRIGGER prevent_pop_execution_item_delete BEFORE DELETE ON "pop_lista_execucao_itens"
  FOR EACH ROW EXECUTE FUNCTION prevent_pop_execution_delete();
CREATE TRIGGER guard_pop_execution_item_update BEFORE UPDATE ON "pop_lista_execucao_itens"
  FOR EACH ROW EXECUTE FUNCTION guard_pop_execution_item_update();
CREATE TRIGGER prevent_pop_execution_item_history_mutation BEFORE UPDATE OR DELETE ON "pop_lista_execucao_item_historico"
  FOR EACH ROW EXECUTE FUNCTION prevent_pop_history_mutation();
CREATE TRIGGER prevent_pop_execution_history_mutation BEFORE UPDATE OR DELETE ON "pop_lista_execucao_historico"
  FOR EACH ROW EXECUTE FUNCTION prevent_pop_history_mutation();
