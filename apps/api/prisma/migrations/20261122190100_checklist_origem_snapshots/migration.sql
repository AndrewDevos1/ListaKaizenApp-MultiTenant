ALTER TABLE "checklists" ALTER COLUMN "submissao_id" DROP NOT NULL;
ALTER TABLE "checklists" ADD COLUMN "lista_rapida_id" INTEGER, ADD COLUMN "nome_snapshot" TEXT, ADD COLUMN "observacoes_snapshot" TEXT;
ALTER TABLE "checklist_itens" ALTER COLUMN "item_id" DROP NOT NULL;
ALTER TABLE "checklist_itens" ADD COLUMN "nome_snapshot" TEXT, ADD COLUMN "unidade_snapshot" TEXT, ADD COLUMN "observacoes_snapshot" TEXT;
ALTER TABLE "checklists" ADD CONSTRAINT "checklists_lista_rapida_id_fkey" FOREIGN KEY ("lista_rapida_id") REFERENCES "listas_rapidas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "checklists" ADD CONSTRAINT "checklists_exatamente_uma_origem_check" CHECK (("submissao_id" IS NOT NULL)::int + ("lista_rapida_id" IS NOT NULL)::int = 1);
CREATE UNIQUE INDEX "checklists_submissao_id_unico" ON "checklists"("submissao_id") WHERE "submissao_id" IS NOT NULL;
CREATE UNIQUE INDEX "checklists_lista_rapida_id_unico" ON "checklists"("lista_rapida_id") WHERE "lista_rapida_id" IS NOT NULL;
