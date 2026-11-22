ALTER TABLE "mesclagens_submissoes" ADD COLUMN "hash_payload" TEXT;
UPDATE "mesclagens_submissoes" SET "hash_payload" = 'legacy';
ALTER TABLE "mesclagens_submissoes" ALTER COLUMN "hash_payload" SET NOT NULL;
ALTER INDEX "mesclagens_submissoes_participantes_mesclagem_id_submissao_id_k" RENAME TO "mesclagens_submissoes_participantes_mesclagem_id_submissao__key";
