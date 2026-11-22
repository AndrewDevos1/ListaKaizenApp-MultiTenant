ALTER TABLE "aceite_termo_epi_reautenticacao_limites"
  ALTER COLUMN "atualizado_em" DROP DEFAULT,
  DROP CONSTRAINT "aceite_termo_epi_reautenticacao_limites_restaurante_id_fkey",
  DROP CONSTRAINT "aceite_termo_epi_reautenticacao_limites_funcionario_id_fkey";
ALTER TABLE "aceite_termo_epi_reautenticacao_limites"
  ADD CONSTRAINT "aceite_termo_epi_reautenticacao_limites_restaurante_id_fkey"
    FOREIGN KEY ("restaurante_id") REFERENCES "restaurantes"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "aceite_termo_epi_reautenticacao_limites_funcionario_id_fkey"
    FOREIGN KEY ("funcionario_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
