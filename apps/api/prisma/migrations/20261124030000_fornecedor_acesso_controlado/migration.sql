-- Issue #89: acesso externo somente por convite controlado e aprovação ADMIN.
CREATE TYPE "StatusFornecedorAcesso" AS ENUM ('PENDENTE', 'APROVADO', 'REVOGADO');

CREATE TABLE "fornecedor_acessos" (
  "id" SERIAL NOT NULL,
  "usuario_id" INTEGER NOT NULL,
  "fornecedor_id" INTEGER NOT NULL,
  "convite_id" INTEGER NOT NULL,
  "restaurante_id" INTEGER NOT NULL,
  "status" "StatusFornecedorAcesso" NOT NULL DEFAULT 'PENDENTE',
  "aprovado_por_id" INTEGER,
  "aprovado_em" TIMESTAMP(3),
  "revogado_por_id" INTEGER,
  "revogado_em" TIMESTAMP(3),
  "criado_em" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "fornecedor_acessos_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "fornecedor_acessos_usuario_id_restaurante_id_key" UNIQUE ("usuario_id", "restaurante_id"),
  CONSTRAINT "fornecedor_acessos_convite_id_key" UNIQUE ("convite_id")
);

CREATE TABLE "fornecedor_convites" (
  "id" SERIAL NOT NULL,
  "token" UUID NOT NULL,
  "email" TEXT NOT NULL,
  "fornecedor_id" INTEGER NOT NULL,
  "restaurante_id" INTEGER NOT NULL,
  "criado_por_id" INTEGER NOT NULL,
  "expira_em" TIMESTAMP(3) NOT NULL,
  "usado_em" TIMESTAMP(3),
  "revogado_em" TIMESTAMP(3),
  "criado_em" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "fornecedor_convites_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "fornecedor_convites_token_key" UNIQUE ("token")
);

CREATE INDEX "fornecedor_acessos_fornecedor_id_status_idx" ON "fornecedor_acessos"("fornecedor_id", "status");
CREATE INDEX "fornecedor_convites_fornecedor_id_email_idx" ON "fornecedor_convites"("fornecedor_id", "email");
ALTER TABLE "fornecedor_acessos" ADD CONSTRAINT "fornecedor_acessos_usuario_id_fkey" FOREIGN KEY ("usuario_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "fornecedor_acessos" ADD CONSTRAINT "fornecedor_acessos_fornecedor_id_fkey" FOREIGN KEY ("fornecedor_id") REFERENCES "fornecedores"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "fornecedor_acessos" ADD CONSTRAINT "fornecedor_acessos_convite_id_fkey" FOREIGN KEY ("convite_id") REFERENCES "fornecedor_convites"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "fornecedor_acessos" ADD CONSTRAINT "fornecedor_acessos_restaurante_id_fkey" FOREIGN KEY ("restaurante_id") REFERENCES "restaurantes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "fornecedor_convites" ADD CONSTRAINT "fornecedor_convites_fornecedor_id_fkey" FOREIGN KEY ("fornecedor_id") REFERENCES "fornecedores"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "fornecedor_convites" ADD CONSTRAINT "fornecedor_convites_restaurante_id_fkey" FOREIGN KEY ("restaurante_id") REFERENCES "restaurantes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE FUNCTION "fornecedor_acesso_mesmo_restaurante"() RETURNS TRIGGER AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "fornecedores" f WHERE f."id" = NEW."fornecedor_id" AND f."restaurante_id" = NEW."restaurante_id")
    OR NOT EXISTS (SELECT 1 FROM "usuarios" u WHERE u."id" = NEW."usuario_id" AND u."restaurante_id" = NEW."restaurante_id") THEN
    RAISE EXCEPTION 'acesso fornecedor deve pertencer ao mesmo restaurante';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE FUNCTION "fornecedor_convite_mesmo_restaurante"() RETURNS TRIGGER AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "fornecedores" f WHERE f."id" = NEW."fornecedor_id" AND f."restaurante_id" = NEW."restaurante_id") THEN
    RAISE EXCEPTION 'convite fornecedor deve pertencer ao mesmo restaurante';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "fornecedor_acessos_mesmo_restaurante" BEFORE INSERT OR UPDATE OF "usuario_id", "fornecedor_id", "restaurante_id" ON "fornecedor_acessos" FOR EACH ROW EXECUTE FUNCTION "fornecedor_acesso_mesmo_restaurante"();
CREATE TRIGGER "fornecedor_convites_mesmo_restaurante" BEFORE INSERT OR UPDATE OF "fornecedor_id", "restaurante_id" ON "fornecedor_convites" FOR EACH ROW EXECUTE FUNCTION "fornecedor_convite_mesmo_restaurante"();
