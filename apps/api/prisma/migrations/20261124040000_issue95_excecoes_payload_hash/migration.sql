ALTER TABLE "jornada_excecoes" ADD COLUMN "payload_hash" CHAR(64) NOT NULL DEFAULT repeat('0', 64);
