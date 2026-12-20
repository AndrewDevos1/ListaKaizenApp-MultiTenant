ALTER TABLE "amigo_secreto_envio" ADD COLUMN "mode" TEXT NOT NULL DEFAULT 'SIMULATED', ADD COLUMN "account" TEXT;
ALTER TABLE "amigo_secreto_envio" ADD CONSTRAINT "amigo_secreto_envio_mode_check" CHECK (("mode" = 'SIMULATED' AND "account" IS NULL) OR ("mode" = 'REAL' AND ("account" IS NULL OR "account" ~ '^[0-9]{10,15}$')));
