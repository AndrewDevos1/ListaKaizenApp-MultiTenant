CREATE TABLE "cargos" (
  "id" SERIAL NOT NULL,
  "restaurante_id" INTEGER NOT NULL,
  "nome" VARCHAR(80) NOT NULL,
  "ativo" BOOLEAN NOT NULL DEFAULT true,
  CONSTRAINT "cargos_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "cargos_id_restaurante_id_key" ON "cargos"("id", "restaurante_id");
CREATE UNIQUE INDEX "cargos_restaurante_id_nome_key" ON "cargos"("restaurante_id", "nome");
ALTER TABLE "cargos" ADD CONSTRAINT "cargos_restaurante_id_fkey" FOREIGN KEY ("restaurante_id") REFERENCES "restaurantes"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "usuarios" ADD COLUMN "cargo_id" INTEGER;
ALTER TABLE "usuarios" ADD CONSTRAINT "usuarios_cargo_id_restaurante_id_fkey" FOREIGN KEY ("cargo_id", "restaurante_id") REFERENCES "cargos"("id", "restaurante_id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE TABLE "cargo_concessoes" (
  "id" SERIAL NOT NULL,
  "cargo_id" INTEGER NOT NULL,
  "restaurante_id" INTEGER NOT NULL,
  "acao" TEXT NOT NULL,
  "escopo" "AutorizacaoEscopo" NOT NULL,
  "alvo_id" INTEGER,
  CONSTRAINT "cargo_concessoes_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "cargo_concessoes_escopo_check" CHECK (("escopo" = 'TODOS' AND "alvo_id" IS NULL) OR ("escopo" IN ('SETOR', 'FUNCIONARIO') AND "alvo_id" IS NOT NULL AND "alvo_id" > 0)),
  CONSTRAINT "cargo_concessoes_acao_check" CHECK ("acao" = 'PONTO_ESPELHO_EQUIPE_LER')
);
CREATE INDEX "cargo_concessoes_cargo_id_acao_idx" ON "cargo_concessoes"("cargo_id", "acao");
ALTER TABLE "cargo_concessoes" ADD CONSTRAINT "cargo_concessoes_cargo_id_restaurante_id_fkey" FOREIGN KEY ("cargo_id", "restaurante_id") REFERENCES "cargos"("id", "restaurante_id") ON DELETE CASCADE ON UPDATE CASCADE;
CREATE TABLE "cargo_auditoria" (
  "id" SERIAL NOT NULL,
  "restaurante_id" INTEGER NOT NULL,
  "autor_id" INTEGER NOT NULL,
  "alvo_id" INTEGER,
  "cargo_id" INTEGER,
  "operacao" TEXT NOT NULL,
  "antes" JSONB,
  "depois" JSONB,
  "criado_em" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "cargo_auditoria_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "cargo_auditoria_restaurante_id_criado_em_idx" ON "cargo_auditoria"("restaurante_id", "criado_em");
ALTER TABLE "cargo_auditoria" ADD CONSTRAINT "cargo_auditoria_restaurante_id_fkey" FOREIGN KEY ("restaurante_id") REFERENCES "restaurantes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "cargo_auditoria" ADD CONSTRAINT "cargo_auditoria_autor_id_fkey" FOREIGN KEY ("autor_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
