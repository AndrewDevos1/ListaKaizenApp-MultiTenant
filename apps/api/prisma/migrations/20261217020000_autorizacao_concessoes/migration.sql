CREATE TYPE "AutorizacaoEscopo" AS ENUM ('PROPRIO', 'FUNCIONARIO', 'SETOR', 'TODOS', 'VINCULO_EXTERNO');

-- Composite FK prevents grants for principals belonging to another tenant.
CREATE UNIQUE INDEX "usuarios_id_restaurante_id_authz_key" ON "usuarios"("id", "restaurante_id");

CREATE TABLE "autorizacao_concessoes" (
    "id" SERIAL PRIMARY KEY,
    "restaurante_id" INTEGER NOT NULL REFERENCES "restaurantes"("id") ON DELETE CASCADE,
    "principal_id" INTEGER NOT NULL,
    "acao" TEXT NOT NULL,
    "escopo" "AutorizacaoEscopo" NOT NULL,
    "alvo_id" INTEGER,
    "criada_em" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revogada_em" TIMESTAMP(3),
    CONSTRAINT "autorizacao_concessoes_principal_tenant_fkey" FOREIGN KEY ("principal_id", "restaurante_id") REFERENCES "usuarios"("id", "restaurante_id") ON DELETE CASCADE ON UPDATE RESTRICT,
    CONSTRAINT "autorizacao_concessoes_alvo_check" CHECK (("escopo" IN ('PROPRIO', 'TODOS') AND "alvo_id" IS NULL) OR ("escopo" IN ('FUNCIONARIO', 'SETOR', 'VINCULO_EXTERNO') AND "alvo_id" IS NOT NULL AND "alvo_id" > 0))
);
CREATE INDEX "autorizacao_concessoes_lookup_idx" ON "autorizacao_concessoes"("restaurante_id", "principal_id", "acao", "revogada_em");
-- No grants backfilled. Existing role/guard behavior remains unchanged outside opted-in pilot.
