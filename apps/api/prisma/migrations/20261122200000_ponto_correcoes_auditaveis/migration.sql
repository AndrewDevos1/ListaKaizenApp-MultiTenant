ALTER TABLE "registros_ponto" ADD COLUMN "versao" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "registros_ponto" ADD COLUMN "removido_em" TIMESTAMP(3);

CREATE TABLE "correcoes_ponto" (
  "id" SERIAL NOT NULL,
  "registro_ponto_id" INTEGER,
  "restaurante_id" INTEGER NOT NULL,
  "ator_id" INTEGER NOT NULL,
  "acao" TEXT NOT NULL,
  "motivo" TEXT NOT NULL,
  "antes" JSONB,
  "depois" JSONB,
  "criado_em" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "correcoes_ponto_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "correcoes_ponto_restaurante_id_registro_ponto_id_idx" ON "correcoes_ponto"("restaurante_id", "registro_ponto_id");
ALTER TABLE "correcoes_ponto" ADD CONSTRAINT "correcoes_ponto_registro_ponto_id_fkey" FOREIGN KEY ("registro_ponto_id") REFERENCES "registros_ponto"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "correcoes_ponto" ADD CONSTRAINT "correcoes_ponto_restaurante_id_fkey" FOREIGN KEY ("restaurante_id") REFERENCES "restaurantes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "correcoes_ponto" ADD CONSTRAINT "correcoes_ponto_ator_id_fkey" FOREIGN KEY ("ator_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE FUNCTION impedir_mutacao_correcao_ponto() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'correcoes_ponto é imutável'; END; $$;
CREATE TRIGGER correcoes_ponto_imutavel BEFORE UPDATE OR DELETE ON "correcoes_ponto" FOR EACH ROW EXECUTE FUNCTION impedir_mutacao_correcao_ponto();
