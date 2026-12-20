ALTER TABLE "amigo_secreto_envio" DROP CONSTRAINT "amigo_secreto_envio_interval_seconds_check";
ALTER TABLE "amigo_secreto_envio" ADD CONSTRAINT "amigo_secreto_envio_interval_seconds_check" CHECK (("mode" = 'REAL' AND "interval_seconds" BETWEEN 10 AND 3600) OR ("mode" = 'SIMULATED' AND "interval_seconds" BETWEEN 60 AND 3600));
