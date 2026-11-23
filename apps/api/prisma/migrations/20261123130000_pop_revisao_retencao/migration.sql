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

CREATE FUNCTION prevent_pop_execution_history_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'POP execution history is immutable';
END;
$$;
CREATE TRIGGER prevent_pop_execution_history_mutation
  BEFORE UPDATE OR DELETE ON "pop_lista_execucao_historico"
  FOR EACH ROW EXECUTE FUNCTION prevent_pop_execution_history_mutation();
