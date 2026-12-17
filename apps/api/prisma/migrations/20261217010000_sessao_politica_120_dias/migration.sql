ALTER TABLE "PoliticaSessao" DROP CONSTRAINT "PoliticaSessao_minutos_check";
ALTER TABLE "PoliticaSessao" ADD CONSTRAINT "PoliticaSessao_minutos_check"
  CHECK ("minutos" = 0 OR "minutos" BETWEEN 15 AND 172800);

ALTER TABLE "SessaoAcesso" DROP CONSTRAINT "SessaoAcesso_minutos_check";
ALTER TABLE "SessaoAcesso" ADD CONSTRAINT "SessaoAcesso_minutos_check"
  CHECK ("minutos" = 0 OR "minutos" BETWEEN 15 AND 172800);
