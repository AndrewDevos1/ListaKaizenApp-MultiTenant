CREATE TYPE "StatusLembreteIntervalo" AS ENUM ('PENDENTE', 'PROCESSANDO', 'ACEITO_PROVEDOR', 'CANCELADO', 'EXPIRADO', 'FALHOU');

CREATE TABLE "lembretes_intervalo" (
  "id" UUID NOT NULL,
  "restaurante_id" INTEGER NOT NULL,
  "usuario_id" INTEGER NOT NULL,
  "pausa_id" INTEGER NOT NULL,
  "pausa_versao" INTEGER NOT NULL,
  "subscription_id" INTEGER NOT NULL,
  "due_at" TIMESTAMP(3) NOT NULL,
  "expires_at" TIMESTAMP(3) NOT NULL,
  "status" "StatusLembreteIntervalo" NOT NULL DEFAULT 'PENDENTE',
  "job_id" UUID,
  "criado_em" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "atualizado_em" TIMESTAMP(3) NOT NULL,
  "cancelado_em" TIMESTAMP(3),
  "aceito_em" TIMESTAMP(3),
  CONSTRAINT "lembretes_intervalo_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "lembretes_intervalo_job_id_key" ON "lembretes_intervalo"("job_id");
CREATE UNIQUE INDEX "lembretes_intervalo_restaurante_id_usuario_id_pausa_id_key" ON "lembretes_intervalo"("restaurante_id", "usuario_id", "pausa_id");
CREATE INDEX "lembretes_intervalo_status_due_at_idx" ON "lembretes_intervalo"("status", "due_at");
CREATE INDEX "lembretes_intervalo_usuario_id_restaurante_id_idx" ON "lembretes_intervalo"("usuario_id", "restaurante_id");
ALTER TABLE "lembretes_intervalo" ADD CONSTRAINT "lembretes_intervalo_restaurante_id_fkey" FOREIGN KEY ("restaurante_id") REFERENCES "restaurantes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "lembretes_intervalo" ADD CONSTRAINT "lembretes_intervalo_usuario_id_fkey" FOREIGN KEY ("usuario_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "lembretes_intervalo" ADD CONSTRAINT "lembretes_intervalo_pausa_id_fkey" FOREIGN KEY ("pausa_id") REFERENCES "registros_ponto"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "lembretes_intervalo" ADD CONSTRAINT "lembretes_intervalo_subscription_id_fkey" FOREIGN KEY ("subscription_id") REFERENCES "push_subscriptions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
