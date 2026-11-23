CREATE UNIQUE INDEX "notificacoes_usuario_id_restaurante_id_tipo_referencia_id_key"
ON "notificacoes"("usuario_id", "restaurante_id", "tipo", "referencia_id");

CREATE INDEX "notificacoes_usuario_id_restaurante_id_criado_em_id_idx"
ON "notificacoes"("usuario_id", "restaurante_id", "criado_em", "id");
