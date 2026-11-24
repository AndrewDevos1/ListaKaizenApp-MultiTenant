CREATE TABLE "impersonation_sessions" (
    "id" SERIAL NOT NULL,
    "operator_id" INTEGER NOT NULL,
    "target_user_id" INTEGER NOT NULL,
    "restaurante_id" INTEGER NOT NULL,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "ended_at" TIMESTAMP(3),
    "revoked_at" TIMESTAMP(3),
    "criado_em" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "impersonation_sessions_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "impersonation_sessions_target_user_id_ended_at_idx" ON "impersonation_sessions"("target_user_id", "ended_at");
CREATE INDEX "impersonation_sessions_operator_id_ended_at_idx" ON "impersonation_sessions"("operator_id", "ended_at");

ALTER TABLE "impersonation_sessions" ADD CONSTRAINT "impersonation_sessions_operator_id_fkey" FOREIGN KEY ("operator_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "impersonation_sessions" ADD CONSTRAINT "impersonation_sessions_target_user_id_fkey" FOREIGN KEY ("target_user_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "impersonation_sessions" ADD CONSTRAINT "impersonation_sessions_restaurante_id_fkey" FOREIGN KEY ("restaurante_id") REFERENCES "restaurantes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
