ALTER TABLE "listas_rapidas"
  ADD COLUMN "status_anterior_arquivamento" "StatusListaRapida",
  ADD COLUMN "admin_id" INTEGER,
  ADD COLUMN "mensagem_admin" TEXT,
  ADD COLUMN "respondido_em" TIMESTAMP(3),
  ADD COLUMN "arquivada_em" TIMESTAMP(3),
  ADD COLUMN "arquivado_por_id" INTEGER;
ALTER TABLE "listas_rapidas" ADD CONSTRAINT "listas_rapidas_admin_id_fkey" FOREIGN KEY ("admin_id") REFERENCES "usuarios"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "listas_rapidas" ADD CONSTRAINT "listas_rapidas_arquivado_por_id_fkey" FOREIGN KEY ("arquivado_por_id") REFERENCES "usuarios"("id") ON DELETE SET NULL ON UPDATE CASCADE;
