ALTER TABLE "cargo_concessoes" DROP CONSTRAINT "cargo_concessoes_acao_check";
ALTER TABLE "cargo_concessoes" ADD CONSTRAINT "cargo_concessoes_acao_check" CHECK ("acao" IN ('PONTO_ESPELHO_EQUIPE_LER', 'PONTO_BATIDA_INSERIR', 'PONTO_BATIDA_CORRIGIR', 'PONTO_BATIDA_REMOVER', 'PONTO_JORNADA_GERIR'));
