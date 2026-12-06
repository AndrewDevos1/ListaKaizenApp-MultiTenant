ALTER TABLE "lembretes_intervalo"
  ADD COLUMN "processamento_token" UUID,
  ADD COLUMN "processamento_heartbeat_em" TIMESTAMP(3);
