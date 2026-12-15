ALTER TABLE "usuarios" ADD COLUMN "telefone" VARCHAR(14), ADD COLUMN "terms_version" TEXT, ADD COLUMN "privacy_version" TEXT, ADD COLUMN "accepted_terms_at" TIMESTAMP(3);
ALTER TABLE "restaurantes" ADD COLUMN "owner_user_id" INTEGER, ADD COLUMN "tipo_estabelecimento" VARCHAR(120), ADD COLUMN "quantidade_funcionarios" INTEGER, ADD COLUMN "cep" VARCHAR(8), ADD COLUMN "rua" VARCHAR(200), ADD COLUMN "numero" VARCHAR(30), ADD COLUMN "complemento" VARCHAR(120), ADD COLUMN "bairro" VARCHAR(120), ADD COLUMN "cidade" VARCHAR(120), ADD COLUMN "uf" VARCHAR(2);
ALTER TABLE "usuarios" ADD CONSTRAINT "usuarios_id_restaurante_id_key" UNIQUE ("id", "restaurante_id");
ALTER TABLE "restaurantes" ADD CONSTRAINT "restaurantes_owner_user_id_fkey" FOREIGN KEY ("owner_user_id", "id") REFERENCES "usuarios"("id", "restaurante_id") ON DELETE NO ACTION ON UPDATE NO ACTION;
-- Clear ownership before a user's transfer or deletion; the composite FK rejects cross-tenant assignment.
CREATE FUNCTION clear_restaurant_owner_on_user_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    UPDATE "restaurantes" SET "owner_user_id" = NULL WHERE "owner_user_id" = OLD."id";
    RETURN OLD;
  END IF;
  IF NEW."restaurante_id" IS DISTINCT FROM OLD."restaurante_id" THEN
    UPDATE "restaurantes" SET "owner_user_id" = NULL WHERE "owner_user_id" = OLD."id";
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER clear_restaurant_owner_before_user_change
BEFORE UPDATE OF "restaurante_id" OR DELETE ON "usuarios"
FOR EACH ROW EXECUTE FUNCTION clear_restaurant_owner_on_user_change();
ALTER TABLE "restaurantes" ADD CONSTRAINT "restaurantes_quantidade_funcionarios_check" CHECK ("quantidade_funcionarios" IS NULL OR "quantidade_funcionarios" >= 0);
