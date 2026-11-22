-- Down da migration 20261117135000_historico_precos.
-- Executar após down_20261118200000 e antes de down_20261117120000.
-- Destrutivo: remove o histórico append-only criado pela Onda 2.
BEGIN;
DROP TRIGGER IF EXISTS "historico_precos_item_sem_alteracao" ON "historico_precos_item";
DROP FUNCTION IF EXISTS "historico_precos_item_imutavel"();
DROP TABLE IF EXISTS "historico_precos_item";
DROP TYPE IF EXISTS "OrigemPreco";
COMMIT;
