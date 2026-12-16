CREATE TABLE "PoliticaSessao" (
  "chave" TEXT PRIMARY KEY,
  "minutos" INTEGER NOT NULL CHECK ("minutos" = 0 OR "minutos" BETWEEN 15 AND 43200)
);

CREATE TABLE "SessaoAcesso" (
  "ordem" SERIAL NOT NULL UNIQUE,
  "criadaEm" TIMESTAMP(3) NOT NULL,
  "id" TEXT PRIMARY KEY,
  "usuarioId" INTEGER NOT NULL REFERENCES "usuarios"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "restauranteId" INTEGER,
  "credentialVersion" INTEGER NOT NULL,
  "role" "UserRole" NOT NULL,
  "dispositivo" TEXT NOT NULL,
  "aparelhoHash" TEXT,
  "minutos" INTEGER CHECK ("minutos" = 0 OR "minutos" BETWEEN 15 AND 43200),
  "ultimaAtividade" TIMESTAMP(3) NOT NULL,
  "expiraEm" TIMESTAMP(3) NOT NULL,
  "renovacaoHash" TEXT NOT NULL,
  "revogadaEm" TIMESTAMP(3)
);

CREATE INDEX "SessaoAcesso_usuarioId_idx" ON "SessaoAcesso"("usuarioId");
