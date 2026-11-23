CREATE TYPE "RecorrenciaPOP" AS ENUM ('DIARIA', 'SEMANAL', 'MENSAL', 'SOB_DEMANDA');

CREATE TABLE "pop_listas" (
  "id" SERIAL PRIMARY KEY,
  "restaurante_id" INTEGER NOT NULL REFERENCES "restaurantes"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "nome" TEXT NOT NULL,
  "descricao" TEXT,
  "recorrencia" "RecorrenciaPOP" NOT NULL DEFAULT 'DIARIA',
  "publico" BOOLEAN NOT NULL DEFAULT false,
  "ativo" BOOLEAN NOT NULL DEFAULT true,
  "deletado" BOOLEAN NOT NULL DEFAULT false,
  "criado_em" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "atualizado_em" TIMESTAMP(3) NOT NULL,
  UNIQUE ("restaurante_id", "nome")
);

CREATE TABLE "pop_categorias" (
  "id" SERIAL PRIMARY KEY,
  "restaurante_id" INTEGER NOT NULL REFERENCES "restaurantes"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "nome" TEXT NOT NULL,
  "criado_em" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "atualizado_em" TIMESTAMP(3) NOT NULL,
  UNIQUE ("restaurante_id", "nome")
);

ALTER TABLE "pop_listas" ADD COLUMN "categoria_id" INTEGER REFERENCES "pop_categorias"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "pop_listas_restaurante_id_categoria_id_deletado_idx" ON "pop_listas"("restaurante_id", "categoria_id", "deletado");

CREATE TABLE "pop_lista_tarefas" (
  "id" SERIAL PRIMARY KEY,
  "lista_id" INTEGER NOT NULL REFERENCES "pop_listas"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "template_id" INTEGER NOT NULL REFERENCES "pop_templates"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "ordem" INTEGER NOT NULL DEFAULT 0,
  "obrigatoria" BOOLEAN NOT NULL DEFAULT true,
  UNIQUE ("lista_id", "template_id")
);

CREATE TABLE "pop_lista_historico" (
  "id" SERIAL PRIMARY KEY,
  "lista_id" INTEGER NOT NULL REFERENCES "pop_listas"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "restaurante_id" INTEGER NOT NULL,
  "acao" TEXT NOT NULL,
  "detalhes" JSONB,
  "criado_em" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "pop_lista_historico_lista_id_criado_em_idx" ON "pop_lista_historico"("lista_id", "criado_em");

CREATE TABLE "pop_lista_colaboradores" (
  "lista_id" INTEGER NOT NULL REFERENCES "pop_listas"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "usuario_id" INTEGER NOT NULL REFERENCES "usuarios"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  PRIMARY KEY ("lista_id", "usuario_id")
);
