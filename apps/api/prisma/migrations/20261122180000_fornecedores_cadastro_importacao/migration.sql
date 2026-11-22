-- Issue #88: cadastro de fornecedores (campos do legado), associação com listas e importação CSV.

ALTER TABLE "fornecedores"
  ADD COLUMN "contato" TEXT,
  ADD COLUMN "meio_envio" TEXT,
  ADD COLUMN "responsavel" TEXT,
  ADD COLUMN "observacao" TEXT,
  ADD COLUMN "nome_normalizado" TEXT;

-- Backfill: nome sem acento (Latin), minúsculo, espaços colapsados e aparado (mesma regra do app).
-- Duplicatas pré-existentes no mesmo restaurante mantêm o registro mais antigo com a chave limpa;
-- os demais recebem sufixo com o id para que o índice único possa ser criado sem apagar/alterar o nome.
WITH base AS (
  SELECT "id", "restaurante_id",
         btrim(regexp_replace(
           translate(lower("nome"),
             'áàâãäåéèêëíìîïóòôõöúùûüçñýÿ',
             'aaaaaaeeeeiiiiooooouuuucnyy'),
           '\s+', ' ', 'g')) AS chave
  FROM "fornecedores"
), ranked AS (
  SELECT "id", chave,
         row_number() OVER (PARTITION BY "restaurante_id", chave ORDER BY "id") AS rn
  FROM base
)
UPDATE "fornecedores" f
SET "nome_normalizado" = CASE WHEN r.rn = 1 THEN r.chave ELSE r.chave || ' (duplicado ' || f."id" || ')' END
FROM ranked r
WHERE r."id" = f."id";

ALTER TABLE "fornecedores" ALTER COLUMN "nome_normalizado" SET NOT NULL;

CREATE UNIQUE INDEX "fornecedores_restaurante_id_nome_normalizado_key" ON "fornecedores"("restaurante_id", "nome_normalizado");

CREATE TYPE "StatusFornecedorImportacao" AS ENUM ('PENDENTE', 'CONFIRMADA');

CREATE TABLE "fornecedor_listas" (
    "id" SERIAL NOT NULL,
    "fornecedor_id" INTEGER NOT NULL,
    "lista_id" INTEGER NOT NULL,

    CONSTRAINT "fornecedor_listas_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "fornecedor_importacoes" (
    "id" SERIAL NOT NULL,
    "token" UUID NOT NULL,
    "restaurante_id" INTEGER NOT NULL,
    "criado_por_id" INTEGER NOT NULL,
    "hash" VARCHAR(64) NOT NULL,
    "status" "StatusFornecedorImportacao" NOT NULL DEFAULT 'PENDENTE',
    "linhas" JSONB NOT NULL,
    "resultado" JSONB,
    "expira_em" TIMESTAMP(3) NOT NULL,
    "confirmado_em" TIMESTAMP(3),
    "criado_em" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "fornecedor_importacoes_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "fornecedor_listas_lista_id_idx" ON "fornecedor_listas"("lista_id");
CREATE UNIQUE INDEX "fornecedor_listas_fornecedor_id_lista_id_key" ON "fornecedor_listas"("fornecedor_id", "lista_id");
CREATE UNIQUE INDEX "fornecedor_importacoes_token_key" ON "fornecedor_importacoes"("token");
CREATE INDEX "fornecedor_importacoes_restaurante_id_criado_por_id_status_idx" ON "fornecedor_importacoes"("restaurante_id", "criado_por_id", "status");

ALTER TABLE "fornecedor_listas" ADD CONSTRAINT "fornecedor_listas_fornecedor_id_fkey" FOREIGN KEY ("fornecedor_id") REFERENCES "fornecedores"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "fornecedor_listas" ADD CONSTRAINT "fornecedor_listas_lista_id_fkey" FOREIGN KEY ("lista_id") REFERENCES "listas"("id") ON DELETE CASCADE ON UPDATE CASCADE;
CREATE FUNCTION "fornecedor_lista_mesmo_restaurante"() RETURNS TRIGGER AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM "fornecedores" f
    JOIN "listas" l ON l."id" = NEW."lista_id"
    WHERE f."id" = NEW."fornecedor_id"
      AND f."restaurante_id" = l."restaurante_id"
  ) THEN
    RAISE EXCEPTION 'fornecedor e lista devem pertencer ao mesmo restaurante';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "fornecedor_listas_mesmo_restaurante"
  BEFORE INSERT OR UPDATE OF "fornecedor_id", "lista_id" ON "fornecedor_listas"
  FOR EACH ROW EXECUTE FUNCTION "fornecedor_lista_mesmo_restaurante"();
CREATE FUNCTION "fornecedor_ou_lista_mantem_restaurante"() RETURNS TRIGGER AS $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM "fornecedor_listas" fl
    JOIN "fornecedores" f ON f."id" = fl."fornecedor_id"
    JOIN "listas" l ON l."id" = fl."lista_id"
    WHERE f."restaurante_id" <> l."restaurante_id"
  ) THEN
    RAISE EXCEPTION 'fornecedor e lista devem pertencer ao mesmo restaurante';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "fornecedores_mantem_restaurante"
  AFTER UPDATE OF "restaurante_id" ON "fornecedores"
  FOR EACH ROW EXECUTE FUNCTION "fornecedor_ou_lista_mantem_restaurante"();
CREATE TRIGGER "listas_mantem_restaurante_fornecedor"
  AFTER UPDATE OF "restaurante_id" ON "listas"
  FOR EACH ROW EXECUTE FUNCTION "fornecedor_ou_lista_mantem_restaurante"();
ALTER TABLE "fornecedor_importacoes" ADD CONSTRAINT "fornecedor_importacoes_restaurante_id_fkey" FOREIGN KEY ("restaurante_id") REFERENCES "restaurantes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "fornecedor_importacoes" ADD CONSTRAINT "fornecedor_importacoes_criado_por_id_fkey" FOREIGN KEY ("criado_por_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
