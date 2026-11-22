ALTER TABLE "aceite_termo_epi_reautenticacao_limites"
  DROP CONSTRAINT "aceite_termo_epi_reautenticacao_limites_restaurante_id_funcionario_id_key";
ALTER TABLE "aceite_termo_epi_reautenticacao_limites"
  ADD CONSTRAINT "aceite_termo_epi_reautenticacao_limites_restaurante_id_funciona"
  UNIQUE ("restaurante_id", "funcionario_id");
