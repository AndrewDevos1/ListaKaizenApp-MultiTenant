CREATE TYPE "MetodoAceiteTermoEpi" AS ENUM ('ASSINATURA_DESENHADA', 'REAUTENTICACAO_SENHA');
ALTER TYPE "TipoEventoEntregaEpi" ADD VALUE 'ACEITE_TERMO_REAUTENTICADO';
ALTER TABLE "aceites_termos_epi" ADD COLUMN "metodo" "MetodoAceiteTermoEpi" NOT NULL DEFAULT 'ASSINATURA_DESENHADA', ALTER COLUMN "hash_assinatura" DROP NOT NULL, ADD COLUMN "reauthenticated_at" TIMESTAMP(3);
CREATE TABLE "aceite_termo_epi_reautenticacao_limites" (
  "id" SERIAL PRIMARY KEY,
  "restaurante_id" INTEGER NOT NULL REFERENCES "restaurantes"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "funcionario_id" INTEGER NOT NULL REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "falhas" INTEGER NOT NULL DEFAULT 0,
  "janela_iniciada_em" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "bloqueado_ate" TIMESTAMP(3),
  "atualizado_em" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "aceite_termo_epi_reautenticacao_limites_restaurante_id_funcionario_id_key" UNIQUE ("restaurante_id", "funcionario_id")
);
CREATE INDEX "aceite_termo_epi_reautenticacao_limites_bloqueado_ate_idx" ON "aceite_termo_epi_reautenticacao_limites"("bloqueado_ate");
