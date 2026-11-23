CREATE TABLE "documentos_funcionarios" (
  "id" SERIAL NOT NULL,
  "restaurante_id" INTEGER NOT NULL,
  "funcionario_id" INTEGER NOT NULL,
  "enviado_por_id" INTEGER NOT NULL,
  "storage_key" TEXT NOT NULL,
  "nome" VARCHAR(180) NOT NULL,
  "mime_type" VARCHAR(100) NOT NULL,
  "tamanho" INTEGER NOT NULL,
  "sha256" VARCHAR(64) NOT NULL,
  "criado_em" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "documentos_funcionarios_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "documentos_funcionarios_tamanho_positivo" CHECK ("tamanho" > 0 AND "tamanho" <= 5242880),
  CONSTRAINT "documentos_funcionarios_mime_type_valido" CHECK ("mime_type" IN ('application/pdf', 'image/png', 'image/jpeg')),
  CONSTRAINT "documentos_funcionarios_storage_key_privada" CHECK ("storage_key" ~ '^funcionarios/[0-9]+/[0-9]+/[0-9a-f-]+\.(pdf|png|jpg)$')
);
CREATE INDEX "documentos_funcionarios_restaurante_id_funcionario_id_criad_idx" ON "documentos_funcionarios"("restaurante_id", "funcionario_id", "criado_em");
ALTER TABLE "documentos_funcionarios" ADD CONSTRAINT "documentos_funcionarios_restaurante_id_fkey" FOREIGN KEY ("restaurante_id") REFERENCES "restaurantes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "documentos_funcionarios" ADD CONSTRAINT "documentos_funcionarios_funcionario_id_fkey" FOREIGN KEY ("funcionario_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "documentos_funcionarios" ADD CONSTRAINT "documentos_funcionarios_enviado_por_id_fkey" FOREIGN KEY ("enviado_por_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
