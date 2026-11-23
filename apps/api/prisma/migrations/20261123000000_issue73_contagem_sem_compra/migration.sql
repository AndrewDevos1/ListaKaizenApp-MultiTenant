ALTER TYPE "StatusSubmissao" ADD VALUE IF NOT EXISTS 'CONCLUIDO_SEM_COMPRA';

CREATE TABLE "comprovantes_contagem_sem_compra" (
  "id" SERIAL NOT NULL,
  "submissao_id" INTEGER NOT NULL,
  "restaurante_id" INTEGER NOT NULL,
  "usuario_id" INTEGER NOT NULL,
  "snapshot" JSONB NOT NULL,
  "criado_em" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "comprovantes_contagem_sem_compra_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "comprovantes_contagem_sem_compra_submissao_id_key" ON "comprovantes_contagem_sem_compra"("submissao_id");
CREATE INDEX "comprovantes_contagem_sem_compra_restaurante_id_usuario_id_criado_em_idx" ON "comprovantes_contagem_sem_compra"("restaurante_id", "usuario_id", "criado_em");

ALTER TABLE "comprovantes_contagem_sem_compra" ADD CONSTRAINT "comprovantes_contagem_sem_compra_submissao_id_fkey" FOREIGN KEY ("submissao_id") REFERENCES "submissoes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "comprovantes_contagem_sem_compra" ADD CONSTRAINT "comprovantes_contagem_sem_compra_restaurante_id_fkey" FOREIGN KEY ("restaurante_id") REFERENCES "restaurantes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "comprovantes_contagem_sem_compra" ADD CONSTRAINT "comprovantes_contagem_sem_compra_usuario_id_fkey" FOREIGN KEY ("usuario_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE FUNCTION "comprovante_contagem_sem_compra_imutavel"() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'comprovante de contagem sem compra é imutável';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "comprovante_contagem_sem_compra_imutavel"
BEFORE UPDATE OR DELETE ON "comprovantes_contagem_sem_compra"
FOR EACH ROW EXECUTE FUNCTION "comprovante_contagem_sem_compra_imutavel"();
