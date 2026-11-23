CREATE TABLE "pop_lista_execucoes" (
  "id" SERIAL NOT NULL, "lista_id" INTEGER NOT NULL, "usuario_id" INTEGER NOT NULL, "restaurante_id" INTEGER NOT NULL,
  "status" "StatusPOPExecucao" NOT NULL DEFAULT 'EM_ANDAMENTO', "concluido_em" TIMESTAMP(3), "snapshot" JSONB NOT NULL,
  "criado_em" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "atualizado_em" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "pop_lista_execucoes_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "pop_lista_execucao_itens" (
  "id" SERIAL NOT NULL, "execucao_id" INTEGER NOT NULL, "template_id" INTEGER NOT NULL, "obrigatoria" BOOLEAN NOT NULL, "ordem" INTEGER NOT NULL,
  "snapshot" JSONB NOT NULL, "concluido" BOOLEAN NOT NULL DEFAULT false, "medicao" DECIMAL(12,3), "unidade" TEXT, "desvio" TEXT, "acao_corretiva" TEXT,
  "criado_em" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "atualizado_em" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "pop_lista_execucao_itens_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "pop_lista_execucao_item_historico" (
  "id" SERIAL NOT NULL, "item_id" INTEGER NOT NULL, "usuario_id" INTEGER NOT NULL, "dados" JSONB NOT NULL, "criado_em" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "pop_lista_execucao_item_historico_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "pop_lista_execucao_itens_execucao_id_template_id_key" ON "pop_lista_execucao_itens"("execucao_id", "template_id");
CREATE INDEX "pop_lista_execucoes_restaurante_id_usuario_id_criado_em_idx" ON "pop_lista_execucoes"("restaurante_id", "usuario_id", "criado_em");
CREATE UNIQUE INDEX "pop_lista_execucoes_ativa_lista_usuario_key" ON "pop_lista_execucoes"("lista_id", "usuario_id") WHERE "status" = 'EM_ANDAMENTO';
CREATE INDEX "pop_lista_execucao_item_historico_item_id_criado_em_idx" ON "pop_lista_execucao_item_historico"("item_id", "criado_em");
ALTER TABLE "pop_lista_execucoes" ADD CONSTRAINT "pop_lista_execucoes_lista_id_fkey" FOREIGN KEY ("lista_id") REFERENCES "pop_listas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "pop_lista_execucoes" ADD CONSTRAINT "pop_lista_execucoes_usuario_id_fkey" FOREIGN KEY ("usuario_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "pop_lista_execucoes" ADD CONSTRAINT "pop_lista_execucoes_restaurante_id_fkey" FOREIGN KEY ("restaurante_id") REFERENCES "restaurantes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "pop_lista_execucao_itens" ADD CONSTRAINT "pop_lista_execucao_itens_execucao_id_fkey" FOREIGN KEY ("execucao_id") REFERENCES "pop_lista_execucoes"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "pop_lista_execucao_itens" ADD CONSTRAINT "pop_lista_execucao_itens_template_id_fkey" FOREIGN KEY ("template_id") REFERENCES "pop_templates"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "pop_lista_execucao_item_historico" ADD CONSTRAINT "pop_lista_execucao_item_historico_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "pop_lista_execucao_itens"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "pop_lista_execucao_item_historico" ADD CONSTRAINT "pop_lista_execucao_item_historico_usuario_id_fkey" FOREIGN KEY ("usuario_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
